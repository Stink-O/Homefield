"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Box, Download, Eye, EyeOff, Layers, Square, Trash2, X } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { initialPlacement } from "@/lib/layers";
import { saveBlob, slug } from "@/lib/saveBlob";
import type { GeneratedImageMeta } from "@/lib/types";
import { AlphaMap, boxOf, renderComposite, type StudioLayer } from "./layerCanvas";

const EXPLODE_STEP = 72; // px between layers in the exploded view

const action = "flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--border)] py-2.5 text-xs font-medium text-text-primary hover:bg-[var(--chrome-surface-hover)] disabled:opacity-40";
const tab = (on: boolean) =>
  `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${on ? "bg-accent/15 text-accent" : "text-text-secondary hover:text-text-primary"}`;

const pad = (n: number) => String(n + 1).padStart(2, "0");

/**
 * A layer split, opened. Layers can be dragged around on a flat canvas or
 * spread out in 3D, switched on and off, reordered, and downloaded one by one
 * or flattened back into a picture.
 */
export default function LayerStudio({
  image,
  onClose,
  onDelete,
}: {
  image: GeneratedImageMeta;
  onClose: () => void;
  onDelete?: (id: string) => void;
}) {
  const { state, dispatch } = useApp();
  const source = useMemo(() => image.layers ?? [], [image.layers]);
  const canvasSize = useMemo(() => ({ width: image.width, height: image.height }), [image.width, image.height]);

  const [layers, setLayers] = useState<StudioLayer[]>(() =>
    source.map((l, id) => ({ ...l, id, place: initialPlacement(l, canvasSize, source[0] ?? l), visible: true })),
  );
  const [selected, setSelected] = useState<number | null>(null);
  const [exploded, setExploded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const areaRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const alpha = useRef(new AlphaMap());
  const drag = useRef<{ id: number; startX: number; startY: number; x: number; y: number } | null>(null);

  // Fit the canvas into the space available, whatever shape that is.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const ratio = canvasSize.width / canvasSize.height;
      const w = Math.max(0, Math.min(el.clientWidth - 32, (el.clientHeight - 32) * ratio));
      setFit({ w, h: w / ratio });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvasSize]);

  useEffect(() => {
    source.forEach((l, id) => void alpha.current.add({ ...l, id, place: { x: 0, y: 0, w: 1 }, visible: true }));
  }, [source]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = useCallback((id: number, change: Partial<StudioLayer>) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...change } : l)));
  }, []);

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

  const stageStyle: React.CSSProperties = {
    width: fit.w,
    height: fit.h,
    position: "relative",
    transformStyle: "preserve-3d",
    transform: exploded ? "rotateX(58deg) rotateZ(-34deg) scale(0.78)" : "none",
    transition: "transform 0.5s ease",
    touchAction: "none",
    cursor: exploded ? "default" : "grab",
  };

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-black" role="dialog" aria-label="Layers">
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--chrome-border)] px-4 py-3">
        <Layers size={16} className="text-accent" />
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-primary">{layers.length} layers</h2>
          <p className="truncate text-xs text-text-secondary/60">{image.prompt.replace(/^Layers: /, "")}</p>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button className={tab(!exploded)} onClick={() => setExploded(false)}><Square size={13} /> Flat</button>
          <button className={tab(exploded)} onClick={() => setExploded(true)}><Box size={13} /> Spread out</button>
        </div>
        <button onClick={onClose} aria-label="Close layers" className="text-text-secondary hover:text-text-primary"><X size={18} /></button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div ref={areaRef} className="flex h-[44dvh] shrink-0 items-center justify-center overflow-hidden lg:h-auto lg:flex-1" style={{ perspective: 1800 }}>
          <div ref={stageRef} className={exploded ? "" : "checkerboard"} style={stageStyle} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            {layers.map((l, order) => {
              if (!l.visible) return null;
              const box = boxOf(l, canvasSize);
              const chosen = selected === l.id;
              return (
                <img
                  key={l.id}
                  src={l.url}
                  alt={l.label}
                  draggable={false}
                  onClick={exploded ? () => setSelected(l.id) : undefined}
                  style={{
                    position: "absolute",
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.w * 100}%`,
                    transform: `translateZ(${exploded ? order * EXPLODE_STEP : 0}px)`,
                    transition: "transform 0.5s ease",
                    borderRadius: exploded ? 8 : 0,
                    boxShadow: chosen ? "0 0 0 2px #a3e635" : exploded ? "0 0 0 1px rgba(255,255,255,0.5), 0 10px 30px rgba(0,0,0,0.5)" : undefined,
                    userSelect: "none",
                  }}
                />
              );
            })}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col border-t border-[var(--chrome-border)] lg:w-80 lg:flex-none lg:border-l lg:border-t-0">
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
            {[...layers].reverse().map((l) => {
              const position = layers.findIndex((x) => x.id === l.id);
              return (
                <li
                  key={l.id}
                  onClick={() => setSelected(l.id)}
                  className={`flex items-center gap-2 rounded-xl border p-2 ${selected === l.id ? "border-accent/60 bg-accent/10" : "border-[var(--chrome-border)] bg-[var(--chrome-surface)]"}`}
                >
                  <img src={l.thumbnailUrl} alt="" className="checkerboard h-10 w-10 shrink-0 rounded-md object-contain" />
                  <span className="min-w-0 flex-1 truncate text-sm text-text-primary">{l.label}</span>
                  <button aria-label={l.visible ? `Hide ${l.label}` : `Show ${l.label}`} className="p-1.5 text-text-secondary hover:text-text-primary" onClick={(e) => { e.stopPropagation(); update(l.id, { visible: !l.visible }); }}>
                    {l.visible ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>
                  <button aria-label={`Move ${l.label} up`} disabled={position === layers.length - 1} className="p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-25" onClick={(e) => { e.stopPropagation(); move(l.id, 1); }}><ArrowUp size={15} /></button>
                  <button aria-label={`Move ${l.label} down`} disabled={position === 0} className="p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-25" onClick={(e) => { e.stopPropagation(); move(l.id, -1); }}><ArrowDown size={15} /></button>
                  <button aria-label={`Download ${l.label}`} disabled={busy !== null} className="p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-25" onClick={(e) => { e.stopPropagation(); void downloadLayer(l, position); }}><Download size={15} /></button>
                </li>
              );
            })}
          </ul>

          <div className="shrink-0 space-y-2 border-t border-[var(--chrome-border)] p-3">
            {notice && <p className="text-center text-xs text-text-secondary">{notice}</p>}
            <button className={action} disabled={busy !== null} onClick={() => void downloadZip()}><Download size={14} /> {busy === "zip" ? "Preparing…" : "Download all layers (.zip)"}</button>
            <div className="grid grid-cols-2 gap-2">
              <button className={action} disabled={busy !== null} onClick={() => void downloadComposite()}>{busy === "composite" ? "Preparing…" : "Download picture"}</button>
              <button className={action} disabled={busy !== null} onClick={() => void saveComposite()}>{busy === "save" ? "Saving…" : "Save to gallery"}</button>
            </div>
            {onDelete && (
              <button
                className="flex w-full items-center justify-center gap-2 py-1.5 text-xs text-red-400/80 hover:text-red-400"
                onClick={() => { if (!confirmDelete) setConfirmDelete(true); else { onDelete(image.id); onClose(); } }}
              >
                <Trash2 size={13} /> {confirmDelete ? "Tap again to delete all layers" : "Delete"}
              </button>
            )}
            <p className="text-center text-[11px] text-text-secondary/50">Drag a layer on the flat canvas to move it. The background moves once chosen in the list.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
