"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Box, Layers, RotateCcw, Square, X } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { initialPlacement, type Crop, type Placement } from "@/lib/layers";
import type { AlignInput } from "@/lib/layerAlign";
import { useModalBehavior } from "@/lib/hooks/useModalBehavior";
import { saveBlob, slug } from "@/lib/saveBlob";
import type { GeneratedImageMeta } from "@/lib/types";
import LayerActions from "./LayerActions";
import LayerList from "./LayerList";
import LayerStage from "./LayerStage";
import { AlphaMap, alignLayers, renderComposite, type StudioLayer } from "./layerCanvas";

const pad = (n: number) => String(n + 1).padStart(2, "0");
const samePlace = (a: Placement, b: Placement) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.w - b.w) < 1e-6;
const seg = (on: boolean) =>
  `flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors max-sm:px-3 ${on ? "bg-white/15 text-white shadow-sm" : "text-text-secondary hover:text-text-primary"}`;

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
  onDelete?: (id: string) => void;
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

  // Where the model's layers really belong over the original, once worked out.
  const [aligned, setAligned] = useState<Record<number, Placement>>({});
  const startPlace = useCallback((l: { width: number; height: number }) => initialPlacement(l, canvasSize, source[0] ?? l), [canvasSize, source]);
  const startingLayers = useCallback(
    (): StudioLayer[] => source.map((l, id) => ({ ...l, id, place: aligned[id] ?? startPlace(l), visible: true })),
    [source, aligned, startPlace],
  );
  const [layers, setLayers] = useState<StudioLayer[]>(startingLayers);
  const [selected, setSelected] = useState<number | null>(null);
  const [exploded, setExploded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [trims, setTrims] = useState<Record<number, Crop>>({});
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
      const inputs: AlignInput[] = [];
      source.forEach((l, id) => {
        const pixels = alpha.raster(id);
        if ((id > 0 || reshaped) && pixels) inputs.push({ id, width: l.width, height: l.height, pixels, crop: crops[id], start: startPlace(l) });
      });
      const found = await alignLayers(pictureUrl, canvasSize, inputs).catch(() => ({}) as Record<number, Placement>);
      if (!live) return;
      if (Object.keys(found).length > 0) {
        setAligned(found);
        setLayers((prev) => prev.map((l) => (found[l.id] && samePlace(l.place, startPlace(l)) ? { ...l, place: found[l.id] } : l)));
      }
      setAligning(false);
    }).catch(() => { if (live) setAligning(false); });
    return () => { live = false; window.clearTimeout(giveUp); };
  }, [source, canvasSize, image.id, image.thumbnailUrl, alpha, startPlace]);

  const update = useCallback((id: number, change: Partial<StudioLayer>) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...change } : l)));
  }, []);

  const nudge = useCallback((id: number, dx: number, dy: number) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, place: { ...l.place, x: l.place.x + dx, y: l.place.y + dy } } : l)));
  }, []);

  // Arrow keys nudge the chosen layer (Shift for a bigger step), unless something is being typed into.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      const step = e.shiftKey ? 0.05 : 0.01;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (selected !== null && !exploded && !typing && arrows[e.key]) {
        e.preventDefault();
        nudge(selected, ...arrows[e.key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, exploded, nudge]);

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

  const downloadLayer = (l: StudioLayer, position: number) =>
    run(`layer-${l.id}`, async () => {
      const res = await fetch(l.url);
      if (!res.ok) throw new Error("Could not download that layer");
      await saveBlob(await res.blob(), `${pad(position)}-${slug(l.label)}.png`);
    });

  const downloadZip = () =>
    run("zip", async () => {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      for (const [position, l] of layers.entries()) {
        const res = await fetch(l.url);
        if (!res.ok) throw new Error("Could not download every layer");
        zip.file(`${pad(position)}-${slug(l.label)}.png`, await res.blob());
      }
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
        <h2 className="min-w-0 truncate text-sm font-semibold">{layers.length} layers</h2>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <button
            onClick={() => { setLayers(startingLayers()); setSelected(null); }}
            aria-label="Reset layers"
            title="Put every layer back where it started"
            className="flex h-10 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary sm:h-8 sm:px-3"
          >
            <RotateCcw size={14} /> <span className="hidden sm:inline">Reset</span>
          </button>
          <div role="group" aria-label="View" className="flex rounded-lg bg-white/[0.06] p-1 ring-1 ring-white/[0.06]">
            <button className={seg(!exploded)} aria-pressed={!exploded} onClick={() => setExploded(false)}><Square size={13} /> Flat</button>
            <button className={seg(exploded)} aria-pressed={exploded} onClick={() => setExploded(true)}><Box size={13} /> Spread out</button>
          </div>
          <button onClick={onClose} aria-label="Close layers" className="flex h-10 w-10 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary sm:h-8 sm:w-8"><X size={17} /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col wide:flex-row">
        <LayerStage
          layers={layers}
          trims={trims}
          canvas={canvasSize}
          alpha={alpha}
          holdObjects={aligning}
          exploded={exploded}
          selected={selected}
          onSelect={setSelected}
          onPlace={(id, place) => update(id, { place })}
          onImageError={(l) => setNotice(`Could not load ${l.label}`)}
        />

        <aside className="flex max-h-[50dvh] min-h-0 shrink-0 flex-col overflow-y-auto border-t border-white/[0.07] bg-black/20 backdrop-blur-sm wide:max-h-none wide:w-[22rem] wide:border-l wide:border-t-0">
          <LayerList
            layers={layers}
            trims={trims}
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
            onDelete={onDelete ? () => { onDelete(image.id); onClose(); } : undefined}
          />
        </aside>
      </div>
    </div>
  );
}
