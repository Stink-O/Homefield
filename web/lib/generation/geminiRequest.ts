// Pure builders and readers for Gemini image requests. No I/O, so the request
// shapes can be tested without Google.
//
// Field names follow Google's @google/genai SDK (3.8.0): ImageConfig.task and
// .background, Part.imageMetadata.referenceType, ThinkingConfig.thinkingLevel.

import type { AttachedImage, ThinkingLevel } from "@/lib/types";

/** An operation on an existing image, which is always `images[0]`. */
export type GeminiTool =
  | { kind: "upscale" }
  | { kind: "edit-area"; mask: AttachedImage }
  | { kind: "layers" }
  | { kind: "svg" };

export interface GeminiImageInput {
  prompt: string;
  /** "Auto" leaves the ratio to the model. */
  aspectRatio: string;
  images?: AttachedImage[];
  quality?: string;
  searchGrounding?: boolean;
  thinkingLevel?: ThinkingLevel;
  transparentBackground?: boolean;
  tool?: GeminiTool;
}

export interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  /** A result written to Cloud Storage, which this server has no way to read. */
  fileData?: { mimeType?: string; fileUri: string };
  imageMetadata?: { referenceType: "BASE_IMAGE" | "MASK" };
  thought?: boolean;
}

export interface GeminiBody {
  contents: { role: "user"; parts: GeminiPart[] }[];
  tools?: { googleSearch: Record<string, never> }[];
  generationConfig: {
    responseModalities: ("TEXT" | "IMAGE")[];
    thinkingConfig?: { thinkingLevel: ThinkingLevel };
    imageConfig?: {
      aspectRatio?: string;
      imageSize?: string;
      background?: "TRANSPARENT";
      imageOutputOptions?: { mimeType: string };
      task?: "UPSCALE" | "SVG_LAYERING";
    };
  };
}

const inline = (img: AttachedImage): GeminiPart => ({
  inlineData: { mimeType: img.mimeType, data: img.base64 },
});

const SVG_INSTRUCTION = "Convert this image into a layered SVG, keeping its composition and colours.";

// Google's guidance: name the subjects, back to front, and keep words about the
// backdrop (checkerboard, white background) out of the prompt.
function layersInstruction(subjects: string): string {
  return `Decompose this scene into separate raster layers in back-to-front order: one opaque inpainted background, then ${subjects.trim()}, each as its own transparent image.`;
}

// Tool requests share nothing with ordinary generation: no search, no forced
// ratio, and for upscaling no text at all (the model rejects one).
function buildToolBody(input: GeminiImageInput, tool: GeminiTool): GeminiBody {
  const source = input.images?.[0];
  if (!source) throw new Error("This tool needs a source image");
  const imageSize = input.quality;
  const thinkingConfig = input.thinkingLevel ? { thinkingLevel: input.thinkingLevel } : undefined;

  switch (tool.kind) {
    case "upscale":
      return {
        contents: [{ role: "user", parts: [inline(source)] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { task: "UPSCALE", imageSize } },
      };
    case "svg":
      return {
        contents: [{ role: "user", parts: [inline(source), { text: SVG_INSTRUCTION }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { task: "SVG_LAYERING", imageSize } },
      };
    case "edit-area":
      return {
        contents: [{
          role: "user",
          parts: [
            { ...inline(source), imageMetadata: { referenceType: "BASE_IMAGE" } },
            { ...inline(tool.mask), imageMetadata: { referenceType: "MASK" } },
            { text: input.prompt },
          ],
        }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], thinkingConfig, imageConfig: { imageSize } },
      };
    case "layers":
      return {
        contents: [{ role: "user", parts: [inline(source), { text: layersInstruction(input.prompt) }] }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
          // Google recommends HIGH here for layers that line up.
          thinkingConfig: { thinkingLevel: "HIGH" },
          imageConfig: { imageSize, imageOutputOptions: { mimeType: "image/png" } },
        },
      };
  }
}

export function buildGeminiBody(input: GeminiImageInput): GeminiBody {
  if (input.tool) return buildToolBody(input, input.tool);

  const { prompt, aspectRatio, images, quality, searchGrounding, thinkingLevel, transparentBackground } = input;
  // Instruction before image: Gemini enters edit/transform mode more reliably
  // when the text comes first, then the reference image(s) to apply it to.
  const parts: GeminiPart[] = [{ text: prompt }, ...(images ?? []).map(inline)];

  const imageConfig = {
    ...(aspectRatio && aspectRatio !== "Auto" && { aspectRatio }),
    ...(quality && { imageSize: quality }),
    ...(transparentBackground && {
      background: "TRANSPARENT" as const,
      imageOutputOptions: { mimeType: "image/png" },
    }),
  };

  return {
    contents: [{ role: "user", parts }],
    ...(searchGrounding && { tools: [{ googleSearch: {} }] }),
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      ...(thinkingLevel && { thinkingConfig: { thinkingLevel } }),
      ...(Object.keys(imageConfig).length > 0 && { imageConfig }),
    },
  };
}

export interface GeminiImage {
  base64: string;
  mimeType: string;
}

/**
 * Splits a response into its raster images and, for SVG layering, the SVG file.
 * Images the model drew while thinking are not results and are skipped.
 */
export function readImageParts(parts: GeminiPart[] | undefined): {
  images: GeminiImage[];
  svg?: string;
  /** Results Google wrote to Cloud Storage instead of returning inline. */
  files: number;
  /** What the model said, for explaining a result that is not what was asked. */
  text: string;
} {
  const images: GeminiImage[] = [];
  let svg: string | undefined;
  let files = 0;
  const said: string[] = [];
  for (const part of parts ?? []) {
    if (part.thought) continue;
    if (part.text) said.push(part.text);
    if (part.fileData) files++;
    if (!part.inlineData) continue;
    const { mimeType, data } = part.inlineData;
    if (mimeType === "image/svg+xml") svg ??= data;
    else images.push({ base64: data, mimeType });
  }
  return { images, svg, files, text: said.join(" ").replace(/\s+/g, " ").trim() };
}
