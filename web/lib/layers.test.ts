import { test } from "node:test";
import assert from "node:assert/strict";
import { initialPlacement, layerLabels, layersToClient, parseStoredLayers, spreadCards } from "./layers";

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
