"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { DetectedObject } from "@/lib/types";

/** What has been selected. Positions and widths are fractions of the image, so they survive resizing. */
export type Shape =
  | { kind: "stroke"; size: number; points: { x: number; y: number }[] }
  | { kind: "rect"; x0: number; y0: number; x1: number; y1: number };

export type SelectMode = "brush" | "box" | "objects";

const CANVAS_MAX = 1024;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function canvasSize(width: number, height: number) {
  const scale = Math.min(1, CANVAS_MAX / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function paint(ctx: CanvasRenderingContext2D, shapes: Shape[], fill: string, outline?: string) {
  const { width, height } = ctx.canvas;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const shape of shapes) {
    ctx.strokeStyle = fill;
    ctx.fillStyle = fill;
    if (shape.kind === "rect") {
      const x = Math.min(shape.x0, shape.x1) * width;
      const y = Math.min(shape.y0, shape.y1) * height;
      const w = Math.abs(shape.x1 - shape.x0) * width;
      const h = Math.abs(shape.y1 - shape.y0) * height;
      ctx.fillRect(x, y, w, h);
      if (outline) {
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 7]);
        ctx.strokeRect(x, y, w, h);
        ctx.setLineDash([]);
      }
      continue;
    }
    ctx.lineWidth = shape.size * width;
    ctx.beginPath();
    ctx.moveTo(shape.points[0].x * width, shape.points[0].y * height);
    // A tap with no movement still has to leave a dot.
    if (shape.points.length === 1) ctx.lineTo(shape.points[0].x * width + 0.01, shape.points[0].y * height);
    for (const p of shape.points.slice(1)) ctx.lineTo(p.x * width, p.y * height);
    ctx.stroke();
  }
}

/** Base64 PNG with the selection white on black, which is the model's mask format. */
export function renderMask(shapes: Shape[], imageWidth: number, imageHeight: number): string {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, canvasSize(imageWidth, imageHeight));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  paint(ctx, shapes, "#fff");
  return canvas.toDataURL("image/png").split(",")[1];
}

/** The image with a selection layer over it: paint, drag a box, or pick a detected object. */
export default function SelectionCanvas({
  src,
  mode,
  brush,
  shapes,
  setShapes,
  objects,
  picked,
  onPick,
  onImageSize,
}: {
  src: string;
  mode: SelectMode;
  brush: number;
  shapes: Shape[];
  setShapes: Dispatch<SetStateAction<Shape[]>>;
  objects: DetectedObject[];
  picked: number | null;
  onPick: (index: number) => void;
  onImageSize: (size: { width: number; height: number }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size) return;
    Object.assign(canvas, canvasSize(size.width, size.height));
    paint(canvas.getContext("2d")!, shapes, "#a3e635", "#ffffff");
  }, [shapes, size]);

  const pointFrom = (e: React.PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: clamp((e.clientX - rect.left) / rect.width), y: clamp((e.clientY - rect.top) / rect.height) };
  };

  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = pointFrom(e);
    setShapes((prev) => [...prev, mode === "box" ? { kind: "rect", x0: p.x, y0: p.y, x1: p.x, y1: p.y } : { kind: "stroke", size: brush, points: [p] }]);
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const p = pointFrom(e);
    setShapes((prev) => {
      const last = prev[prev.length - 1];
      if (!last) return prev;
      const next: Shape = last.kind === "rect" ? { ...last, x1: p.x, y1: p.y } : { ...last, points: [...last.points, p] };
      return [...prev.slice(0, -1), next];
    });
  };

  const onUp = () => {
    if (!drawing.current) return;
    drawing.current = false;
    // A box that was only tapped is not a selection.
    setShapes((prev) => {
      const last = prev[prev.length - 1];
      return last?.kind === "rect" && (Math.abs(last.x1 - last.x0) < 0.015 || Math.abs(last.y1 - last.y0) < 0.015) ? prev.slice(0, -1) : prev;
    });
  };

  return (
    <div className="relative inline-block max-w-full select-none">
      <img
        src={src}
        alt="Image to edit"
        draggable={false}
        className="block max-h-[44vh] max-w-full rounded-lg"
        onLoad={(e) => {
          const natural = { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight };
          setSize(natural);
          onImageSize(natural);
        }}
      />
      <canvas
        ref={canvasRef}
        aria-label="Select the area to change"
        className={`absolute inset-0 h-full w-full touch-none rounded-lg opacity-60 ${mode === "objects" ? "pointer-events-none" : "cursor-crosshair"}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      {mode === "objects" && objects.map((o, i) => (
        <button
          key={`${o.label}-${i}`}
          type="button"
          onClick={() => onPick(i)}
          aria-label={`Select ${o.label}`}
          className={`absolute rounded-lg border-2 border-dashed transition-colors ${picked === i ? "border-accent bg-accent/15" : "border-white/80 hover:border-accent hover:bg-white/10"}`}
          style={{ left: `${o.box.x0 * 100}%`, top: `${o.box.y0 * 100}%`, width: `${(o.box.x1 - o.box.x0) * 100}%`, height: `${(o.box.y1 - o.box.y0) * 100}%` }}
        >
          <span className="absolute left-1 top-1 max-w-[90%] truncate rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-black shadow">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
