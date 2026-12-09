// Canvas work for the layers screen: where a layer sits, whether a point lands
// on something visible, and flattening the layers into one picture.

import { FULL_CROP, type Crop, type Placement } from "@/lib/layers";
import { alignOnRasters, type AlignInput, type Raster } from "@/lib/layerAlign";

export interface StudioLayer {
  /** Stable id: the layer's position in the original split. */
  id: number;
  label: string;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  place: Placement;
  visible: boolean;
}

export interface CanvasSize {
  width: number;
  height: number;
}

/** A layer's box on the canvas, as fractions of the canvas. */
export function boxOf(layer: StudioLayer, canvas: CanvasSize) {
  const { x, y, w } = layer.place;
  const heightPx = (w * canvas.width * layer.height) / layer.width;
  return { x, y, w, h: heightPx / canvas.height };
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${url}`));
    img.src = url;
  });
}

const VISIBLE = 24; // alpha above this counts as part of the object
const MAP_SIDE = 384; // the long side layer pixels are kept at; plenty for trimming, picking and matching

/**
 * The smallest box holding the layer's visible pixels. A stray speck or a faint
 * halo far from the object must not stretch it to the whole sheet, so a row or
 * column only counts once it holds a couple of visible pixels.
 */
function visibleBox(data: Uint8ClampedArray, width: number, height: number): Crop {
  const cols = new Uint32Array(width);
  const rows = new Uint32Array(height);
  let any = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > VISIBLE) {
        cols[x]++;
        rows[y]++;
        any = true;
      }
    }
  }
  if (!any) return FULL_CROP;
  const span = (counts: Uint32Array, min: number): [number, number] => {
    let first = counts.findIndex((n) => n >= min);
    let last = counts.length - 1 - [...counts].reverse().findIndex((n) => n >= min);
    if (first < 0) { // a very thin object: accept any visible pixel
      first = counts.findIndex((n) => n > 0);
      last = counts.length - 1 - [...counts].reverse().findIndex((n) => n > 0);
    }
    return [first, last];
  };
  const [x0, x1] = span(cols, Math.max(2, Math.round(height * 0.004)));
  const [y0, y1] = span(rows, Math.max(2, Math.round(width * 0.004)));
  return { x0: x0 / width, y0: y0 / height, x1: (x1 + 1) / width, y1: (y1 + 1) / height };
}

/** Small copies of each layer's pixels, to ask "is anything visible here?". */
export class AlphaMap {
  private maps = new Map<number, { data: Uint8ClampedArray; width: number; height: number }>();

  /** Remembers the layer's pixels and returns the box its visible content occupies. */
  async add(layer: StudioLayer): Promise<Crop> {
    try {
      const img = await loadImage(layer.thumbnailUrl);
      // Kept small: a long layer list at full thumbnail size would pin a lot of memory.
      const scale = Math.min(1, MAP_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      this.maps.set(layer.id, { data, width: canvas.width, height: canvas.height });
      return visibleBox(data, canvas.width, canvas.height);
    } catch {
      // Not loaded: hit-testing falls back to the layer's box.
      return FULL_CROP;
    }
  }

  /** The layer's remembered pixels, for matching it against the original picture. */
  raster(id: number): Raster | undefined {
    return this.maps.get(id);
  }

  /** True when the point (fractions of the canvas) lands on a visible pixel of the layer. */
  hit(layer: StudioLayer, canvas: CanvasSize, u: number, v: number): boolean {
    const box = boxOf(layer, canvas);
    const lu = (u - box.x) / box.w;
    const lv = (v - box.y) / box.h;
    if (lu < 0 || lu > 1 || lv < 0 || lv > 1) return false;
    const map = this.maps.get(layer.id);
    if (!map) return true;
    const px = Math.min(map.width - 1, Math.floor(lu * map.width));
    const py = Math.min(map.height - 1, Math.floor(lv * map.height));
    return map.data[(py * map.width + px) * 4 + 3] > 16;
  }
}

/** The picture drawn at a given long side, as pixels, keeping the canvas's shape. */
function rasterOf(img: HTMLImageElement, longSide: number, aspect: number): Raster {
  const width = Math.max(1, Math.round(aspect >= 1 ? longSide : longSide * aspect));
  const height = Math.max(1, Math.round(aspect >= 1 ? longSide / aspect : longSide));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}

/** Where each layer best sits over the original picture. See lib/layerAlign. */
export async function alignLayers(pictureUrl: string, canvas: CanvasSize, layers: AlignInput[]): Promise<Record<number, Placement>> {
  const img = await loadImage(pictureUrl);
  const aspect = canvas.width / canvas.height;
  return alignOnRasters(rasterOf(img, 96, aspect), rasterOf(img, 256, aspect), canvas, layers);
}

const MAX_EXPORT = 4096;

/** The visible layers, in order, flattened into one picture at the canvas's size (PNG unless asked otherwise). */
export async function renderComposite(
  layers: StudioLayer[],
  canvasSize: CanvasSize,
  options: { maxDim?: number; type?: "image/png" | "image/jpeg" } = {},
): Promise<Blob> {
  const scale = Math.min(1, (options.maxDim ?? MAX_EXPORT) / Math.max(canvasSize.width, canvasSize.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(canvasSize.width * scale);
  canvas.height = Math.round(canvasSize.height * scale);
  const ctx = canvas.getContext("2d")!;
  for (const layer of layers) {
    if (!layer.visible) continue;
    const img = await loadImage(layer.url);
    const box = boxOf(layer, canvasSize);
    ctx.drawImage(img, box.x * canvas.width, box.y * canvas.height, box.w * canvas.width, box.h * canvas.height);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not export the picture"))), options.type ?? "image/png", 0.92);
  });
}
