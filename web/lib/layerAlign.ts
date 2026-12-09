// Puts each layer back over the picture it was cut from.
//
// When the model splits an image it redraws every object on its own transparent
// sheet, and it does not always keep the object's size or spot: a mug that was a
// third of the picture can come back filling half of it. Stacked as they are,
// the layers then no longer add up to the original. So for each layer this finds
// the size and position at which it best matches the original, and starts the
// layer there. Layers that already line up are left exactly where they are, and
// anything that cannot be matched with confidence keeps its default placement.
//
// A placement is judged two ways. The colours of the layer's solid pixels should
// match the picture where they land. And the layer's outline should sit on an
// edge in the picture: without that, a flat-coloured object also "matches" when
// drawn smaller, inside its own patch of colour. Layers are matched from the top
// of the stack down, ignoring picture pixels already covered by a layer above, so
// an object that is partly hidden in the original still matches.
//
// Pure maths on pixel arrays, no DOM, so it can be tested. The work is done in
// short slices so the page stays responsive, and it can be cancelled.

import type { Crop, Placement } from "@/lib/layers";

export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface AlignInput {
  id: number;
  /** The layer's own pixel size, which fixes its aspect ratio. */
  width: number;
  height: number;
  /** The layer's (thumbnail) pixels. */
  pixels: Raster;
  /** Where its visible content lies, so the scan skips empty margins. */
  crop: Crop;
  /** The placement it would otherwise get. */
  start: Placement;
  /**
   * How far the size may move from the start's, as multiples of it. A full-size
   * sheet is redrawn at all sorts of sizes; a tight cut-out is more likely to
   * keep the size it has.
   */
  scaleRange?: [number, number];
}

interface Size {
  width: number;
  height: number;
}

export interface AlignOptions {
  /** Polled between slices; return true to abandon the work. */
  shouldStop?: () => boolean;
}

const MAX_SAMPLES = 600;
const MAX_EDGE_SAMPLES = 240;
const MIN_SAMPLES = 40;
const MIN_EDGE_SAMPLES = 24;
const OPAQUE = 200; // only solid pixels are compared; glass and steam would mislead
const CAP = 50 * 50; // a pixel off by this much counts as a full miss
const GOOD_ENOUGH = CAP * 0.5; // a mean colour error above this is not a match
const MAX_OUTSIDE = 0.1; // share of the layer allowed to fall off the picture
const MIN_USABLE = 0.35; // share of its pixels that must be left once covered ones are ignored
const KEEP_RATIO = 1.25; // a start this close to the best match is left alone
const KEEP_SLACK = 60;
const EDGE_WEIGHT = 400; // how much a missing edge counts, against the colour error
const GRADIENT_REF = 24; // colour change per picture pixel that counts as a full edge
// A small preference for the bigger of two placements that match equally well.
const MAX_WIDTH = 1.6;
const SIZE_BIAS = 80;
// How big a whole sheet may be placed, as a multiple of the picture. A sheet of a
// different shape (square layers for a wide picture) has to overhang it to fill it.
const MAX_SHEET_WIDTH = 3;
const MAX_SHEET_HEIGHT = 3.5;
const SLICE_MS = 10;

interface Samples {
  /** Position within the layer sheet, as fractions of it. */
  u: Float32Array;
  v: Float32Array;
  rgb: Uint8Array;
  count: number;
  /** Where the outline of the solid area is (not counting the sheet's own edge). */
  eu: Float32Array;
  ev: Float32Array;
  edgeCount: number;
  /** Where the middle of the solid pixels is, as fractions of the layer sheet. */
  cu: number;
  cv: number;
}

function sample(layer: AlignInput): Samples | null {
  const { data, width, height } = layer.pixels;
  const x0 = Math.max(0, Math.floor(layer.crop.x0 * width) - 1);
  const x1 = Math.min(width, Math.ceil(layer.crop.x1 * width) + 1);
  const y0 = Math.max(0, Math.floor(layer.crop.y0 * height) - 1);
  const y1 = Math.min(height, Math.ceil(layer.crop.y1 * height) + 1);
  const solid = (x: number, y: number) => data[(y * width + x) * 4 + 3] >= OPAQUE;

  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / MAX_SAMPLES)));
  const u: number[] = [];
  const v: number[] = [];
  const rgb: number[] = [];
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      if (!solid(x, y)) continue;
      const i = (y * width + x) * 4;
      u.push((x + 0.5) / width);
      v.push((y + 0.5) / height);
      rgb.push(data[i], data[i + 1], data[i + 2]);
    }
  }
  if (u.length < MIN_SAMPLES) return null;

  // The outline: solid pixels with a see-through neighbour. Where the object runs
  // off the sheet there is no outline to compare, so the sheet's edge is skipped.
  const outline: number[] = [];
  for (let y = Math.max(1, y0); y < Math.min(height - 1, y1); y++) {
    for (let x = Math.max(1, x0); x < Math.min(width - 1, x1); x++) {
      if (solid(x, y) && !(solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1))) outline.push(x, y);
    }
  }
  const eStep = Math.max(1, Math.ceil(outline.length / 2 / MAX_EDGE_SAMPLES));
  const eu: number[] = [];
  const ev: number[] = [];
  for (let k = 0; k < outline.length; k += 2 * eStep) {
    eu.push((outline[k] + 0.5) / width);
    ev.push((outline[k + 1] + 0.5) / height);
  }

  const mean = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length;
  return {
    u: Float32Array.from(u), v: Float32Array.from(v), rgb: Uint8Array.from(rgb), count: u.length,
    eu: Float32Array.from(eu), ev: Float32Array.from(ev), edgeCount: eu.length,
    cu: mean(u), cv: mean(v),
  };
}

/** How sharply the picture changes at each pixel (0 flat, 1 a clear edge), a little widened so near misses still count. */
function edgeMap(src: Raster): Float32Array {
  const { data, width, height } = src;
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) luma[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  const raw = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const dx = luma[y * width + x + 1] - luma[y * width + x - 1];
      const dy = luma[(y + 1) * width + x] - luma[(y - 1) * width + x];
      raw[y * width + x] = Math.min(1, (Math.abs(dx) + Math.abs(dy)) / (2 * GRADIENT_REF));
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const xx = x + ox, yy = y + oy;
          if (xx >= 0 && yy >= 0 && xx < width && yy < height) best = Math.max(best, raw[yy * width + xx]);
        }
      }
      out[y * width + x] = best;
    }
  }
  return out;
}

/** A picture at one resolution, with what is needed to judge a placement on it. */
interface Level {
  src: Raster;
  edges: Float32Array;
  /** Picture pixels already covered by a layer higher in the stack. */
  covered: Uint8Array;
}

const levelOf = (src: Raster): Level => ({ src, edges: edgeMap(src), covered: new Uint8Array(src.width * src.height) });

interface Scored {
  /** Colour error plus the missing-edge cost: what decides which placement is best. */
  cost: number;
  /** The colour error alone: what decides whether it is a match at all. */
  colour: number;
  /** Too little of the layer is visible in the picture to judge it either way. */
  unknown?: boolean;
}

const NO_MATCH: Scored = { cost: Infinity, colour: Infinity };
const UNKNOWN: Scored = { cost: Infinity, colour: Infinity, unknown: true };

function score(s: Samples, level: Level, hRatio: number, place: Placement): Scored {
  const { src, edges, covered } = level;
  const hFrac = place.w * hRatio;
  let total = 0;
  let inside = 0;
  let usable = 0;
  for (let i = 0; i < s.count; i++) {
    const px = place.x + s.u[i] * place.w;
    const py = place.y + s.v[i] * hFrac;
    if (px < 0 || px >= 1 || py < 0 || py >= 1) continue;
    inside++;
    const cell = Math.floor(py * src.height) * src.width + Math.floor(px * src.width);
    if (covered[cell]) continue;
    usable++;
    const j = cell * 4;
    const dr = s.rgb[i * 3] - src.data[j];
    const dg = s.rgb[i * 3 + 1] - src.data[j + 1];
    const db = s.rgb[i * 3 + 2] - src.data[j + 2];
    const e = (dr * dr + dg * dg + db * db) / 3;
    total += e < CAP ? e : CAP;
  }
  if (inside < s.count * (1 - MAX_OUTSIDE)) return NO_MATCH;
  if (usable < Math.max(MIN_SAMPLES, s.count * MIN_USABLE)) return UNKNOWN;
  const colour = total / usable;

  let missing = 0;
  if (s.edgeCount >= MIN_EDGE_SAMPLES) {
    let n = 0;
    let lack = 0;
    for (let i = 0; i < s.edgeCount; i++) {
      const px = place.x + s.eu[i] * place.w;
      const py = place.y + s.ev[i] * hFrac;
      if (px < 0 || px >= 1 || py < 0 || py >= 1) continue;
      const cell = Math.floor(py * src.height) * src.width + Math.floor(px * src.width);
      if (covered[cell]) continue;
      n++;
      lack += 1 - edges[cell];
    }
    if (n >= MIN_EDGE_SAMPLES / 2) missing = lack / n;
  }
  return { cost: colour + EDGE_WEIGHT * missing, colour };
}

interface Candidate {
  w: number;
  /** Where the middle of the layer's solid pixels lands on the picture, as fractions of it. */
  px: number;
  py: number;
  score: Scored;
  /** What decides between candidates: the cost plus a small preference for the bigger. */
  rank: number;
}

/** The placement that puts the middle of the layer's solid pixels at (px, py) at width w. */
function placeFor(s: Samples, hRatio: number, c: { w: number; px: number; py: number }): Placement {
  return { x: c.px - s.cu * c.w, y: c.py - s.cv * c.w * hRatio, w: c.w };
}

const range = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let v = from; v <= to + 1e-9; v += step) out.push(v);
  return out;
};
const around = (centre: number, spread: number, step: number) => range(centre - spread, centre + spread, step);

class Stopped extends Error {}

/** Hands control back to the page now and then, and notices when the work has been abandoned. */
function slicer(options: AlignOptions) {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < SLICE_MS) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (options.shouldStop?.()) throw new Stopped();
    last = performance.now();
  };
}

/** Widths are tried largest first so that, on an exact tie, the larger reading wins too. */
async function search(
  s: Samples, level: Level, hRatio: number, widths: number[], xs: number[], ys: number[], pause: () => Promise<void>,
): Promise<Candidate> {
  let best: Candidate = { w: widths[0], px: xs[0], py: ys[0], score: NO_MATCH, rank: Infinity };
  for (const w of [...widths].sort((a, b) => b - a)) {
    await pause();
    const bias = SIZE_BIAS * Math.log(MAX_WIDTH / w);
    for (const py of ys) {
      for (const px of xs) {
        const got = score(s, level, hRatio, placeFor(s, hRatio, { w, px, py }));
        if (got.cost + bias < best.rank) best = { w, px, py, score: got, rank: got.cost + bias };
      }
    }
  }
  return best;
}

/** Marks the picture pixels a placed layer covers, so layers beneath it do not try to match them. */
function cover(layer: AlignInput, hRatio: number, place: Placement, level: Level) {
  const { data, width, height } = layer.pixels;
  const { src, covered } = level;
  const hFrac = place.w * hRatio;
  for (let y = 0; y < height; y++) {
    const py = place.y + ((y + 0.5) / height) * hFrac;
    if (py < 0 || py >= 1) continue;
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < OPAQUE) continue;
      const px = place.x + ((x + 0.5) / width) * place.w;
      if (px < 0 || px >= 1) continue;
      const cx = Math.floor(px * src.width);
      const cy = Math.floor(py * src.height);
      // A 2x2 block, so a layer drawn larger than the picture's pixels still leaves no gaps.
      for (let oy = 0; oy < 2; oy++) for (let ox = 0; ox < 2; ox++) {
        if (cx + ox < src.width && cy + oy < src.height) covered[(cy + oy) * src.width + cx + ox] = 1;
      }
    }
  }
}

/**
 * Better placements for the layers that can be matched to the picture. Layers
 * that already line up, or that cannot be matched confidently, are absent from
 * the result and keep their starting placement. Rejects only if abandoned.
 *
 * `coarse` is a small copy of the picture for the wide search and `fine` a
 * larger one for refining; both must have the picture's aspect ratio.
 */
export async function alignOnRasters(
  coarse: Raster, fine: Raster, canvas: Size, layers: AlignInput[], options: AlignOptions = {},
): Promise<Record<number, Placement>> {
  const result: Record<number, Placement> = {};
  const wide = levelOf(coarse);
  const close = levelOf(fine);
  const pause = slicer(options);

  // From the top of the stack down: what a layer covers is not available to those beneath.
  for (const layer of [...layers].sort((a, b) => b.id - a.id)) {
    await pause();
    // Height of the layer as a fraction of the picture's height, per unit of its width fraction.
    const hRatio = (canvas.width * layer.height) / (layer.width * canvas.height);
    let final = layer.start;
    const s = sample(layer);
    if (s) {
      const startScore = score(s, close, hRatio, layer.start);
      const [lo, hi] = layer.scaleRange ?? [0.35, 3];

      // Wide search: sizes within the allowed range of the start's, centred anywhere on the picture.
      const widths: number[] = [];
      for (let k = lo; k <= hi; k *= 1.1) widths.push(layer.start.w * k);
      const grid = range(0, 1, 1 / 32);
      const allowed = widths.filter((w) => w <= MAX_SHEET_WIDTH && w * hRatio <= MAX_SHEET_HEIGHT);
      let best: Candidate = { w: layer.start.w, px: 0, py: 0, score: NO_MATCH, rank: Infinity };
      if (allowed.length > 0) best = await search(s, wide, hRatio, allowed, grid, grid, pause);

      // Refine twice on the larger picture, tightening each time.
      if (isFinite(best.rank)) {
        for (const [spread, offset, offsetStep] of [[0.07, 0.03, 0.01], [0.015, 0.008, 0.002]] as const) {
          best = await search(s, close, hRatio, around(best.w, best.w * spread, (best.w * spread) / 3), around(best.px, offset, offsetStep), around(best.py, offset, offsetStep), pause);
          if (!isFinite(best.rank)) break;
        }
      }
      const matched = isFinite(best.rank) && best.score.colour <= GOOD_ENOUGH;
      // Already lining up: leave it exactly where it is rather than nudging it by a pixel.
      // A layer that is mostly hidden in the picture cannot be judged, so it stays where it is.
      const lining = startScore.unknown || startScore.cost <= best.score.cost * KEEP_RATIO + KEEP_SLACK;
      if (matched && !lining) {
        final = placeFor(s, hRatio, best);
        result[layer.id] = final;
      }
    }
    cover(layer, hRatio, final, wide);
    cover(layer, hRatio, final, close);
  }
  return result;
}
