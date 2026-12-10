import { test } from "node:test";
import assert from "node:assert/strict";
import { downloadFileName, rasterFormatOf } from "./imageFiles";

test("files are named from the start of the prompt, with the right extension", () => {
  assert.equal(downloadFileName("A red fox, in the snow!", "svg"), "homefield_A_red_fox__in_the_snow_.svg");
  assert.equal(downloadFileName("fox", "png"), "homefield_fox.png");
  assert.equal(downloadFileName("x".repeat(100), "jpg"), `homefield_${"x".repeat(40)}.jpg`);
});

test("an empty prompt, or one of only symbols, still gives a usable name", () => {
  assert.equal(downloadFileName("", "svg"), "homefield_image.svg");
  assert.equal(downloadFileName(undefined, "png"), "homefield_image.png");
});

test("nothing that could break a header or a path survives", () => {
  const name = downloadFileName('a/b\\c"d\r\ne.svg', "svg");
  assert.match(name, /^homefield_[A-Za-z0-9_]+\.svg$/);
});

test("the raster format follows the stored mime type", () => {
  assert.equal(rasterFormatOf("image/jpeg"), "jpg");
  assert.equal(rasterFormatOf("image/png"), "png");
  assert.equal(rasterFormatOf("image/webp"), "png");
});
