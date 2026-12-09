"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

/** One brush stroke. Positions and width are fractions of the image, so they survive resizing. */
export interface Stroke {
  size: number;
  points: { x: number; y: number }[];
}

const CANVAS_MAX = 1024;

function canvasSize(width: number, height: number) {
  const scale = Math.min(1, CANVAS_MAX / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function paint(ctx: CanvasRenderingContext2D, strokes: Stroke[], colour: string) {
  const { width, height } = ctx.canvas;
  ctx.strokeStyle = colour;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const { size, points } of strokes) {
    ctx.lineWidth = size * width;
    ctx.beginPath();
    ctx.moveTo(points[0].x * width, points[0].y * height);
    // A tap with no movement still has to leave a dot.
    if (points.length === 1) ctx.lineTo(points[0].x * width + 0.01, points[0].y * height);
    for (const p of points.slice(1)) ctx.lineTo(p.x * width, p.y * height);
    ctx.stroke();
  }
}

/** Base64 PNG with the painted area white on black, which is the model's mask format. */
export function renderMask(strokes: Stroke[], imageWidth: number, imageHeight: number): string {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, canvasSize(imageWidth, imageHeight));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  paint(ctx, strokes, "#fff");
  return canvas.toDataURL("image/png").split(",")[1];
}

/** The image with a paint layer over it. Works with mouse, finger and pen. */
export default function AreaPainter({
  src,
  brush,
  strokes,
  setStrokes,
  onImageSize,
}: {
  src: string;
  brush: number;
  strokes: Stroke[];
  setStrokes: Dispatch<SetStateAction<Stroke[]>>;
  onImageSize: (size: { width: number; height: number }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size) return;
    Object.assign(canvas, canvasSize(size.width, size.height));
    paint(canvas.getContext("2d")!, strokes, "#a3e635");
  }, [strokes, size]);

  const pointFrom = (e: React.PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };

  const stop = () => { drawing.current = false; };

  return (
    <div className="relative inline-block max-w-full select-none">
      <img
        src={src}
        alt="Image to edit"
        draggable={false}
        className="block max-h-[48vh] max-w-full rounded-lg"
        onLoad={(e) => {
          const natural = { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight };
          setSize(natural);
          onImageSize(natural);
        }}
      />
      <canvas
        ref={canvasRef}
        aria-label="Paint the area to change"
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none rounded-lg opacity-50"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const point = pointFrom(e);
          setStrokes((prev) => [...prev, { size: brush, points: [point] }]);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const point = pointFrom(e);
          setStrokes((prev) => {
            const last = prev[prev.length - 1];
            if (!last) return prev;
            return [...prev.slice(0, -1), { ...last, points: [...last.points, point] }];
          });
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
      />
    </div>
  );
}
