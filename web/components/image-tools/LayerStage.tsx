"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { FULL_CROP, naturalCard, spreadCards, type Card, type Crop, type Placement } from "@/lib/layers";
import LayerThumb from "./LayerThumb";
import type { AlphaMap, CanvasSize, StudioLayer } from "./layerCanvas";

const EXPLODE_STEP = 90; // px between layers in the spread-out view
const EASE = "0.6s cubic-bezier(0.2, 0.8, 0.2, 1)";

/** Room kept around the canvas: the name chip / hint sits in the bottom strip. */
const SIDE = 40;
const TOP_BOTTOM = 76;

/**
 * The picture itself: the layers laid on a canvas, flat or spread out in 3D.
 * Flat, an object can be picked and dragged; each layer is drawn, outlined and
 * picked by its visible content, not by its whole (usually much larger) sheet.
 */
export default function LayerStage({
  layers,
  trims,
  empty,
  canvas,
  alpha,
  holdObjects,
  exploded,
  selected,
  onSelect,
  onPlace,
  onImageError,
}: {
  layers: StudioLayer[];
  trims: Record<number, Crop>;
  /** Layers with nothing on them: there is nothing to draw, outline or pick. */
  empty: ReadonlySet<number>;
  canvas: CanvasSize;
  alpha: AlphaMap;
  /** Keep the objects (not the background) invisible for now; they fade in when released. */
  holdObjects: boolean;
  exploded: boolean;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onPlace: (id: number, place: Placement) => void;
  /** A layer's image could not be loaded. */
  onImageError: (layer: StudioLayer) => void;
}) {
  // Layers whose file would not load: drawn as nothing rather than a broken-image icon.
  const [broken, setBroken] = useState<Set<number>>(() => new Set());
  const areaRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  // Which layer the pointer is over, remembered with the view it was seen in so
  // that switching views starts with nothing hovered.
  const [hover, setHover] = useState<{ exploded: boolean; id: number } | null>(null);
  const hovered = hover && hover.exploded === exploded ? hover.id : null;
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; startX: number; startY: number; x: number; y: number } | null>(null);

  // Fit the canvas into the space available, whatever shape that is.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const ratio = canvas.width / canvas.height;
      const w = Math.max(0, Math.min(el.clientWidth - SIDE, (el.clientHeight - TOP_BOTTOM) * ratio));
      setFit({ w, h: w / ratio });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvas.width, canvas.height]);

  const spread = useMemo(() => spreadCards(layers.filter((l) => !empty.has(l.id)), trims, canvas), [layers, trims, canvas, empty]);
  const cardOf = (l: StudioLayer): Card | undefined => (exploded ? spread[l.id] : naturalCard(l, trims[l.id] ?? FULL_CROP, canvas));

  /** The topmost visible object under a point (fractions of the canvas). The background is never picked here. */
  const pick = (u: number, v: number): StudioLayer | undefined => {
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (l.visible && l.id !== 0 && alpha.hit(l, canvas, u, v)) return l;
    }
    return undefined;
  };

  const fractions = (e: React.PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { rect, u: (e.clientX - rect.left) / rect.width, v: (e.clientY - rect.top) / rect.height };
  };

  const endDrag = () => { drag.current = null; setDragging(false); };

  const onPointerDown = (e: React.PointerEvent) => {
    // Only the primary button (or a touch) grabs: a right-click is for the browser's menu.
    if (exploded || e.button !== 0) return;
    const { u, v } = fractions(e);
    // The background only moves once it has been chosen in the list.
    const target = pick(u, v) ?? (selected === 0 ? layers.find((l) => l.id === 0) : undefined);
    if (!target) { onSelect(null); return; }
    onSelect(target.id);
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: target.id, startX: e.clientX, startY: e.clientY, x: target.place.x, y: target.place.y };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const { rect, u, v } = fractions(e);
    if (d) {
      // The button was let go somewhere we never heard about (another window, a dialog).
      if (e.pointerType === "mouse" && e.buttons === 0) { endDrag(); return; }
      const layer = layers.find((l) => l.id === d.id);
      if (layer) onPlace(d.id, { ...layer.place, x: d.x + (e.clientX - d.startX) / rect.width, y: d.y + (e.clientY - d.startY) / rect.height });
      return;
    }
    if (exploded || e.pointerType !== "mouse") return;
    const id = pick(u, v)?.id ?? null;
    if (id !== hovered) setHover(id === null ? null : { exploded: false, id });
  };

  const named = layers.find((l) => l.id === (hovered ?? selected));
  const hasRow = Object.values(spread).some((c) => c.z > 0);
  // On a phone there is less room either side of the canvas for the row of cut-outs.
  const narrow = fit.w < 400;

  return (
    <div
      ref={areaRef}
      className="relative flex min-h-[180px] flex-1 items-center justify-center overflow-hidden px-5 pb-14 pt-5"
      style={{ perspective: 2200, perspectiveOrigin: "58% 42%" }}
    >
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
          cursor: exploded ? "default" : dragging ? "grabbing" : hovered !== null ? "grab" : "default",
          borderRadius: exploded ? 0 : 4,
          boxShadow: exploded ? "none" : "0 30px 80px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.06)",
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => { if (!exploded && !drag.current) setHover(null); }}
      >
        {layers.map((l) => {
          if (!l.visible || empty.has(l.id)) return null;
          const card = cardOf(l);
          if (!card) return null;
          const { crop } = card;
          const chosen = selected === l.id;
          const over = hovered === l.id;
          const motion = dragging ? "" : `left ${EASE}, top ${EASE}, width ${EASE}, height ${EASE}, transform ${EASE}, border-radius ${EASE}, box-shadow ${EASE}`;
          return (
            <div
              key={l.id}
              {...(exploded ? { onPointerEnter: () => setHover({ exploded: true, id: l.id }), onPointerLeave: () => setHover(null), onClick: () => onSelect(l.id) } : {})}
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
                boxShadow: [chosen ? "0 0 0 8px rgba(0,0,0,0.4)" : "", exploded ? "0 18px 40px rgba(0,0,0,0.45)" : ""].filter(Boolean).join(", ") || "none",
                outline: chosen ? "2px dashed rgba(255,255,255,0.95)" : over ? "1px dashed rgba(255,255,255,0.6)" : "2px dashed transparent",
                outlineOffset: 3,
                cursor: exploded ? "pointer" : undefined,
                opacity: holdObjects && l.id !== 0 ? 0 : 1,
                pointerEvents: holdObjects && l.id !== 0 ? "none" : undefined,
                transition: [motion, "opacity 0.35s ease"].filter(Boolean).join(", "),
              }}
            >
              <LayerImage
                layer={l}
                hidden={broken.has(l.id)}
                onError={() => {
                  if (broken.has(l.id)) return;
                  setBroken((prev) => new Set(prev).add(l.id));
                  onImageError(l);
                }}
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
        <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md bg-white py-1.5 pl-3.5 pr-2 text-xs font-medium text-black shadow-xl">
          {named.label}
          <LayerThumb layer={named} crop={trims[named.id]} className="h-5 w-5 rounded-sm bg-neutral-300" />
        </div>
      ) : (
        <p className="pointer-events-none absolute bottom-4 left-1/2 hidden -translate-x-1/2 whitespace-nowrap text-xs text-text-secondary/70 sm:block">
          {exploded ? "Hover a layer to see its name" : "Drag an object to move it. Arrow keys nudge the chosen layer."}
        </p>
      )}
    </div>
  );
}

/**
 * A layer's picture. The small preview (already fetched for the list) shows at
 * once; the full-size file replaces it as soon as it has loaded, so layers do not
 * pop in half-decoded on a slow connection.
 */
function LayerImage({ layer, hidden, onError, style }: { layer: StudioLayer; hidden: boolean; onError: () => void; style: CSSProperties }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = () => { if (live) setFull(true); };
    img.src = layer.url;
    return () => { live = false; };
  }, [layer.url]);
  return (
    <img
      src={full ? layer.url : layer.thumbnailUrl}
      alt={layer.label}
      draggable={false}
      onError={onError}
      style={{ ...style, visibility: hidden ? "hidden" : "visible" }}
    />
  );
}
