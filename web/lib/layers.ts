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

/** True when a layer is a full-size sheet like the background (as opposed to a tight cut-out). */
export function isFullSheet(layer: Size, background: Size): boolean {
  const within = (a: number, b: number) => Math.abs(a / b - 1) < 0.02;
  return within(layer.width, background.width) && within(layer.height, background.height);
}

/** Width, as a fraction of the canvas, at which a sheet of this shape just fits inside it (1 when it has the canvas's shape). */
export function containWidth(sheet: Size, canvas: Size): number {
  return Math.min(1, (canvas.height * sheet.width) / (canvas.width * sheet.height));
}

/**
 * Starting position of a layer. A layer the size of the background layer is
 * taken to be full-frame and lies exactly over the canvas (or, if the sheets
 * have a different shape from the picture, fitted inside it so nothing is cut
 * off). Anything smaller is a cut-out: it keeps its size relative to the
 * background and starts centred, since nothing says where on the canvas it came
 * from. The user can drag it.
 */
export function initialPlacement(layer: Size, canvas: Size, background: Size): Placement {
  const full = isFullSheet(layer, background);
  // A sheet a little off the picture's shape (an imported picture rounded to a
  // standard ratio) fills the canvas, losing a sliver at its edges, rather than
  // leaving a see-through strip; a very different shape is fitted inside whole.
  const shape = (background.width * canvas.height) / (background.height * canvas.width);
  const fillsCanvas = Math.abs(shape - 1) <= NEAR_SHAPE;
  const fitted = fillsCanvas ? Math.max(1, shape) : containWidth(background, canvas);
  const w = full ? fitted : fitted * (layer.width / background.width);
  const h = w * ((canvas.width * layer.height) / (layer.width * canvas.height));
  return { x: (1 - w) / 2, y: (1 - h) / 2, w };
}

const NEAR_SHAPE = 0.12;

/**
 * Keeps a layer from being dragged out of reach: its visible content may leave
 * the canvas, but its middle may not, so there is always something to grab.
 */
export function keepOnCanvas(layer: Pick<SpreadLayer, "width" | "height">, place: Placement, crop: Crop, canvas: Size): Placement {
  const card = naturalCard({ ...layer, place }, crop, canvas);
  const cx = card.x + card.w / 2;
  const cy = card.y + card.h / 2;
  const dx = Math.min(1, Math.max(0, cx)) - cx;
  const dy = Math.min(1, Math.max(0, cy)) - cy;
  return dx === 0 && dy === 0 ? place : { ...place, x: place.x + dx, y: place.y + dy };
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

/**
 * Where a layer's visible content sits on the canvas, as a card: the sheet's
 * box trimmed to the crop. In the flat view this is what is drawn, outlined
 * and picked, so a layer that is a full-size sheet with one small object on it
 * is outlined around the object, not around the whole picture.
 */
export function naturalCard(layer: Pick<SpreadLayer, "width" | "height" | "place">, crop: Crop, canvas: Size): Card {
  const boxW = layer.place.w;
  const boxH = (layer.place.w * canvas.width * layer.height) / layer.width / canvas.height;
  return {
    x: layer.place.x + crop.x0 * boxW,
    y: layer.place.y + crop.y0 * boxH,
    w: (crop.x1 - crop.x0) * boxW,
    h: (crop.y1 - crop.y0) * boxH,
    z: 0,
    crop,
  };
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
    const card = naturalCard(layer, crop, canvas);
    const { x, w, h } = card;
    cards[layer.id] = card;
    if (layer.id === 0 || w * h >= PLANE_AREA) planes.push(layer.id);
    else cutouts.push({ id: layer.id, cx: x + w / 2, w, h });
  }

  // Planes: the first (bottom) layer is furthest back, the top plane is level with the canvas.
  planes.forEach((id, i) => { cards[id].z = i - (planes.length - 1); });

  // Cut-outs: left to right in the order they sit in the picture, in as few rows as
  // let each stay a readable size.
  for (const [id, spot] of Object.entries(packCutouts(cutouts))) cards[Number(id)] = { ...cards[Number(id)], ...spot, z: 2 };
  return cards;
}

const ROWS_HEIGHT = 0.9; // the rows together fill this much of the canvas's height
const ROW_STACK_GAP = 0.04;
const MAX_ROWS = 12;
const MAX_ENLARGE = 3;

/**
 * Places cut-outs in rows left of the canvas. One row if they all fit at a
 * good size; otherwise as many rows as it takes, each row shorter than the last
 * attempt, so that many layers do not shrink into a strip of specks.
 */
function packCutouts(cutouts: { id: number; cx: number; w: number; h: number }[]): Record<number, { x: number; y: number; w: number; h: number }> {
  const sorted = [...cutouts].sort((a, b) => a.cx - b.cx);
  const out: Record<number, { x: number; y: number; w: number; h: number }> = {};
  if (sorted.length === 0) return out;

  for (let rows = 1; rows <= MAX_ROWS; rows++) {
    const band = Math.min(ROW_HEIGHT, (ROWS_HEIGHT - (rows - 1) * ROW_STACK_GAP) / rows);
    const lines: { id: number; w: number; h: number }[][] = [[]];
    let used = 0;
    for (const c of sorted) {
      // A small object is shown larger than it is, up to a point, so that it can be seen at all.
      const f = Math.min(MAX_ENLARGE, band / c.h);
      const card = { id: c.id, w: c.w * f, h: c.h * f };
      const line = lines[lines.length - 1];
      if (line.length > 0 && used + ROW_GAP + card.w > ROW_SPAN) {
        lines.push([card]);
        used = card.w;
      } else {
        used += (line.length > 0 ? ROW_GAP : 0) + card.w;
        line.push(card);
      }
    }
    if (lines.length > rows && rows < MAX_ROWS) continue; // too many lines for this band height: try thinner rows

    const total = lines.length * band + (lines.length - 1) * ROW_STACK_GAP;
    const top = 0.5 - total / 2;
    lines.forEach((line, row) => {
      let cursor = ROW_START;
      for (const c of line) {
        out[c.id] = { x: cursor, y: top + row * (band + ROW_STACK_GAP) + (band - c.h) / 2, w: c.w, h: c.h };
        cursor += c.w + ROW_GAP;
      }
    });
    return out;
  }
  return out;
}

const VISIBLE = 24; // alpha above this counts as part of the object
const TAIL = 0.004; // the share of an object's weight that may be trimmed from each edge as stray specks

/**
 * The smallest box holding the layer's visible pixels, or null when there are
 * none. A stray speck or a faint halo far from the object must not stretch it to
 * the whole sheet, so each edge is drawn where the last sliver of the object's
 * weight (its summed opacity) begins, not at the outermost faint pixel.
 */
export function visibleBox(data: Uint8ClampedArray, width: number, height: number): Crop | null {
  const cols = new Float64Array(width);
  const rows = new Float64Array(height);
  let total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > VISIBLE) {
        cols[x] += a;
        rows[y] += a;
        total += a;
      }
    }
  }
  if (total === 0) return null;
  const span = (weights: Float64Array): [number, number] => {
    const cut = total * TAIL;
    let from = 0;
    for (let sum = 0; from < weights.length - 1; from++) { sum += weights[from]; if (sum >= cut) break; }
    let to = weights.length - 1;
    for (let sum = 0; to > from; to--) { sum += weights[to]; if (sum >= cut) break; }
    return [from, to];
  };
  const [x0, x1] = span(cols);
  const [y0, y1] = span(rows);
  return { x0: x0 / width, y0: y0 / height, x1: (x1 + 1) / width, y1: (y1 + 1) / height };
}

