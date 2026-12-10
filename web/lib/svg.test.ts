import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSvgSize } from "./svg";

const fallback = { width: 1024, height: 768 };
const body = '<g><rect width="10" height="10" fill="red"/></g></svg>';

test("an svg with only a viewBox gets that size", () => {
  const out = normalizeSvgSize(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">${body}`, fallback);
  assert.match(out, /^<svg width="640" height="480" xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 640 480">/);
  assert.ok(out.endsWith(body), "the drawing itself is untouched");
});

test("percentage or missing sizes are replaced, from the viewBox or else the picture's size", () => {
  assert.match(normalizeSvgSize(`<svg width="100%" height="100%" viewBox="0 0 200 100">${body}`, fallback), /^<svg width="200" height="100" viewBox="0 0 200 100">/);
  assert.match(normalizeSvgSize(`<svg xmlns="http://www.w3.org/2000/svg">${body}`, fallback), /^<svg width="1024" height="768" xmlns=/);
  assert.match(normalizeSvgSize(`<svg width="50%" viewBox="0 0 10 10">${body}`, fallback), /^<svg width="10" height="10" viewBox=/);
});

test("an svg that already has a real size is returned as it was", () => {
  for (const tag of ['<svg width="640" height="480">', '<svg width="640px" height="480px" viewBox="0 0 1 1">', "<svg width='10mm' height='12.5mm'>", '<svg width="1in" height="2in">']) {
    const doc = `${tag}${body}`;
    assert.equal(normalizeSvgSize(doc, fallback), doc, tag);
  }
});

test("other attributes and a leading xml declaration are kept; stroke-width is not mistaken for width", () => {
  const doc = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- made by a model -->\n<svg xmlns="http://www.w3.org/2000/svg" stroke-width="2" data-height="9" viewBox="0 0 30 20">${body}`;
  const out = normalizeSvgSize(doc, fallback);
  assert.ok(out.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!-- made by a model -->\n<svg width="30" height="20" '));
  assert.ok(out.includes('stroke-width="2"') && out.includes('data-height="9"'));
});

test("a quoted greater-than sign in the root tag does not end it early", () => {
  const out = normalizeSvgSize(`<svg title="a > b" viewBox="0 0 8 4">${body}`, fallback);
  assert.match(out, /^<svg width="8" height="4" title="a > b" viewBox="0 0 8 4">/);
});

test("text that is not an svg, or a nonsense viewBox, is handled", () => {
  assert.equal(normalizeSvgSize("<html></html>", fallback), "<html></html>");
  assert.match(normalizeSvgSize(`<svg viewBox="0 0 0 0">${body}`, fallback), /^<svg width="1024" height="768" viewBox=/);
  assert.match(normalizeSvgSize(`<svg viewBox="a b c d">${body}`, fallback), /^<svg width="1024" height="768" viewBox=/);
});
