"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Download, Layers, RotateCcw, Save, Sparkles, Square, Trash2, X } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { FULL_CROP, initialPlacement, spreadCards, type Card, type Crop, type Placement } from "@/lib/layers";
import type { AlignInput } from "@/lib/layerAlign";
import { saveBlob, slug } from "@/lib/saveBlob";
import type { GeneratedImageMeta } from "@/lib/types";
import LayerList from "./LayerList";
import { AlphaMap, alignLayers, boxOf, renderComposite, type StudioLayer } from "./layerCanvas";

const EXPLODE_STEP = 90; // px between layers in the spread-out view
const EASE = "0.6s cubic-bezier(0.2, 0.8, 0.2, 1)";

const pad = (n: number) => String(n + 1).padStart(2, "0");
const samePlace = (a: Placement, b: Placement) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.w - b.w) < 1e-6;
const secondary = "flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] py-2.5 text-xs font-medium text-text-primary transition-colors hover:bg-white/[0.09] disabled:opacity-40";
const seg = (on: boolean) =>
  `flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${on ? "bg-white/15 text-white shadow-sm" : "text-text-secondary hover:text-text-primary"}`;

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
  const source = useMemo(() => image.layers ?? [], [image.layers]);
  const canvasSize = useMemo(() => ({ width: image.width, height: image.height }), [image.width, image.height]);

  // Where the model's layers really belong over the original, once worked out.
  const [aligned, setAligned] = useState<Record<number, Placement>>({});
  const startingLayers = useCallback(
    (): StudioLayer[] => source.map((l, id) => ({ ...l, id, place: aligned[id] ?? initialPlacement(l, canvasSize, source[0] ?? l), visible: true })),
    [source, canvasSize, aligned],
  );
  const [layers, setLayers] = useState<StudioLayer[]>(startingLayers);
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [exploded, setExploded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [trims, setTrims] = useState<Record<number, Crop>>({});

  const areaRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const alpha = useRef(new AlphaMap());
  const drag = useRef<{ id: number; startX: number; startY: number; x: number; y: number } | null>(null);

  // Fit the canvas into the space available, whatever shape that is.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const ratio = canvasSize.width / canvasSize.height;
      const w = Math.max(0, Math.min(el.clientWidth - 40, (el.clientHeight - 84) * ratio));
      setFit({ w, h: w / ratio });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvasSize]);

  // Read each layer's pixels (to trim it and to hit-test it), then line the
  // layers up with the original picture: the model redraws objects and does not
  // always keep their size or spot. Anything the user has already dragged is kept.
  useEffect(() => {
    let live = true;
    const pictureUrl = image.thumbnailUrl ?? `/api/images/${image.id}/download`;
    void Promise.all(
      source.map(async (l, id) => {
        const crop = await alpha.current.add({ ...l, id, place: { x: 0, y: 0, w: 1 }, visible: true });
        if (live) setTrims((prev) => ({ ...prev, [id]: crop }));
        return crop;
      }),
    ).then(async (crops) => {
      if (!live) return;
      const inputs: AlignInput[] = [];
      source.forEach((l, id) => {
        const pixels = alpha.current.raster(id);
        if (id > 0 && pixels) inputs.push({ id, width: l.width, height: l.height, pixels, crop: crops[id], start: initialPlacement(l, canvasSize, source[0] ?? l) });
      });
      const found = await alignLayers(pictureUrl, canvasSize, inputs).catch(() => ({}) as Record<number, Placement>);
      if (!live || Object.keys(found).length === 0) return;
      setAligned(found);
      setLayers((prev) => prev.map((l) => {
        const start = initialPlacement(l, canvasSize, source[0] ?? l);
        return found[l.id] && samePlace(l.place, start) ? { ...l, place: found[l.id] } : l;
      }));
    });
    return () => { live = false; };
  }, [source, canvasSize, image.id, image.thumbnailUrl]);

  const spread = useMemo(() => spreadCards(layers, trims, canvasSize), [layers, trims, canvasSize]);
  const flatCard = useCallback((l: StudioLayer): Card => {
    const box = boxOf(l, canvasSize);
    return { x: box.x, y: box.y, w: box.w, h: box.h, z: 0, crop: FULL_CROP };
  }, [canvasSize]);

  const update = useCallback((id: number, change: Partial<StudioLayer>) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...change } : l)));
  }, []);

  const nudge = useCallback((id: number, dx: number, dy: number) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, place: { ...l.place, x: l.place.x + dx, y: l.place.y + dy } } : l)));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
      const step = e.shiftKey ? 0.05 : 0.01;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (selected !== null && !exploded && !typing && arrows[e.key]) {
        e.preventDefault();
        nudge(selected, ...arrows[e.key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, selected, exploded, nudge]);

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

  // Dragging works on the flat canvas: pick whatever visible thing is under the
  // pointer (never the background, which is only moved once chosen in the list).
  const onPointerDown = (e: React.PointerEvent) => {
    if (exploded) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    let target: StudioLayer | undefined;
    for (let i = layers.length - 1; i >= 0 && !target; i--) {
      const l = layers[i];
      if (l.visible && l.id !== 0 && alpha.current.hit(l, canvasSize, u, v)) target = l;
    }
    if (!target && selected === 0) target = layers.find((l) => l.id === 0);
    if (!target) { setSelected(null); return; }
    setSelected(target.id);
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: target.id, startX: e.clientX, startY: e.clientY, x: target.place.x, y: target.place.y };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const layer = layers.find((l) => l.id === d.id);
    if (!layer) return;
    update(d.id, { place: { ...layer.place, x: d.x + (e.clientX - d.startX) / rect.width, y: d.y + (e.clientY - d.startY) / rect.height } });
  };

  const endDrag = () => { drag.current = null; setDragging(false); };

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

  const named = layers.find((l) => l.id === (hovered ?? selected));
  const hasRow = Object.values(spread).some((c) => c.z > 0);
  // On a phone there is less room either side of the canvas for the row of cut-outs.
  const narrow = fit.w < 400;

  return (
    <div
      className="fixed inset-0 z-[200] flex flex-col text-text-primary"
      role="dialog"
      aria-label="Layers"
      style={{ background: "radial-gradient(1100px 620px at 42% 30%, #1d2026 0%, #0d0e11 62%, #08090a 100%)" }}
    >
      <header className="flex shrink-0 items-center gap-3 px-4 py-3 sm:px-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent"><Layers size={17} /></div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold leading-tight">{layers.length} layers</h2>
          <p className="truncate text-xs text-text-secondary/60">{image.prompt.replace(/^Layers: /, "")}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {!exploded && (
            <button onClick={() => { setLayers(startingLayers()); setSelected(null); }} title="Put every layer back where it started" className="hidden h-8 items-center gap-1.5 rounded-md px-3 text-xs text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary sm:flex">
              <RotateCcw size={13} /> Reset
            </button>
          )}
          <div className="flex rounded-lg bg-white/[0.06] p-1 ring-1 ring-white/[0.06]">
            <button className={seg(!exploded)} onClick={() => setExploded(false)}><Square size={13} /> Flat</button>
            <button className={seg(exploded)} onClick={() => setExploded(true)}><Box size={13} /> Spread out</button>
          </div>
          <button onClick={onClose} aria-label="Close layers" className="flex h-8 w-8 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/10 hover:text-text-primary"><X size={17} /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div ref={areaRef} className="relative flex h-[44dvh] shrink-0 items-center justify-center overflow-hidden lg:h-auto lg:flex-1" style={{ perspective: 2200, perspectiveOrigin: "58% 42%" }}>
          <div
            className={exploded ? "" : "checkerboard"}
            style={{
              width: fit.w,
              height: fit.h,
              position: "relative",
              transformStyle: "preserve-3d",
              transform: exploded ? `translateX(${hasRow ? (narrow ? 32 : 22) : 4}%) rotateY(-30deg) rotateX(4deg) scale(${hasRow ? (narrow ? 0.46 : 0.54) : 0.7})` : "none",
              transition: `transform ${EASE}`,
              touchAction: "none",
              cursor: exploded ? "default" : "grab",
              borderRadius: exploded ? 0 : 4,
              boxShadow: exploded ? "none" : "0 30px 80px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.06)",
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {layers.map((l) => {
              if (!l.visible) return null;
              const card = exploded ? spread[l.id] : flatCard(l);
              if (!card) return null;
              const { crop } = card;
              const active = selected === l.id || (exploded && hovered === l.id);
              const motion = dragging ? "none" : `left ${EASE}, top ${EASE}, width ${EASE}, height ${EASE}, transform ${EASE}, border-radius ${EASE}, box-shadow ${EASE}`;
              return (
                <div
                  key={l.id}
                  onPointerEnter={() => setHovered(l.id)}
                  onPointerLeave={() => setHovered(null)}
                  onClick={exploded ? () => setSelected(l.id) : undefined}
                  style={{
                    position: "absolute",
                    left: `${card.x * 100}%`,
                    top: `${card.y * 100}%`,
                    width: `${card.w * 100}%`,
                    height: `${card.h * 100}%`,
                    transform: `translateZ(${card.z * EXPLODE_STEP}px)`,
                    borderRadius: exploded ? 4 : l.id === 0 ? 4 : 0,
                    overflow: "hidden",
                    // A dark halo keeps the dashed outline visible on light pictures too.
                    boxShadow: [active ? "0 0 0 8px rgba(0,0,0,0.4)" : "", exploded ? "0 18px 40px rgba(0,0,0,0.45)" : ""].filter(Boolean).join(", ") || "none",
                    outline: active ? "2px dashed rgba(255,255,255,0.95)" : "2px dashed transparent",
                    outlineOffset: 3,
                    cursor: exploded ? "pointer" : undefined,
                    transition: motion,
                  }}
                >
                  <img
                    src={l.url}
                    alt={l.label}
                    draggable={false}
                    style={{
                      position: "absolute",
                      // The page's base styles cap images at their parent's width,
                      // which would undo the trim.
                      maxWidth: "none",
                      width: `${100 / (crop.x1 - crop.x0)}%`,
                      left: `${(-crop.x0 / (crop.x1 - crop.x0)) * 100}%`,
                      top: `${(-crop.y0 / (crop.y1 - crop.y0)) * 100}%`,
                      userSelect: "none",
                      transition: dragging ? "none" : `width ${EASE}, left ${EASE}, top ${EASE}`,
                    }}
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0"
                    style={{ borderRadius: "inherit", boxShadow: exploded ? "inset 0 0 0 1px rgba(255,255,255,0.5)" : "none", transition: `box-shadow ${EASE}` }}
                  />
                </div>
              );
            })}
          </div>

          {named ? (
            <div className="pointer-events-none absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md bg-white py-1.5 pl-3.5 pr-2 text-xs font-medium text-black shadow-xl">
              {named.label}
              <img src={named.thumbnailUrl} alt="" className="h-5 w-5 rounded-sm bg-neutral-300 object-cover" />
            </div>
          ) : (
            <p className="pointer-events-none absolute bottom-4 left-1/2 hidden -translate-x-1/2 whitespace-nowrap text-xs text-text-secondary/50 sm:block">
              {exploded ? "Hover a layer to see its name" : "Drag an object to move it. Arrow keys nudge the chosen layer."}
            </p>
          )}
        </div>

        <aside className="flex min-h-0 flex-1 flex-col border-t border-white/[0.07] bg-black/20 backdrop-blur-sm lg:w-[22rem] lg:flex-none lg:border-l lg:border-t-0">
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

          <div className="shrink-0 space-y-2 border-t border-white/[0.07] p-3">
            {notice && <p className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-center text-xs text-text-secondary">{notice}</p>}
            <button className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40" disabled={busy !== null} onClick={() => void downloadZip()}>
              <Download size={15} /> {busy === "zip" ? "Preparing…" : "Download all layers"}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button className={secondary} disabled={busy !== null} onClick={() => void downloadComposite()}><Download size={13} /> {busy === "composite" ? "Preparing…" : "Picture"}</button>
              <button className={secondary} disabled={busy !== null} onClick={() => void saveComposite()}><Save size={13} /> {busy === "save" ? "Saving…" : "Save to gallery"}</button>
            </div>
            {onBlend && (
              <button className={`${secondary} w-full border-accent/25 bg-accent/10 text-accent hover:bg-accent/15`} disabled={busy !== null} onClick={() => void blend()} title="Sends your arrangement to Nano Banana 3 to match lighting and add shadows">
                <Sparkles size={14} /> Blend with AI
              </button>
            )}
            {onDelete && (
              <button
                className="flex w-full items-center justify-center gap-2 py-1 text-xs text-red-400/70 transition-colors hover:text-red-400"
                onClick={() => { if (!confirmDelete) setConfirmDelete(true); else { onDelete(image.id); onClose(); } }}
              >
                <Trash2 size={13} /> {confirmDelete ? "Tap again to delete all layers" : "Delete"}
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
