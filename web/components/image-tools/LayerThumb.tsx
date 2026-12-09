import { FULL_CROP, type Crop } from "@/lib/layers";
import type { StudioLayer } from "./layerCanvas";

/**
 * A layer's visible content, trimmed and fitted into a square, so a small
 * object on a big transparent sheet is still recognisable. `className` sets the
 * size and shape of the square.
 */
export default function LayerThumb({ layer, crop = FULL_CROP, className }: { layer: Pick<StudioLayer, "thumbnailUrl" | "width" | "height">; crop?: Crop; className: string }) {
  const cw = crop.x1 - crop.x0;
  const ch = crop.y1 - crop.y0;
  const aspect = (cw * layer.width) / (ch * layer.height);
  const box = aspect >= 1 ? { width: "100%", height: `${100 / aspect}%` } : { width: `${100 * aspect}%`, height: "100%" };
  return (
    <span className={`checkerboard relative flex shrink-0 items-center justify-center overflow-hidden ${className}`}>
      <span className="relative block overflow-hidden" style={box}>
        <img
          src={layer.thumbnailUrl}
          alt=""
          draggable={false}
          className="absolute max-w-none"
          style={{ width: `${100 / cw}%`, left: `${(-crop.x0 / cw) * 100}%`, top: `${(-crop.y0 / ch) * 100}%` }}
        />
      </span>
    </span>
  );
}
