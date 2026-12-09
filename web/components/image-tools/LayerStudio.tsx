"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box, Crosshair, Layers, RotateCcw, Square, X } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { FULL_CROP, initialPlacement, isFullSheet, keepOnCanvas, type Crop, type Placement } from "@/lib/layers";
import type { AlignInput } from "@/lib/layerAlign";
import { useModalBehavior } from "@/lib/hooks/useModalBehavior";
import { saveBlob, slug } from "@/lib/saveBlob";
import type { GeneratedImageMeta } from "@/lib/types";
import LayerActions from "./LayerActions";
import LayerList from "./LayerList";
import LayerStage from "./LayerStage";
import { AlphaMap, alignLayers, renderComposite, renderLayer, type StudioLayer } from "./layerCanvas";

const pad = (n: number) => String(n + 1).padStart(2, "0");
const samePlace = (a: Placement, b: Placement) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.w - b.w) < 1e-6;
const seg = (on: boolean) =>
  `flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors max-sm:px-3 ${on ? "bg-white/15 text-white shadow-sm" : "text-text-secondary hover:text-text-primary"}`;
const headerButton = "flex h-10 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs transition-colors hover:bg-white/10 sm:h-8 sm:px-3";

/**
 * A layer split, opened. Layers can be dragged around on a flat canvas or
 * spread out in 3D, switched on and off, reordered, and downloaded one by one
 * or flattened back into a picture.
 */
export default function LayerStudio({
  image,
  onClose,
  onDelete,
  onBlend,
}: {
  image: GeneratedImageMeta;
  onClose: () => void;
  /** Resolves false if the image could not be deleted. The gallery closes this screen itself on success. */
  onDelete?: (id: string) => Promise<boolean> | void;
  /** Hands the flattened arrangement to the model to blend lighting and shadows. */
  onBlend?: (picture: Blob, from: GeneratedImageMeta) => void;
}) {
  const { state, dispatch } = useApp();
  const dialogRef = useModalBehavior<HTMLDivElement>({ onClose });
  // Keyed by the layer files, not the array: the gallery may hand over a fresh
  // copy of the same image (a refresh, a live update) and that must not restart
  // the work below.
  const layerKey = (image.layers ?? []).map((l) => l.url).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const source = useMemo(() => image.layers ?? [], [layerKey]);
  const canvasSize = useMemo(() => ({ width: image.width, height: image.height }), [image.width, image.height]);

  // Where the model's layers really belong over the original, once worked out,
  // and whether to use that or leave them exactly as the model returned them.
  const [aligned, setAligned] = useState<Record<number, Placement>>({});
  const [fit, setFit] = useState(true);
  const fitRef = useRef(true);
  const startPlace = useCallback((l: { width: number; height: number }) => initialPlacement(l, canvasSize, source[0] ?? l), [canvasSize, source]);
  const placeFor = useCallback((id: number, useFit: boolean): Placement => (useFit ? aligned[id] : undefined) ?? startPlace(source[id]), [aligned, source, startPlace]);
  const startingLayers = useCallback(
    (): StudioLayer[] => source.map((l, id) => ({
      ...l,
      // A layer with no name still needs one to be told apart.
      label: l.label?.trim() || (id === 0 ? "Background" : `Layer ${id + 1}`),
      id,
      place: placeFor(id, fit),
      visible: true,
    })),
    [source, placeFor, fit],
  );
  const [layers, setLayers] = useState<StudioLayer[]>(startingLayers);
  const [selected, setSelected] = useState<number | null>(null);
  const [exploded, setExploded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [trims, setTrims] = useState<Record<number, Crop>>({});
  const [empty, setEmpty] = useState<ReadonlySet<number>>(() => new Set());
  const [alpha] = useState(() => new AlphaMap());
  // Objects wait (invisible) until they have been lined up, so they do not jump into place.
  const [aligning, setAligning] = useState(true);

  // The page behind must not scroll (or bounce) under a full-screen view.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => { root.style.overflow = previous; };
  }, []);

  // A notice is for glancing at, not for keeping.
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(id);
  }, [notice]);

  // Read each layer's pixels (to trim it and to hit-test it), then line the
  // layers up with the original picture: the model redraws objects and does not
  // always keep their size or spot. Anything the user has already dragged is kept.
  useEffect(() => {
    let live = true;
    const pictureUrl = image.thumbnailUrl ?? `/api/images/${image.id}/download`;
    const canvasAspect = canvasSize.width / canvasSize.height;
    // Sheets shaped unlike the picture need placing too, the background included.
    const reshaped = !!source[0] && Math.abs(source[0].width / source[0].height / canvasAspect - 1) > 0.02;
    // However long the matching takes, the objects are never kept hidden for more than a few seconds.
    const giveUp = window.setTimeout(() => { if (live) setAligning(false); }, 6000);
    void Promise.all(
      source.map(async (l, id) => {
        const crop = await alpha.add({ ...l, id, place: { x: 0, y: 0, w: 1 }, visible: true });
        if (live) setTrims((prev) => ({ ...prev, [id]: crop }));
        return crop;
      }),
    ).then(async (crops) => {
      if (!live) return;
      setEmpty(new Set(source.flatMap((_, id) => (alpha.isEmpty(id) ? [id] : []))));
      const inputs: AlignInput[] = [];
      source.forEach((l, id) => {
        const pixels = alpha.raster(id);
        if ((id > 0 || reshaped) && pixels && !alpha.isEmpty(id)) {
          // A full-size sheet is redrawn at all sorts of sizes; a tight cut-out is likelier to keep its own.
          const scaleRange: [number, number] = isFullSheet(l, source[0]) ? [0.35, 3] : [0.7, 1.45];
          inputs.push({ id, width: l.width, height: l.height, pixels, crop: crops[id], start: startPlace(l), scaleRange });
        }
      });
      const found = await alignLayers(pictureUrl, `/api/images/${image.id}/download`, canvasSize, inputs, { shouldStop: () => !live })
        .catch(() => ({}) as Record<number, Placement>);
      if (!live) return;
      if (Object.keys(found).length > 0) {
        setAligned(found);
        if (fitRef.current) {
          setLayers((prev) => prev.map((l) => (found[l.id] && samePlace(l.place, startPlace(l)) ? { ...l, place: found[l.id] } : l)));
        }
      }
      setAligning(false);
    }).catch(() => { if (live) setAligning(false); });
    return () => { live = false; window.clearTimeout(giveUp); };
  }, [source, canvasSize, image.id, image.thumbnailUrl, alpha, startPlace]);

  const update = useCallback((id: number, change: Partial<StudioLayer>) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...change } : l)));
  }, []);

  // Dragging and nudging may take an object off the picture, but not so far that it cannot be grabbed again.
  const place = useCallback((id: number, next: Placement) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, place: keepOnCanvas(l, next, trims[id] ?? FULL_CROP, canvasSize) } : l)));
  }, [trims, canvasSize]);

  const nudge = useCallback((id: number, dx: number, dy: number) => {
    setLayers((prev) => prev.map((l) => (l.id === id
      ? { ...l, place: keepOnCanvas(l, { ...l.place, x: l.place.x + dx, y: l.place.y + dy }, trims[id] ?? FULL_CROP, canvasSize) }
      : l)));
  }, [trims, canvasSize]);

  // Arrow keys nudge the chosen layer (Shift for a bigger step), unless something is being typed into
  // or a browser shortcut (Alt+Left is Back) is meant.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      const step = e.shiftKey ? 0.05 : 0.01;
      const stepY = step * (canvasSize.width / canvasSize.height); // the same distance on screen in both directions
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -stepY], ArrowDown: [0, stepY] };
      if (selected !== null && !exploded && !typing && arrows[e.key]) {
        e.preventDefault();
        nudge(selected, ...arrows[e.key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, exploded, nudge, canvasSize]);

  const move = (id: number, by: -1 | 1) => {
    setLayers((prev) => {
      const from = prev.findIndex((l) => l.id === id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  };

  const reset = () => { setLayers(startingLayers()); setSelected(null); };

  // Switching between "fitted to the picture" and "as returned" puts every layer at the start of that mode.
  const toggleFit = () => {
    const next = !fit;
    fitRef.current = next;
    setFit(next);
    setLayers((prev) => prev.map((l) => ({ ...l, place: placeFor(l.id, next) })));
  };

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setNotice("");
    try {
      await work();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  };

  // Downloads are what is on screen: each layer placed on a canvas the size of the picture, so
  // they stack back into the Picture. Hidden layers are left out of the zip.
  const downloadLayer = (l: StudioLayer, position: number) =>
    run(`layer-${l.id}`, async () => saveBlob(await renderLayer(l, canvasSize), `${pad(position)}-${slug(l.label)}.png`));

  const downloadZip = () =>
    run("zip", async () => {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      for (const [position, l] of layers.entries()) {
        if (!l.visible || empty.has(l.id)) continue;
        zip.file(`${pad(position)}-${slug(l.label)}.png`, await renderLayer(l, canvasSize));
      }
      if (Object.keys(zip.files).length === 0) throw new Error("There are no visible layers to download");
      await saveBlob(await zip.generateAsync({ type: "blob" }), "homefield-layers.zip");
    });

  const downloadComposite = () =>
    run("composite", async () => saveBlob(await renderComposite(layers, canvasSize), "homefield-composite.png"));

  const saveComposite = () =>
    run("save", async () => {
      const blob = await renderComposite(layers, canvasSize);
      const form = new FormData();
      form.append("workspaceId", state.currentWorkspaceId);
      form.append("images", new File([blob], "Layered composition.png", { type: "image/png" }));
      const res = await fetch("/api/import-images", { method: "POST", body: form });
      if (!res.ok) throw new Error("Could not save to the gallery");
      // The import does not announce itself, so fetch the newest image and show it.
      const latest = await fetch(`/api/images?workspaceId=${state.currentWorkspaceId}&limit=1`).then((r) => r.json()).catch(() => null);
      if (latest?.items?.[0]) dispatch({ type: "ADD_IMAGE", payload: latest.items[0] });
      setNotice("Saved to your gallery");
    });

  const blend = () =>
    run("blend", async () => {
      if (!onBlend) return;
      // Small enough to pass the server's reference-image limit.
      onBlend(await renderComposite(layers, canvasSize, { maxDim: 2048, type: "image/jpeg" }), image);
      onClose();
    });

  const deleteSplit = () =>
    run("delete", async () => {
      if (!onDelete) return;
      // Stay open until it is really gone, and say so if it is not.
      const done = await onDelete(image.id);
      if (done === false) throw new Error("Could not delete these layers. Try again.");
      onClose();
    });

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Layers"
      tabIndex={-1}
      className="fixed inset-0 z-[200] flex flex-col text-text-primary outline-none"
      style={{ background: "radial-gradient(1100px 620px at 42% 30%, #1d2026 0%, #0d0e11 62%, #08090a 100%)" }}
    >
      <header className="flex shrink-0 items-center gap-3 px-4 py-3 sm:px-5">
        <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent sm:flex"><Layers size={17} /></div>
        <h2 className="min-w-0 shrink truncate whitespace-nowrap text-sm font-semibold">{layers.length} {layers.length === 1 ? "layer" : "layers"}</h2>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            onClick={toggleFit}
            aria-pressed={fit}
            aria-label="Fit layers to the picture"
            title={fit ? "Layers are placed where they sit in the original picture. Click to show them exactly as returned." : "Layers are shown exactly as returned. Click to place them where they sit in the original picture."}
            className={`${headerButton} ${fit ? "text-accent" : "text-text-secondary hover:text-text-primary"}`}
          >
            <Crosshair size={14} /> <span className="hidden sm:inline">Fit</span>
          </button>
          <button onClick={reset} aria-label="Reset layers" title="Put every layer back where it started" className={`${headerButton} text-text-secondary hover:text-text-primary`}>
            <RotateCcw size={14} /> <span className="hidden sm:inline">Reset</span>
          </button>
          <div role="group" aria-label="View" className="flex rounded-lg bg-white/[0.06] p-1 ring-1 ring-white/[0.06]">
            <button className={seg(!exploded)} aria-pressed={!exploded} aria-label="Flat" onClick={() => setExploded(false)}><Square size={13} /> <span className="max-[400px]:hidden">Flat</span></button>
            <button className={seg(exploded)} aria-pressed={exploded} aria-label="Spread out" onClick={() => setExploded(true)}><Box size={13} /> <span className="max-[400px]:hidden">Spread out</span></button>
          </div>
          <button onClick={onClose} aria-label="Close layers" className="flex h-10 w-10 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary sm:h-8 sm:w-8"><X size={17} /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col wide:flex-row">
        <LayerStage
          layers={layers}
          trims={trims}
          empty={empty}
          canvas={canvasSize}
          alpha={alpha}
          holdObjects={aligning}
          exploded={exploded}
          selected={selected}
          onSelect={setSelected}
          onPlace={place}
          onImageError={(l) => setNotice(`Could not load ${l.label}`)}
        />

        <aside className="flex max-h-[50dvh] min-h-0 shrink-0 flex-col overflow-y-auto border-t border-white/[0.07] bg-black/20 backdrop-blur-sm wide:max-h-none wide:w-[22rem] wide:border-l wide:border-t-0">
          <LayerList
            layers={layers}
            trims={trims}
            empty={empty}
            selected={selected}
            busy={busy}
            onSelect={setSelected}
            onToggle={(id) => update(id, { visible: !layers.find((l) => l.id === id)?.visible })}
            onMove={move}
            onDownload={(l, position) => void downloadLayer(l, position)}
          />
          <LayerActions
            busy={busy}
            notice={notice}
            onZip={() => void downloadZip()}
            onPicture={() => void downloadComposite()}
            onSave={() => void saveComposite()}
            onBlend={onBlend ? () => void blend() : undefined}
            onDelete={onDelete ? () => void deleteSplit() : undefined}
          />
        </aside>
      </div>
    </div>
  );
}
