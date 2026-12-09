import { test } from "node:test";
import assert from "node:assert/strict";
import { actionLabel, editPrompt, isReady, tidy } from "./editPrompts";

test("every mask edit says to leave the rest of the picture alone", () => {
  const actions = [
    { kind: "colour", value: "#2563eb" },
    { kind: "material", value: "plush" },
    { kind: "font", value: "elegant serif" },
    { kind: "text", value: "Open late" },
    { kind: "remove" },
  ] as const;
  for (const a of actions) assert.match(editPrompt(a), /outside the mask unchanged/, a.kind);
});

test("the chosen value reaches the prompt", () => {
  assert.match(editPrompt({ kind: "colour", value: "#2563eb" }), /#2563eb/);
  assert.match(editPrompt({ kind: "material", value: "brushed metal" }), /brushed metal/);
  assert.match(editPrompt({ kind: "text", value: "Open late" }), /"Open late"/);
});

test("typed text is kept to one tidy line, without quotes that break the prompt", () => {
  assert.equal(tidy("  a \n  b   c "), "a b c");
  assert.equal(tidy("x".repeat(500)).length, 200);
  assert.match(editPrompt({ kind: "text", value: 'say "hi"' }), /"say 'hi'"/);
});

test("a note is appended, and a custom edit is just what was typed", () => {
  assert.match(editPrompt({ kind: "remove" }, "also tidy the shadow"), /also tidy the shadow$/);
  assert.equal(editPrompt({ kind: "custom", value: "  make it snow " }), "make it snow");
});

test("labels and readiness", () => {
  assert.equal(actionLabel({ kind: "material", value: "glass" }), "Change material to glass");
  assert.equal(isReady(null, "  "), false);
  assert.equal(isReady(null, "make it red"), true);
  assert.equal(isReady({ kind: "remove" }, ""), true);
  assert.equal(isReady({ kind: "text", value: " " }, ""), false);
});
