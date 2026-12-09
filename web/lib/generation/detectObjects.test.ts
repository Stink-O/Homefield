import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_OBJECTS,
  OBJECT_DETECTION_MODEL,
  buildDetectionBody,
  extractJson,
  parseDetection,
} from "./detectObjects";

const entry = (label: unknown, box: unknown) => ({ label, box_2d: box });
const mug = { label: "mug", box: { x0: 0.2, y0: 0.1, x1: 0.8, y1: 0.5 } };

test("the model is a multimodal text model, not an image generator", () => {
  assert.match(OBJECT_DETECTION_MODEL, /^gemini-/);
  assert.doesNotMatch(OBJECT_DETECTION_MODEL, /image|nano-banana|imagen|veo|lyria|tts|live/i);
});

test("the request sends the image inline, then the instruction, and asks for JSON", () => {
  const body = buildDetectionBody("QUJD", "image/jpeg");
  const parts = body.contents[0].parts;
  assert.equal(body.contents.length, 1);
  assert.equal(body.contents[0].role, "user");
  assert.deepEqual(parts[0], { inlineData: { mimeType: "image/jpeg", data: "QUJD" } });
  assert.equal(parts.length, 2);
  assert.match(parts[1].text ?? "", /box_2d/);
  assert.match(parts[1].text ?? "", /ymin, xmin, ymax, xmax/);
  assert.match(parts[1].text ?? "", new RegExp(`at most ${MAX_OBJECTS}`));
  assert.equal(body.generationConfig.responseMimeType, "application/json");
});

test("the request asks for text only and carries nothing a text model rejects or an image model needs", () => {
  const json = JSON.stringify(buildDetectionBody("QUJD", "image/jpeg"));
  for (const name of ["responseModalities", "imageConfig", "responseSchema", "thinkingConfig", "temperature", "tools"]) {
    assert.ok(!json.includes(`"${name}"`), `request sends ${name}`);
  }
});

test("a plain JSON object wrapper is read, and box_2d becomes fractions", () => {
  const reply = JSON.stringify({ objects: [entry("mug", [100, 200, 500, 800])] });
  assert.deepEqual(parseDetection(reply), [mug]);
});

test("markdown code fences are stripped, with or without a language tag", () => {
  const json = JSON.stringify({ objects: [entry("mug", [100, 200, 500, 800])] });
  assert.deepEqual(parseDetection("```json\n" + json + "\n```"), [mug]);
  assert.deepEqual(parseDetection("```\n" + json + "\n```"), [mug]);
  assert.deepEqual(parseDetection("```JSON " + json + " ```"), [mug]);
});

test("prose around the JSON is tolerated", () => {
  const json = JSON.stringify([entry("mug", [100, 200, 500, 800])]);
  assert.deepEqual(parseDetection(`Here are the objects:\n\`\`\`json\n${json}\n\`\`\`\nHope that helps.`), [mug]);
  assert.deepEqual(parseDetection(`Sure! ${json}`), [mug]);
});

test("a bare array, an already-parsed value and a single bare entry all work", () => {
  const list = [entry("mug", [100, 200, 500, 800])];
  assert.deepEqual(parseDetection(JSON.stringify(list)), [mug]);
  assert.deepEqual(parseDetection(list), [mug]);
  assert.deepEqual(parseDetection({ objects: list }), [mug]);
  assert.deepEqual(parseDetection(list[0]), [mug]);
  assert.deepEqual(parseDetection({ detections: list }), [mug]);
});

test("coordinates are y first: [ymin, xmin, ymax, xmax] maps to x0 y0 x1 y1", () => {
  const [one] = parseDetection([entry("tall", [0, 250, 1000, 500])]);
  assert.deepEqual(one.box, { x0: 0.25, y0: 0, x1: 0.5, y1: 1 });
});

test("boxes are clamped to the image", () => {
  const [one] = parseDetection([entry("big", [-50, -10, 1200, 1500])]);
  assert.deepEqual(one.box, { x0: 0, y0: 0, x1: 1, y1: 1 });
  const [edge] = parseDetection([entry("edge", [900, 900, 2000, 3000])]);
  assert.deepEqual(edge.box, { x0: 0.9, y0: 0.9, x1: 1, y1: 1 });
});

test("a swapped box is put the right way round", () => {
  assert.deepEqual(parseDetection([entry("mug", [500, 800, 100, 200])]), [mug]);
  assert.deepEqual(parseDetection([entry("mug", [100, 800, 500, 200])]), [mug]);
});

test("zero-area boxes are dropped, including ones that collapse when clamped", () => {
  assert.deepEqual(parseDetection([
    entry("flat", [100, 100, 100, 500]),
    entry("thin", [100, 300, 500, 300]),
    entry("point", [10, 10, 10, 10]),
    entry("offscreen", [1000, 1000, 1100, 1200]),
    entry("negative", [-20, -20, -5, -5]),
  ]), []);
});

test("entries with no usable label are dropped", () => {
  const box = [100, 200, 500, 800];
  assert.deepEqual(parseDetection([
    entry("", box), entry("   ", box), entry(undefined, box), entry(null, box),
    entry(7, box), entry(["mug"], box), { box_2d: box }, entry("mug", box),
  ]), [mug]);
});

test("labels are trimmed, collapsed and capped", () => {
  const [one] = parseDetection([entry("  red \n  mug  ", [100, 200, 500, 800])]);
  assert.equal(one.label, "red mug");
  const [long] = parseDetection([entry("x".repeat(500), [100, 200, 500, 800])]);
  assert.equal(long.label.length, 80);
});

test("entries with an invalid box are dropped", () => {
  assert.deepEqual(parseDetection([
    entry("a", undefined), entry("b", null), entry("c", "100,200,500,800"),
    entry("d", [100, 200, 500]), entry("e", [100, 200, 500, 800, 900]),
    entry("f", ["100", "200", "500", "800"]), entry("g", [100, 200, null, 800]),
    entry("h", [NaN, 200, 500, 800]), entry("i", [100, Infinity, 500, 800]),
    entry("j", { x0: 0.2, y0: 0.1, x1: 0.8, y1: 0.5 }),
    entry("k", [[100, 200], [500, 800]]),
    entry("mug", [100, 200, 500, 800]),
  ]), [mug]);
});

test("at most 12 objects are returned, in the order the model gave them", () => {
  const many = Array.from({ length: 20 }, (_, i) => entry(`thing ${i}`, [i * 10, 0, i * 10 + 50, 100]));
  const found = parseDetection(many);
  assert.equal(found.length, 12);
  assert.deepEqual(found.map((o) => o.label), many.slice(0, 12).map((e) => e.label));
});

test("invalid entries do not use up the cap", () => {
  const entries = [
    ...Array.from({ length: 10 }, () => entry("", [0, 0, 100, 100])),
    ...Array.from({ length: 15 }, (_, i) => entry(`ok ${i}`, [0, 0, 100, 100])),
  ];
  const found = parseDetection(entries);
  assert.equal(found.length, 12);
  assert.equal(found[0].label, "ok 0");
});

test("nothing to find is an empty list", () => {
  assert.deepEqual(parseDetection('{"objects":[]}'), []);
  assert.deepEqual(parseDetection("[]"), []);
});

test("garbage is an empty list, never a throw", () => {
  const garbage: unknown[] = [
    undefined, null, 42, true, "", "   ", "not json at all", "{", "[", "}{", "```", "```json\n```",
    "{objects: [}", '{"objects": "nope"}', '{"objects": {"label": "mug"}}', "[[1,2,3,4]]",
    '"just a string"', "null", "[null, 1, \"x\", [], {}]", {}, { objects: null }, [], Symbol.for("x"),
    () => 1, new Date(),
  ];
  for (const raw of garbage) assert.deepEqual(parseDetection(raw), [], `parsing ${String(raw)}`);
});

test("extractJson tells JSON from not JSON", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson("lead-in [1,2] trailing"), [1, 2]);
  assert.equal(extractJson("nothing here"), undefined);
  assert.equal(extractJson(""), undefined);
  assert.equal(extractJson("{ truncated"), undefined);
  assert.equal(extractJson("null"), null);
});
