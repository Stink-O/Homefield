import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGeminiBody, readImageParts } from "./geminiRequest";

const source = { base64: "c291cmNl", mimeType: "image/png" };
const mask = { base64: "bWFzaw==", mimeType: "image/png" };

// Parameters Nano Banana 3 answers with HTTP 400.
const REJECTED = ["temperature", "topP", "topK", "seed", "logprobs", "responseLogprobs", "urlContext", "functionDeclarations"];

test("an ordinary request is unchanged from what older models were sent", () => {
  assert.deepEqual(
    buildGeminiBody({ prompt: "a fox", aspectRatio: "16:9", quality: "2K", searchGrounding: true, images: [source] }),
    {
      contents: [{ role: "user", parts: [{ text: "a fox" }, { inlineData: { mimeType: "image/png", data: "c291cmNl" } }] }],
      tools: [{ googleSearch: {} }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9", imageSize: "2K" } },
    },
  );
});

test("Auto with no size sends no imageConfig", () => {
  const body = buildGeminiBody({ prompt: "a fox", aspectRatio: "Auto" });
  assert.equal(body.generationConfig.imageConfig, undefined);
  assert.equal(body.generationConfig.thinkingConfig, undefined);
});

test("thinking level and transparent background", () => {
  const body = buildGeminiBody({ prompt: "a sticker", aspectRatio: "1:1", thinkingLevel: "HIGH", transparentBackground: true });
  assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: "HIGH" });
  assert.equal(body.generationConfig.imageConfig?.background, "TRANSPARENT");
  assert.deepEqual(body.generationConfig.imageConfig?.imageOutputOptions, { mimeType: "image/png" });
});

test("upscale sends the image alone, with no text", () => {
  const body = buildGeminiBody({ prompt: "ignored", aspectRatio: "1:1", quality: "4K", images: [source], tool: { kind: "upscale" } });
  assert.deepEqual(body.contents[0].parts, [{ inlineData: { mimeType: "image/png", data: "c291cmNl" } }]);
  assert.deepEqual(body.generationConfig.imageConfig, { task: "UPSCALE", imageSize: "4K" });
});

test("area edit labels the base image and the mask", () => {
  const body = buildGeminiBody({ prompt: "make it red", aspectRatio: "1:1", quality: "2K", images: [source], tool: { kind: "edit-area", mask } });
  const parts = body.contents[0].parts;
  assert.deepEqual(parts.map((p) => p.imageMetadata?.referenceType), ["BASE_IMAGE", "MASK", undefined]);
  assert.equal(parts[2].text, "make it red");
  assert.equal(body.generationConfig.imageConfig?.aspectRatio, undefined);
});

test("SVG and layers send the image before the instruction", () => {
  const svg = buildGeminiBody({ prompt: "x", aspectRatio: "1:1", quality: "2K", images: [source], tool: { kind: "svg" } });
  assert.equal(svg.generationConfig.imageConfig?.task, "SVG_LAYERING");
  assert.ok(svg.contents[0].parts[0].inlineData);
  assert.ok(svg.contents[0].parts[1].text);

  const layers = buildGeminiBody({ prompt: "table, teacup", aspectRatio: "1:1", images: [source], thinkingLevel: "MINIMAL", tool: { kind: "layers" } });
  assert.match(layers.contents[0].parts[1].text ?? "", /table, teacup/);
  assert.doesNotMatch(layers.contents[0].parts[1].text ?? "", /checkerboard|white background|solid background/i);
  assert.equal(layers.generationConfig.imageConfig?.task, undefined);
  // Layers always think hard, whatever the prompt bar is set to.
  assert.equal(layers.generationConfig.thinkingConfig?.thinkingLevel, "HIGH");
  assert.equal(layers.generationConfig.imageConfig?.imageOutputOptions?.mimeType, "image/png");
});

test("tool requests never carry search grounding", () => {
  const body = buildGeminiBody({ prompt: "x", aspectRatio: "1:1", images: [source], searchGrounding: true, tool: { kind: "layers" } });
  assert.equal(body.tools, undefined);
});

test("no request includes a parameter the model rejects", () => {
  const tools = [undefined, { kind: "upscale" }, { kind: "svg" }, { kind: "layers" }, { kind: "edit-area", mask }] as const;
  for (const tool of tools) {
    const json = JSON.stringify(buildGeminiBody({ prompt: "p", aspectRatio: "1:1", images: [source], thinkingLevel: "MINIMAL", tool }));
    for (const name of REJECTED) assert.ok(!json.includes(`"${name}"`), `${tool?.kind ?? "generate"} sends ${name}`);
  }
});

test("reading a response skips thought images and separates the SVG", () => {
  const { images, svg, files, text } = readImageParts([
    { text: "here you go" },
    { fileData: { fileUri: "gs://bucket/layer-2.png" } },
    { thought: true, inlineData: { mimeType: "image/png", data: "draft" } },
    { inlineData: { mimeType: "image/svg+xml", data: "vector" } },
    { inlineData: { mimeType: "image/png", data: "one" } },
    { inlineData: { mimeType: "image/png", data: "two" } },
  ]);
  assert.equal(svg, "vector");
  assert.equal(files, 1);
  assert.equal(text, "here you go");
  assert.deepEqual(images.map((i) => i.base64), ["one", "two"]);
});
