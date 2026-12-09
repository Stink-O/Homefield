import { test } from "node:test";
import assert from "node:assert/strict";
import { alignOnRasters, type AlignInput, type Raster } from "./layerAlign";

const SIZE = 100;
const canvas = { width: SIZE, height: SIZE };

// A picture with texture everywhere, so a patch of it has one right place.
function colour(x: number, y: number): [number, number, number] {
  return [
    128 + 120 * Math.sin(x * 0.21 + y * 0.13),
    128 + 120 * Math.sin(x * 0.17 - y * 0.23 + 1),
    128 + 120 * Math.sin((x + y) * 0.11 + 2),
  ];
}

function picture(): Raster {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [r, g, b] = colour(x + 0.5, y + 0.5);
      data.set([r, g, b, 255], (y * SIZE + x) * 4);
    }
  }
  return { data, width: SIZE, height: SIZE };
}

/**
 * A layer sheet holding the disc of the picture at (cx, cy) with radius r,
 * redrawn `zoom` times bigger and centred on the sheet, as the model might.
 */
function layer(id: number, cx: number, cy: number, r: number, zoom: number): AlignInput {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  let x0 = SIZE, y0 = SIZE, x1 = 0, y1 = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = (x + 0.5 - SIZE / 2) / zoom;
      const dy = (y + 0.5 - SIZE / 2) / zoom;
      if (dx * dx + dy * dy > r * r) continue;
      const [red, green, blue] = colour(cx + dx, cy + dy);
      data.set([red, green, blue, 255], (y * SIZE + x) * 4);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    }
  }
  return {
    id, width: SIZE, height: SIZE,
    pixels: { data, width: SIZE, height: SIZE },
    crop: { x0: x0 / SIZE, y0: y0 / SIZE, x1: x1 / SIZE, y1: y1 / SIZE },
    start: { x: 0, y: 0, w: 1 },
  };
}

test("a layer redrawn too big is shrunk back over the object it came from", async () => {
  const src = picture();
  const found = await alignOnRasters(src, src, canvas, [layer(1, 60, 40, 18, 1.6)]);
  const place = found[1];
  assert.ok(place, "a better placement is found");
  // Zoomed 1.6x about the sheet's centre, so it should come back at 1/1.6 of the width, with the sheet's centre on (60, 40).
  assert.ok(Math.abs(place.w - 1 / 1.6) < 0.03, `width ${place.w}`);
  assert.ok(Math.abs(place.x + 0.5 * place.w - 0.6) < 0.02, `x ${place.x}`);
  assert.ok(Math.abs(place.y + 0.5 * place.w - 0.4) < 0.02, `y ${place.y}`);
});

test("a flat-coloured object is not shrunk to a smaller patch of the same colour", async () => {
  // A red disc (radius 22) at (65, 35) over the textured picture, redrawn 1.5x too big.
  const disc = { x: 65, y: 35, r: 22 };
  const src = picture();
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if ((x + 0.5 - disc.x) ** 2 + (y + 0.5 - disc.y) ** 2 <= disc.r ** 2) src.data.set([200, 40, 50, 255], (y * SIZE + x) * 4);
    }
  }
  const sheet = new Uint8ClampedArray(SIZE * SIZE * 4);
  let x0 = SIZE, y0 = SIZE, x1 = 0, y1 = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if ((x + 0.5 - SIZE / 2) ** 2 + (y + 0.5 - SIZE / 2) ** 2 > (disc.r * 1.5) ** 2) continue;
      sheet.set([200, 40, 50, 255], (y * SIZE + x) * 4);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    }
  }
  const flat: AlignInput = {
    id: 1, width: SIZE, height: SIZE, pixels: { data: sheet, width: SIZE, height: SIZE },
    crop: { x0: x0 / SIZE, y0: y0 / SIZE, x1: x1 / SIZE, y1: y1 / SIZE }, start: { x: 0, y: 0, w: 1 },
  };
  const place = (await alignOnRasters(src, src, canvas, [flat]))[1];
  assert.ok(place, "a better placement is found");
  assert.ok(Math.abs(place.w - 1 / 1.5) < 0.05, `width ${place.w}`);
  assert.ok(Math.abs(place.x + 0.5 * place.w - 0.65) < 0.03, `x ${place.x}`);
  assert.ok(Math.abs(place.y + 0.5 * place.w - 0.35) < 0.03, `y ${place.y}`);
});

test("a nearly flat, noisy object keeps its size instead of shrinking into the middle of its own patch", async () => {
  // A dim, noisy picture with a slightly lighter disc (radius 24) at (40, 60).
  // The layer redraws the disc 1.5x bigger with its own noise, as a model would.
  let seed = 11;
  const noise = (amount: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return ((seed >> 8) % (2 * amount + 1)) - amount;
  };
  const src: Raster = { data: new Uint8ClampedArray(SIZE * SIZE * 4), width: SIZE, height: SIZE };
  const sheet = new Uint8ClampedArray(SIZE * SIZE * 4);
  let x0 = SIZE, y0 = SIZE, x1 = 0, y1 = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const inDisc = (x + 0.5 - 40) ** 2 + (y + 0.5 - 60) ** 2 <= 24 ** 2;
      const v = (inDisc ? 62 : 44) + noise(8);
      src.data.set([v, v, v + 4, 255], (y * SIZE + x) * 4);
      if ((x + 0.5 - SIZE / 2) ** 2 + (y + 0.5 - SIZE / 2) ** 2 <= (24 * 1.5) ** 2) {
        const w = 62 + noise(8);
        sheet.set([w, w, w + 4, 255], (y * SIZE + x) * 4);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
      }
    }
  }
  const dim: AlignInput = {
    id: 1, width: SIZE, height: SIZE, pixels: { data: sheet, width: SIZE, height: SIZE },
    crop: { x0: x0 / SIZE, y0: y0 / SIZE, x1: x1 / SIZE, y1: y1 / SIZE }, start: { x: 0, y: 0, w: 1 },
  };
  const place = (await alignOnRasters(src, src, canvas, [dim]))[1];
  assert.ok(place, "a better placement is found");
  assert.ok(Math.abs(place.w - 1 / 1.5) < 0.06, `width ${place.w}`);
  assert.ok(Math.abs(place.x + 0.5 * place.w - 0.4) < 0.04, `x ${place.x}`);
  assert.ok(Math.abs(place.y + 0.5 * place.w - 0.6) < 0.04, `y ${place.y}`);
});

test("a layer that already lines up is left exactly where it is", async () => {
  const src = picture();
  // The disc at the sheet's own centre, not zoomed: the sheet IS the picture.
  const found = await alignOnRasters(src, src, canvas, [layer(1, 50, 50, 20, 1)]);
  assert.deepEqual(found, {});
});

test("something that is not in the picture is not forced into it", async () => {
  const src = picture();
  const noise = layer(2, 50, 50, 25, 1);
  let seed = 7;
  for (let i = 0; i < SIZE * SIZE; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    noise.pixels.data[i * 4] = seed & 255;
    noise.pixels.data[i * 4 + 1] = (seed >> 8) & 255;
    noise.pixels.data[i * 4 + 2] = (seed >> 16) & 255;
  }
  assert.deepEqual(await alignOnRasters(src, src, canvas, [noise]), {});
});

test("an almost empty layer is skipped", async () => {
  const src = picture();
  const tiny = layer(3, 50, 50, 1, 1);
  assert.deepEqual(await alignOnRasters(src, src, canvas, [tiny]), {});
});

// ---- A scene like a model's: flat-coloured shapes on a smooth gradient ----------------------------

const S = 160;
const scene = { width: S, height: S };
type Shape = { cx: number; cy: number; inside: (x: number, y: number) => boolean; rgb: [number, number, number] };
const disc = (cx: number, cy: number, r: number, rgb: [number, number, number]): Shape => ({ cx, cy, rgb, inside: (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r });
const square = (cx: number, cy: number, h: number, rgb: [number, number, number]): Shape => ({ cx, cy, rgb, inside: (x, y) => Math.abs(x - cx) <= h && Math.abs(y - cy) <= h });

/** The picture: the gradient with the shapes painted in order (later ones on top). */
function sceneOf(shapes: Shape[]): Raster {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let rgb: [number, number, number] = [60 + x * 0.6, 60 + y * 0.6, 140 - (x + y) * 0.2];
      for (const s of shapes) if (s.inside(x + 0.5, y + 0.5)) rgb = s.rgb;
      data.set([...rgb, 255], (y * S + x) * 4);
    }
  }
  return { data, width: S, height: S };
}

/** A full-size sheet holding one shape, redrawn `zoom` times bigger about its own middle and moved by (dx, dy). */
function sheetOf(id: number, shape: Shape, zoom = 1, dx = 0, dy = 0): AlignInput {
  const data = new Uint8ClampedArray(S * S * 4);
  let x0 = S, y0 = S, x1 = 0, y1 = 0;
  for (let Y = 0; Y < S; Y++) {
    for (let X = 0; X < S; X++) {
      const sx = shape.cx + (X + 0.5 - (shape.cx + dx)) / zoom;
      const sy = shape.cy + (Y + 0.5 - (shape.cy + dy)) / zoom;
      if (!shape.inside(sx, sy)) continue;
      data.set([...shape.rgb, 255], (Y * S + X) * 4);
      x0 = Math.min(x0, X); x1 = Math.max(x1, X + 1); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y + 1);
    }
  }
  return { id, width: S, height: S, pixels: { data, width: S, height: S }, crop: { x0: x0 / S, y0: y0 / S, x1: x1 / S, y1: y1 / S }, start: { x: 0, y: 0, w: 1 } };
}

/** Where on the picture (as a fraction) the middle of the shape ends up under a placement. */
const landed = (p: { x: number; y: number; w: number }, shape: Shape, dx = 0, dy = 0) => ({
  x: p.x + ((shape.cx + dx) / S) * p.w,
  y: p.y + ((shape.cy + dy) / S) * p.w,
});

const red = disc(50, 60, 16, [210, 40, 40]);
const green = square(110, 50, 18, [40, 190, 60]);
const blue = disc(100, 115, 20, [50, 80, 220]);

test("an object in the wrong place but the right size is moved without being resized", async () => {
  const src = sceneOf([red, green, blue]);
  const found = await alignOnRasters(src, src, scene, [sheetOf(1, red, 1, 25, -18)]);
  const p = found[1];
  assert.ok(p, "moved");
  assert.ok(Math.abs(p.w - 1) < 0.05, `width ${p.w}`);
  const at = landed(p, red, 25, -18);
  assert.ok(Math.abs(at.x - 50 / S) < 0.02 && Math.abs(at.y - 60 / S) < 0.02, `landed ${at.x},${at.y}`);
});

test("an object drawn 2.2 times too big comes back to its size", async () => {
  const src = sceneOf([red, green, blue]);
  const found = await alignOnRasters(src, src, scene, [sheetOf(1, blue, 2.2)]);
  const p = found[1];
  assert.ok(p, "shrunk");
  assert.ok(Math.abs(p.w - 1 / 2.2) < 0.04, `width ${p.w}`);
  const at = landed(p, blue);
  assert.ok(Math.abs(at.x - 100 / S) < 0.02 && Math.abs(at.y - 115 / S) < 0.02, `landed ${at.x},${at.y}`);
});

test("an object drawn half size is scaled back up", async () => {
  const src = sceneOf([red, green, blue]);
  const found = await alignOnRasters(src, src, scene, [sheetOf(1, green, 0.5)]);
  const p = found[1];
  assert.ok(p, "enlarged");
  assert.ok(Math.abs(p.w - 2) < 0.2, `width ${p.w}`);
});

test("a layer partly hidden by another in the picture is still matched, and not moved when already right", async () => {
  // The green square overlaps the red disc in the picture; each sheet holds its whole shape.
  const overlapping = square(72, 60, 18, [40, 190, 60]);
  const src = sceneOf([red, overlapping]);
  const found = await alignOnRasters(src, src, scene, [sheetOf(1, red), sheetOf(2, overlapping)]);
  assert.deepEqual(found, {});
});

test("a partly hidden layer that is the wrong size is still put right", async () => {
  const overlapping = square(72, 60, 18, [40, 190, 60]);
  const src = sceneOf([red, overlapping]);
  const found = await alignOnRasters(src, src, scene, [sheetOf(1, red, 1.6), sheetOf(2, overlapping)]);
  const p = found[1];
  assert.ok(p, "red put right although the green covers part of it");
  assert.ok(Math.abs(p.w - 1 / 1.6) < 0.05, `width ${p.w}`);
  assert.equal(found[2], undefined, "the layer on top, already right, is left alone");
});

test("a tight cut-out of the right size moves to its place and keeps its size", async () => {
  const src = sceneOf([red, green, blue]);
  // The red disc cut out tight: a sheet only as big as the disc, starting in the middle of the picture.
  const side = 34;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if ((x + 0.5 - side / 2) ** 2 + (y + 0.5 - side / 2) ** 2 <= 16 * 16) data.set([...red.rgb, 255], (y * side + x) * 4);
  const w = side / S;
  const sprite: AlignInput = {
    id: 1, width: side, height: side, pixels: { data, width: side, height: side },
    crop: { x0: 1 / side, y0: 1 / side, x1: 1 - 1 / side, y1: 1 - 1 / side },
    start: { x: (1 - w) / 2, y: (1 - w) / 2, w }, scaleRange: [0.7, 1.45],
  };
  const p = (await alignOnRasters(src, src, scene, [sprite]))[1];
  assert.ok(p, "moved");
  assert.ok(Math.abs(p.w / w - 1) < 0.06, `size ${p.w / w}`);
  const middle = { x: p.x + 0.5 * p.w, y: p.y + 0.5 * p.w };
  assert.ok(Math.abs(middle.x - 50 / S) < 0.02 && Math.abs(middle.y - 60 / S) < 0.02, `landed ${middle.x},${middle.y}`);
});

test("abandoning the work stops it", async () => {
  const src = sceneOf([red, green, blue]);
  await assert.rejects(alignOnRasters(src, src, scene, [sheetOf(1, red, 1.6), sheetOf(2, green, 1.6), sheetOf(3, blue, 1.6)], { shouldStop: () => true }));
});
