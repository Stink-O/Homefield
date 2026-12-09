import { test } from "node:test";
import assert from "node:assert/strict";
import { containWidth, initialPlacement, keepOnCanvas, layerLabels, layersToClient, naturalCard, parseStoredLayers, spreadCards, visibleBox } from "./layers";

const stored = [
  { filePath: "storage/images/u/layers/g/layer-0.png", thumbnailPath: "storage/images/u/layers/g/layer-0.thumb.jpg", width: 100, height: 50, label: "Background" },
  { filePath: "storage/images/u/layers/g/layer-1.png", thumbnailPath: "storage/images/u/layers/g/layer-1.thumb.webp", width: 40, height: 30, label: "Mug" },
];

test("stored layers become URLs for the browser", () => {
  const layers = layersToClient(JSON.stringify(stored));
  assert.equal(layers?.length, 2);
  assert.equal(layers?.[1].url, "/api/files/storage/images/u/layers/g/layer-1.png");
  assert.equal(layers?.[1].thumbnailUrl, "/api/files/storage/images/u/layers/g/layer-1.thumb.webp");
  assert.equal(layers?.[1].label, "Mug");
});

test("an ordinary image, or damaged data, has no layers", () => {
  assert.equal(layersToClient(null), undefined);
  assert.equal(layersToClient("not json"), undefined);
  assert.equal(layersToClient("[]"), undefined);
  assert.deepEqual(parseStoredLayers(JSON.stringify([{ filePath: 3 }, stored[0]])), [stored[0]]);
});

test("labels use the typed names only when they match the layers returned", () => {
  assert.deepEqual(layerLabels("table, teacup and lemons", 4), ["Background", "Table", "Teacup", "Lemons"]);
  assert.deepEqual(layerLabels("table, teacup", 4), ["Background", "Layer 2", "Layer 3", "Layer 4"]);
  assert.deepEqual(layerLabels("", 2), ["Background", "Layer 2"]);
});

test("a layer the size of the background lies over the canvas", () => {
  const canvas = { width: 2048, height: 1024 };
  assert.deepEqual(initialPlacement({ width: 1024, height: 512 }, canvas, { width: 1024, height: 512 }), { x: 0, y: 0, w: 1 });
});

test("a small square cut-out is not mistaken for a full-frame layer", () => {
  const p = initialPlacement({ width: 200, height: 200 }, { width: 1024, height: 1024 }, { width: 1024, height: 1024 });
  assert.ok(p.w < 0.2);
});

test("a cut-out keeps its size against the background and starts centred", () => {
  const canvas = { width: 2000, height: 1000 };
  const p = initialPlacement({ width: 500, height: 250 * 2 }, canvas, { width: 2000, height: 1000 });
  assert.equal(p.w, 0.25);
  assert.equal(p.x, 0.375);
  assert.equal(p.y, 0.25);
});

test("sheets shaped differently from the picture start fitted inside it, not cut off", () => {
  const wide = { width: 1600, height: 900 };
  const square = { width: 1024, height: 1024 };
  assert.equal(containWidth(square, wide), 0.5625);
  assert.equal(containWidth(wide, wide), 1);
  // A tall sheet is limited by the canvas's height, a wide one by its width.
  assert.equal(containWidth({ width: 2000, height: 500 }, { width: 1000, height: 1000 }), 1);
  const p = initialPlacement(square, wide, square);
  assert.equal(p.w, 0.5625);
  assert.equal(p.y, 0);                 // as tall as the canvas
  assert.equal(p.x, (1 - 0.5625) / 2);  // centred across
});

test("a sheet only a little off the picture's shape fills the canvas instead of leaving a strip", () => {
  const picture = { width: 1179, height: 2242 };          // an imported phone screenshot
  const sheet = { width: 1024, height: 1820 };            // a 9:16 sheet, about 6% off
  const p = initialPlacement(sheet, picture, sheet);
  const h = p.w * ((picture.width * sheet.height) / (sheet.width * picture.height));
  assert.ok(p.w >= 1 - 1e-9 && h >= 1 - 1e-9, `covers: ${p.w} x ${h}`);
  // A very different shape is still fitted inside whole.
  const q = initialPlacement({ width: 1024, height: 1024 }, { width: 1600, height: 900 }, { width: 1024, height: 1024 });
  assert.equal(q.w, 0.5625);
});

test("a dragged layer cannot be lost off the canvas", () => {
  const canvas = { width: 1000, height: 1000 };
  const sheet = { width: 1000, height: 1000 };
  const crop = { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 }; // an object in the middle of its sheet
  const kept = (x: number, y: number) => {
    const p = keepOnCanvas(sheet, { x, y, w: 1 }, crop, canvas);
    return naturalCard({ ...sheet, place: p }, crop, canvas);
  };
  const inside = kept(0.1, -0.1);
  assert.ok(Math.abs(inside.x + inside.w / 2 - 0.6) < 1e-9, "untouched when the middle is on the canvas");
  const farRight = kept(2, 0);
  assert.ok(Math.abs(farRight.x + farRight.w / 2 - 1) < 1e-9, "stopped at the right edge");
  const farUp = kept(0, -3);
  assert.ok(Math.abs(farUp.y + farUp.h / 2 - 0) < 1e-9, "stopped at the top edge");
});

test("the card of a full-size sheet with a small object on it is the object's box", () => {
  const canvas = { width: 1000, height: 500 };
  const sheet = { width: 1000, height: 500, place: { x: 0, y: 0, w: 1 } };
  const card = naturalCard(sheet, { x0: 0.2, y0: 0.4, x1: 0.3, y1: 0.8 }, canvas);
  assert.ok(Math.abs(card.x - 0.2) < 1e-9 && Math.abs(card.y - 0.4) < 1e-9);
  assert.ok(Math.abs(card.w - 0.1) < 1e-9 && Math.abs(card.h - 0.4) < 1e-9);
  // Moved and shrunk: the box follows the placement.
  const moved = naturalCard({ ...sheet, place: { x: 0.5, y: 0.1, w: 0.5 } }, { x0: 0.2, y0: 0.4, x1: 0.3, y1: 0.8 }, canvas);
  assert.ok(Math.abs(moved.x - 0.6) < 1e-9 && Math.abs(moved.w - 0.05) < 1e-9);
  assert.ok(Math.abs(moved.y - (0.1 + 0.4 * 0.5)) < 1e-9 && Math.abs(moved.h - 0.2) < 1e-9);
});

const canvas = { width: 1000, height: 1000 };
const full = { x: 0, y: 0, w: 1 };

test("spread: backdrops fan out in depth and cut-outs go to a row in front", () => {
  const layers = [
    { id: 0, width: 1000, height: 1000, place: full, visible: true },
    { id: 1, width: 1000, height: 1000, place: full, visible: true },
    { id: 2, width: 1000, height: 1000, place: full, visible: true },
  ];
  const trims = { 1: { x0: 0.1, y0: 0.2, x1: 0.2, y1: 0.4 }, 2: { x0: 0.5, y0: 0.5, x1: 0.7, y1: 0.9 } };
  const cards = spreadCards(layers, trims, canvas);
  assert.equal(cards[0].z, 0);                // the only backdrop is level with the canvas
  assert.equal(cards[1].z, 2);                // cut-outs sit in front
  assert.ok(cards[1].x < cards[2].x);         // left to right as they sit in the picture
  assert.ok(cards[1].x < 0);                  // the row starts left of the canvas
  assert.ok(Math.abs(cards[2].w / cards[2].h - (0.2 * 1000) / (0.4 * 1000)) < 1e-9); // trimmed shape kept
});

test("spread: many cut-outs go into several rows instead of shrinking into one strip", () => {
  const layers = [{ id: 0, width: 1000, height: 1000, place: full, visible: true }];
  const trims: Record<number, { x0: number; y0: number; x1: number; y1: number }> = {};
  for (let i = 1; i <= 12; i++) {
    layers.push({ id: i, width: 1000, height: 1000, place: full, visible: true });
    trims[i] = { x0: 0.05 * i, y0: 0.1, x1: 0.05 * i + 0.14, y1: 0.3 }; // 0.14 x 0.2 each
  }
  const cards = spreadCards(layers, trims, canvas);
  const ys = new Set(Object.entries(cards).filter(([id]) => Number(id) > 0).map(([, c]) => c.y.toFixed(3)));
  assert.ok(ys.size > 1, "more than one row");
  // Each card stays a decent size (the old single row made them ~0.05 wide).
  for (let i = 1; i <= 12; i++) assert.ok(cards[i].w > 0.1, `card ${i} width ${cards[i].w}`);
  // Nothing overlaps another cut-out, and nothing runs off the canvas's height.
  const list = Array.from({ length: 12 }, (_, i) => cards[i + 1]);
  for (const a of list) {
    assert.ok(a.y >= 0 - 1e-9 && a.y + a.h <= 1 + 1e-9, "inside the canvas's height");
    for (const b of list) if (a !== b) assert.ok(a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9, "no overlap");
  }
});

test("spread: a few cut-outs that fit stay in one row", () => {
  const layers = [
    { id: 0, width: 1000, height: 1000, place: full, visible: true },
    { id: 1, width: 1000, height: 1000, place: full, visible: true },
    { id: 2, width: 1000, height: 1000, place: full, visible: true },
    { id: 3, width: 1000, height: 1000, place: full, visible: true },
  ];
  const trims = { 1: { x0: 0.1, y0: 0.1, x1: 0.3, y1: 0.4 }, 2: { x0: 0.4, y0: 0.1, x1: 0.6, y1: 0.4 }, 3: { x0: 0.7, y0: 0.1, x1: 0.9, y1: 0.4 } };
  const cards = spreadCards(layers, trims, canvas);
  assert.equal(cards[1].y.toFixed(6), cards[2].y.toFixed(6));
  assert.equal(cards[2].y.toFixed(6), cards[3].y.toFixed(6));
});

test("spread: hidden layers get no card, and a big layer stays a backdrop", () => {
  const layers = [
    { id: 0, width: 1000, height: 1000, place: full, visible: true },
    { id: 1, width: 1000, height: 1000, place: full, visible: true },
    { id: 2, width: 1000, height: 1000, place: full, visible: false },
  ];
  const cards = spreadCards(layers, {}, canvas);
  assert.equal(cards[2], undefined);
  assert.equal(cards[0].z, -1);
  assert.equal(cards[1].z, 0);
});

// ---- Where a layer's visible content is --------------------------------------------------------

function alphaSheet(width: number, height: number, paint: (x: number, y: number) => number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = paint(x, y);
  return data;
}

test("the visible box is the object, not stray specks or a faint halo", () => {
  // An object at 100..200 x 120..180 on a 384x384 sheet, 3x3 faint specks in two corners.
  const data = alphaSheet(384, 384, (x, y) => {
    if (x >= 100 && x < 200 && y >= 120 && y < 180) return 255;
    if (x < 3 && y < 3) return 64;
    if (x >= 381 && y >= 381) return 64;
    return 0;
  });
  const box = visibleBox(data, 384, 384)!;
  assert.ok(Math.abs(box.x0 - 100 / 384) < 3 / 384 && Math.abs(box.x1 - 200 / 384) < 3 / 384, `x ${box.x0}..${box.x1}`);
  assert.ok(Math.abs(box.y0 - 120 / 384) < 3 / 384 && Math.abs(box.y1 - 180 / 384) < 3 / 384, `y ${box.y0}..${box.y1}`);
});

test("a thin object still gets a box, and an empty sheet has none", () => {
  const line = alphaSheet(200, 200, (x, y) => (y === 90 && x >= 20 && x < 180 ? 255 : 0));
  const box = visibleBox(line, 200, 200)!;
  assert.ok(box.x0 <= 22 / 200 && box.x1 >= 178 / 200 && box.y0 <= 91 / 200 && box.y1 >= 90 / 200);
  assert.equal(visibleBox(alphaSheet(50, 50, () => 0), 50, 50), null);
  assert.equal(visibleBox(alphaSheet(50, 50, () => 10), 50, 50), null, "nearly transparent counts as empty");
});
