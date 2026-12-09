// Puts each layer back over the picture it was cut from.
//
// When the model splits an image it redraws every object on its own transparent
// sheet, and it does not always keep the object's size or spot: a mug that was a
// third of the picture can come back filling half of it. Stacked as they are,
// the layers then no longer add up to the original. So for each layer this finds
// the size and position at which its visible pixels best match the original,
// and starts the layer there. Layers that already line up are left exactly where
// they are, and anything that cannot be matched with confidence keeps its
// default placement.
//
// Pure maths on pixel arrays: no DOM, so it can be tested.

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
  /** The layer's pixels (a thumbnail is plenty). */
  pixels: Raster;
  /** Where its visible content lies, so the scan skips empty margins. */
  crop: Crop;
  /** The placement it would otherwise get. */
  start: Placement;
}

interface Size {
  width: number;
  height: number;
}

const MAX_SAMPLES = 600;
const MIN_SAMPLES = 40;
const OPAQUE = 200; // only solid pixels are compared; glass and steam would mislead
const CAP = 50 * 50; // a pixel off by this much counts as a full miss
const GOOD_ENOUGH = CAP * 0.5; // a mean error above this is not a match
const MAX_OUTSIDE = 0.1; // share of the layer allowed to fall off the picture
const KEEP_RATIO = 1.25; // a start this close to the best match is left alone
const KEEP_SLACK = 60;
// Flat or noisy objects also "fit" when drawn smaller, inside their own patch of
// colour. Among placements that match about equally well, prefer the bigger one:
// one that is too big spills over the object's edge and is penalised far harder.
const MAX_WIDTH = 1.6;
const SIZE_BIAS = 150;
// How big a whole sheet may be placed, as a multiple of the picture. A sheet of a
// different shape (square layers for a wide picture) has to overhang it to fill it.
const MAX_SHEET_WIDTH = 2;
const MAX_SHEET_HEIGHT = 2.5;

interface Samples {
  /** Position within the layer sheet, as fractions of it. */
  u: Float32Array;
  v: Float32Array;
  rgb: Uint8Array;
  count: number;
  /** Where the middle of the solid pixels is, as fractions of the layer sheet. */
  cu: number;
  cv: number;
}

function sample(layer: AlignInput): Samples | null {
  const { data, width, height } = layer.pixels;
  const x0 = Math.floor(layer.crop.x0 * width);
  const x1 = Math.ceil(layer.crop.x1 * width);
  const y0 = Math.floor(layer.crop.y0 * height);
  const y1 = Math.ceil(layer.crop.y1 * height);
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / MAX_SAMPLES)));
  const u: number[] = [];
  const v: number[] = [];
  const rgb: number[] = [];
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < OPAQUE) continue;
      u.push((x + 0.5) / width);
      v.push((y + 0.5) / height);
      rgb.push(data[i], data[i + 1], data[i + 2]);
    }
  }
  if (u.length < MIN_SAMPLES) return null;
  const mean = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length;
  return { u: Float32Array.from(u), v: Float32Array.from(v), rgb: Uint8Array.from(rgb), count: u.length, cu: mean(u), cv: mean(v) };
}

/** Mean (capped) colour error of the layer's pixels against the picture at one placement. */
function errorAt(s: Samples, src: Raster, hRatio: number, place: Placement): number {
  const hFrac = place.w * hRatio;
  let total = 0;
  let inside = 0;
  for (let i = 0; i < s.count; i++) {
    const px = place.x + s.u[i] * place.w;
    const py = place.y + s.v[i] * hFrac;
    if (px < 0 || px >= 1 || py < 0 || py >= 1) continue;
    const j = (Math.floor(py * src.height) * src.width + Math.floor(px * src.width)) * 4;
    const dr = s.rgb[i * 3] - src.data[j];
    const dg = s.rgb[i * 3 + 1] - src.data[j + 1];
    const db = s.rgb[i * 3 + 2] - src.data[j + 2];
    const e = (dr * dr + dg * dg + db * db) / 3;
    total += e < CAP ? e : CAP;
    inside++;
  }
  if (inside < s.count * (1 - MAX_OUTSIDE)) return Infinity;
  return total / inside;
}

interface Candidate {
  w: number;
  /** Where the middle of the layer's solid pixels lands on the picture, as fractions of it. */
  px: number;
  py: number;
  /** The colour error alone, which decides whether this is a match at all. */
  err: number;
  /** The error plus the size preference, which decides which placement is best. */
  score: number;
}

/** The placement that puts the middle of the layer's solid pixels at (px, py) at width w. */
function placeFor(s: Samples, hRatio: number, c: { w: number; px: number; py: number }): Placement {
  return { x: c.px - s.cu * c.w, y: c.py - s.cv * c.w * hRatio, w: c.w };
}

/** Widths are tried largest first so that, on an exact tie, the larger reading wins too. */
function search(s: Samples, src: Raster, hRatio: number, widths: number[], xs: number[], ys: number[]): Candidate {
  let best: Candidate = { w: widths[0], px: xs[0], py: ys[0], err: Infinity, score: Infinity };
  for (const w of [...widths].sort((a, b) => b - a)) {
    const bias = SIZE_BIAS * Math.log(MAX_WIDTH / w);
    for (const py of ys) {
      for (const px of xs) {
        const err = errorAt(s, src, hRatio, placeFor(s, hRatio, { w, px, py }));
        if (err + bias < best.score) best = { w, px, py, err, score: err + bias };
      }
    }
  }
  return best;
}

const range = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let v = from; v <= to + 1e-9; v += step) out.push(v);
  return out;
};

const around = (centre: number, spread: number, step: number) => range(centre - spread, centre + spread, step);

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Better placements for the layers that can be matched to the picture. Layers
 * that already line up, or that cannot be matched confidently, are absent from
 * the result and keep their starting placement.
 *
 * `coarse` is a small copy of the picture for the wide search and `fine` a
 * larger one for refining; both must have the picture's aspect ratio.
 */
export async function alignOnRasters(coarse: Raster, fine: Raster, canvas: Size, layers: AlignInput[]): Promise<Record<number, Placement>> {
  const result: Record<number, Placement> = {};

  for (const layer of layers) {
    await nextTick(); // keep the page responsive between layers
    const s = sample(layer);
    if (!s) continue;
    // Height of the layer as a fraction of the picture's height, per unit of its width fraction.
    const hRatio = (canvas.width * layer.height) / (layer.width * canvas.height);
    const start = layer.start;
    const startErr = errorAt(s, fine, hRatio, start);

    // Wide search: from a third to three times the starting size, centred anywhere on the picture.
    const widths: number[] = [];
    for (let k = 0.35; k <= 3; k *= 1.1) widths.push(start.w * k);
    const grid = range(0, 1, 1 / 32);
    let best = search(s, coarse, hRatio, widths.filter((w) => w <= MAX_SHEET_WIDTH && w * hRatio <= MAX_SHEET_HEIGHT), grid, grid);
    if (!isFinite(best.err)) continue;

    // Refine twice on the larger picture, tightening each time.
    for (const [spread, offset, offsetStep] of [[0.07, 0.03, 0.01], [0.015, 0.008, 0.002]] as const) {
      best = search(s, fine, hRatio, around(best.w, best.w * spread, (best.w * spread) / 3), around(best.px, offset, offsetStep), around(best.py, offset, offsetStep));
      if (!isFinite(best.err)) break;
    }
    if (!isFinite(best.err) || best.err > GOOD_ENOUGH) continue;
    // Already lining up: leave it exactly where it is rather than nudging it by a pixel.
    if (startErr <= best.err * KEEP_RATIO + KEEP_SLACK) continue;

    result[layer.id] = placeFor(s, hRatio, best);
  }
  return result;
}
