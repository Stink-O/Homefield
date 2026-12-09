// A layer split is stored as ONE image row: a copy of the source picture, whose
// `layers` column lists the layer files. The gallery shows that single row, and
// opening it shows the layers. No server or Next.js imports, so the client can
// use the pure helpers and the tests can reach them.

import type { ImageLayer } from "@/lib/types";

/** One layer as stored in the database. */
export interface StoredLayer {
  filePath: string;
  thumbnailPath: string;
  width: number;
  height: number;
  label: string;
}

export function parseStoredLayers(json: string | null | undefined): StoredLayer[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (l): l is StoredLayer =>
        !!l && typeof l.filePath === "string" && typeof l.thumbnailPath === "string" &&
        typeof l.width === "number" && typeof l.height === "number" && typeof l.label === "string",
    );
  } catch {
    return [];
  }
}

/** What the browser is given: URLs instead of storage paths. Undefined for an ordinary image. */
export function layersToClient(json: string | null | undefined): ImageLayer[] | undefined {
  const stored = parseStoredLayers(json);
  if (stored.length === 0) return undefined;
  return stored.map((l) => ({
    url: `/api/files/${l.filePath}`,
    thumbnailUrl: `/api/files/${l.thumbnailPath}`,
    width: l.width,
    height: l.height,
    label: l.label,
  }));
}

/**
 * Layer names, background first. The names the user typed are used only when
 * there is exactly one per foreground layer; if the model returned a different
 * number they could not be matched up reliably, so the layers are numbered.
 */
export function layerLabels(subjects: string, count: number): string[] {
  const names = subjects
    .split(/,|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
  const matched = names.length === count - 1;
  return Array.from({ length: count }, (_, i) => (i === 0 ? "Background" : matched ? names[i - 1] : `Layer ${i + 1}`));
}

/** Where a layer sits on the canvas, as fractions of it: left, top and width. */
export interface Placement {
  x: number;
  y: number;
  w: number;
}

interface Size {
  width: number;
  height: number;
}

/**
 * Starting position of a layer. A layer the size of the background layer is
 * taken to be full-frame and lies exactly over the canvas. Anything smaller is
 * a cut-out: it keeps its size relative to the background and starts centred,
 * since nothing says where on the canvas it came from. The user can drag it.
 */
export function initialPlacement(layer: Size, canvas: Size, background: Size): Placement {
  const within = (a: number, b: number) => Math.abs(a / b - 1) < 0.02;
  if (within(layer.width, background.width) && within(layer.height, background.height)) return { x: 0, y: 0, w: 1 };
  const scale = canvas.width / background.width;
  const w = (layer.width * scale) / canvas.width;
  const h = (layer.height * scale) / canvas.height;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w };
}

/** A region of a layer image, as fractions of it. */
export interface Crop {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const FULL_CROP: Crop = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** A layer as drawn in the spread-out view: where, how big, how far back. */
export interface Card {
  /** Left, top, width and height as fractions of the canvas (may fall outside it). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Depth in steps: negative is behind the canvas plane, positive in front. */
  z: number;
  /** The part of the layer image the card shows: its visible content, trimmed. */
  crop: Crop;
}

interface SpreadLayer {
  id: number;
  width: number;
  height: number;
  place: Placement;
  visible: boolean;
}

const PLANE_AREA = 0.4; // a layer whose content covers this much of the canvas is a backdrop
const ROW_HEIGHT = 0.4; // tallest a cut-out card gets in the row
const ROW_GAP = 0.05;
const ROW_START = -0.66; // the row begins left of the canvas
const ROW_SPAN = 0.95;

/**
 * Lays the layers out for the spread-out view, in the spirit of Google's
 * demo. Backdrops stay where they are and fan out in depth. Cut-outs are
 * trimmed to their visible content and set in a row in front and to the left,
 * so each can be seen on its own.
 */
export function spreadCards(layers: SpreadLayer[], trims: Record<number, Crop>, canvas: Size): Record<number, Card> {
  const cards: Record<number, Card> = {};
  const planes: number[] = [];
  const cutouts: { id: number; cx: number; w: number; h: number }[] = [];

  for (const layer of layers) {
    if (!layer.visible) continue;
    const crop = trims[layer.id] ?? FULL_CROP;
    const boxW = layer.place.w;
    const boxH = (layer.place.w * canvas.width * layer.height) / layer.width / canvas.height;
    const w = (crop.x1 - crop.x0) * boxW;
    const h = (crop.y1 - crop.y0) * boxH;
    const x = layer.place.x + crop.x0 * boxW;
    const y = layer.place.y + crop.y0 * boxH;
    if (layer.id === 0 || w * h >= PLANE_AREA) {
      cards[layer.id] = { x, y, w, h, z: 0, crop };
      planes.push(layer.id);
    } else {
      cutouts.push({ id: layer.id, cx: x + w / 2, w, h });
      cards[layer.id] = { x, y, w, h, z: 0, crop };
    }
  }

  // Planes: the first (bottom) layer is furthest back, the top plane is level with the canvas.
  planes.forEach((id, i) => { cards[id].z = i - (planes.length - 1); });

  // Cut-outs: left to right in the order they sit in the picture.
  cutouts.sort((a, b) => a.cx - b.cx);
  const scaled = cutouts.map((c) => {
    const f = Math.min(1, ROW_HEIGHT / c.h);
    return { id: c.id, w: c.w * f, h: c.h * f };
  });
  const natural = scaled.reduce((sum, c) => sum + c.w, 0) + ROW_GAP * Math.max(0, scaled.length - 1);
  const fit = Math.min(1, ROW_SPAN / (natural || 1));
  let cursor = ROW_START;
  for (const c of scaled) {
    const w = c.w * fit;
    const h = c.h * fit;
    cards[c.id] = { ...cards[c.id], x: cursor, y: 0.5 - h / 2, w, h, z: 2 };
    cursor += w + ROW_GAP * fit;
  }
  return cards;
}
