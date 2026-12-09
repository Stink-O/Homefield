import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLabel, layerEntryName, looksLikeSvg, MAX_LAYERS, MAX_SVG_BYTES, mimeForLayerExt, parseManifestLayers, svgEntryName } from "./backupFormat";

test("entry names are built from the id and the layer's position", () => {
  assert.equal(layerEntryName("abc", 2, ".png"), "layers/abc/layer-2.png");
  assert.equal(svgEntryName("abc"), "images/abc.svg");
  assert.equal(mimeForLayerExt(".png"), "image/png");
  assert.equal(mimeForLayerExt(".JPG"), "image/jpeg");
  assert.equal(mimeForLayerExt(".jpeg"), "image/jpeg");
});

test("a well-formed list of layers is accepted, with names tidied", () => {
  const layers = parseManifestLayers([
    { label: "  Background ", ext: ".png" },
    { label: "Red\n\tmug", ext: ".PNG" },
    { label: "", ext: ".jpeg" },
    { label: 7, ext: ".jpg" },
  ]);
  assert.deepEqual(layers, [
    { label: "Background", ext: ".png" },
    { label: "Red mug", ext: ".png" },
    { label: "Layer 3", ext: ".jpg" },
    { label: "Layer 4", ext: ".jpg" },
  ]);
});

test("a list that cannot be trusted whole means no layers", () => {
  assert.deepEqual(parseManifestLayers(undefined), []);
  assert.deepEqual(parseManifestLayers("layers"), []);
  assert.deepEqual(parseManifestLayers([]), []);
  assert.deepEqual(parseManifestLayers([{ label: "a", ext: ".png" }, null]), []);
  assert.deepEqual(parseManifestLayers([{ label: "a", ext: ".png" }, { label: "b" }]), []);
  assert.deepEqual(parseManifestLayers(Array.from({ length: MAX_LAYERS + 1 }, () => ({ label: "x", ext: ".png" }))), []);
  assert.equal(parseManifestLayers(Array.from({ length: MAX_LAYERS }, () => ({ label: "x", ext: ".png" }))).length, MAX_LAYERS);
});

test("an extension that could reach anywhere but a layer image is refused", () => {
  for (const ext of [".png/../../x", "../x.png", ".svg", ".webp", ".png\u0000.sh", "png", ".png ", ""]) {
    assert.deepEqual(parseManifestLayers([{ label: "a", ext }]), [], JSON.stringify(ext));
  }
});

test("labels are one short line", () => {
  assert.equal(cleanLabel("x".repeat(500), "f").length, 80);
  assert.equal(cleanLabel("\u0007\u0000", "fallback"), "fallback");
  assert.equal(cleanLabel("<b>bold</b> & \"quote\"", "f"), "<b>bold</b> & \"quote\"", "markup is kept as text; the UI renders text only");
});

test("only something shaped like an SVG, of sane size, counts as one", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  assert.ok(looksLikeSvg(enc('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>')));
  assert.ok(looksLikeSvg(enc("<svg>")));
  assert.ok(!looksLikeSvg(enc("<html><body>not an svg</body></html>")));
  assert.ok(!looksLikeSvg(enc("")));
  assert.ok(!looksLikeSvg(enc("#!/bin/sh\nrm -rf /")));
  assert.ok(!looksLikeSvg(new Uint8Array(MAX_SVG_BYTES + 1).fill(60)));
});
