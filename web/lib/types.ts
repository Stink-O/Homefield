export interface AttachedImage {
  base64: string;
  mimeType: string;
}

// Maximum prompt length accepted by the generate API. The API route imports
// this so the UI counter and the server-side rejection can never drift apart.
export const MAX_PROMPT_LENGTH = 20_000;

// Prompt length at which the UI starts showing the character counter.
export const PROMPT_COUNTER_THRESHOLD = 18_000;

export interface Workspace {
  id: string;
  name: string;
  createdAt: number;
}

// Per Google Vertex AI docs: both Gemini image generation models support up to 14 reference images,
// 7 MB max per image (inline data).
export const MODEL_IMAGE_LIMITS: Record<ModelId, number> = {
  "gemini-nano-banana-3": 14,
  "gemini-nano-banana-2.1": 14,
  "gemini-3.1-flash-image": 14,
  "gemini-3-pro-image": 14,
  "gemini-3.1-flash-lite-image": 14,
};

/** An object found in an image, with its box as fractions of the image (top-left origin). */
export interface DetectedObject {
  label: string;
  box: { x0: number; y0: number; x1: number; y1: number };
}

/** One layer of a layer split, as the browser receives it. */
export interface ImageLayer {
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  label: string;
}

export interface GeneratedImage {
  id: string;
  prompt: string;
  model: ModelId;
  aspectRatio: AspectRatio;
  base64?: string; // absent in server model (image lives on disk)
  mimeType: string;
  width: number;
  height: number;
  timestamp: number;
  quality?: Quality;
  searchGrounding?: boolean;
  selectedAspectRatio?: AspectRatio; // what the user had selected (e.g. "Auto"), before resolution
  referenceImageDataUrls?: string[];
  thumbnailBase64?: string; // legacy: JPEG-compressed thumbnail stored inline (old IndexedDB model)
  thumbnailUrl?: string;    // server model: URL served from /api/files/...
  workspaceId?: string;
  userId?: string;          // server model: which user generated this
  username?: string;        // server model: display name of the generating user
  filePath?: string;        // server model: relative path on disk
  // Provenance. origin defaults to "user" for everything generated through the
  // UI; agentLabel is a snapshot of the API key's name so the badge survives the
  // key being revoked. See lib/agent/contract.ts.
  origin?: ImageOrigin;
  agentKeyId?: string | null;
  agentLabel?: string | null;
  /** Present on a layer split, which opens as a stack of layers rather than one picture. */
  layers?: ImageLayer[];
  /** True when the image has an SVG export (served from /api/images/<id>/svg); the picture itself is a PNG preview of it. */
  hasSvg?: boolean;
}

export type ImageOrigin = "user" | "agent";

// Metadata-only view: base64 payload excluded (image lives on server disk).
// referenceImageDataUrls kept as optional so the lightbox can still show them if present.
export type GeneratedImageMeta = Omit<GeneratedImage, "base64">;

export type ModelId =
  | "gemini-nano-banana-3"
  | "gemini-nano-banana-2.1"
  | "gemini-3.1-flash-image"
  | "gemini-3-pro-image"
  | "gemini-3.1-flash-lite-image";

const LEGACY_MODEL_MAP: Record<string, ModelId> = {
  "gemini-3.1-flash-image-preview": "gemini-3.1-flash-image",
  "gemini-3-pro-image-preview":     "gemini-3-pro-image",
};

export function normalizeModelId(id: string): ModelId {
  return LEGACY_MODEL_MAP[id] ?? (id as ModelId);
}

export interface ModelOption {
  id: ModelId;
  label: string;
  shortLabel: string;
  description: string;
  badge?: string;
}

export const MODELS: ModelOption[] = [
  {
    id: "gemini-nano-banana-3",
    label: "Nano Banana 3",
    shortLabel: "NB3",
    description: "Newest model, with transparency, thinking and editing tools",
  },
  {
    id: "gemini-nano-banana-2.1",
    label: "Nano Banana 2.1",
    shortLabel: "NB2.1",
    description: "Flash model, successor to Nano Banana 2",
  },
  {
    id: "gemini-3.1-flash-image",
    label: "Nano Banana 2",
    shortLabel: "NB2",
    description: "Pro-level quality at Flash speed",
  },
  {
    id: "gemini-3-pro-image",
    label: "Nano Banana Pro",
    shortLabel: "Pro",
    description: "Google's flagship image generation model",
  },
  {
    id: "gemini-3.1-flash-lite-image",
    label: "Nano Banana 2 Lite",
    shortLabel: "Lite",
    description: "Fastest image generation and editing",
  },
];

export type AspectRatio =
  | "Auto"
  | "1:1"
  | "2:3"
  | "3:2"
  | "3:4"
  | "4:3"
  | "4:5"
  | "5:4"
  | "9:16"
  | "16:9"
  | "21:9"
  | "1:4"
  | "4:1"
  | "1:8"
  | "8:1";

export const ASPECT_RATIOS: AspectRatio[] = [
  "Auto", "1:1", "3:4", "4:3", "2:3", "3:2",
  "9:16", "16:9", "5:4", "4:5", "21:9",
];

// The extra-tall and extra-wide ratios only some models accept. Kept out of
// ASPECT_RATIOS, which is also what "Auto" snaps a reference image to.
export const EXTENDED_ASPECT_RATIOS: AspectRatio[] = ["1:4", "4:1", "1:8", "8:1"];
export const ALL_ASPECT_RATIOS: AspectRatio[] = [...ASPECT_RATIOS, ...EXTENDED_ASPECT_RATIOS];

export const MODEL_ASPECT_RATIOS: Record<ModelId, AspectRatio[]> = {
  "gemini-nano-banana-3": ALL_ASPECT_RATIOS,
  "gemini-nano-banana-2.1": [
    "Auto", "1:1", "3:4", "4:3", "2:3", "3:2",
    "9:16", "16:9", "5:4", "4:5", "21:9",
  ],
  "gemini-3.1-flash-image": [
    "Auto", "1:1", "3:4", "4:3", "2:3", "3:2",
    "9:16", "16:9", "5:4", "4:5", "21:9",
  ],
  "gemini-3-pro-image": [
    "Auto", "1:1", "3:4", "4:3", "2:3", "3:2",
    "9:16", "16:9", "5:4", "4:5", "21:9",
  ],
  "gemini-3.1-flash-lite-image": [
    "Auto", "1:1", "3:4", "4:3", "2:3", "3:2",
    "9:16", "16:9", "5:4", "4:5", "21:9",
  ],
};

export type Quality = "512" | "1K" | "2K" | "4K";

export const QUALITIES: { id: Quality; label: string }[] = [
  { id: "512", label: "512" },
  { id: "1K", label: "1K" },
  { id: "2K", label: "2K" },
  { id: "4K", label: "4K" },
];

export const MODEL_QUALITIES: Record<ModelId, Quality[]> = {
  // The model also offers 8K. Not listed: a single 8K PNG can pass 150 MB, far
  // more than this app's in-memory pipeline and gallery are built for.
  "gemini-nano-banana-3": ["1K", "2K", "4K"],
  // 2.1 dropped the 512 tier that Nano Banana 2 had.
  "gemini-nano-banana-2.1": ["1K", "2K", "4K"],
  "gemini-3.1-flash-image": ["512", "1K", "2K", "4K"],
  "gemini-3-pro-image":     ["1K", "2K", "4K"],
  // Lite caps output at 1 Megapixel — no 2K/4K tier.
  "gemini-3.1-flash-lite-image": ["1K"],
};

// Models that accept Google Search grounding (tools: [{ googleSearch: {} }]).
export const SEARCH_GROUNDING_MODELS: ReadonlySet<ModelId> = new Set<ModelId>([
  "gemini-nano-banana-3",
  "gemini-nano-banana-2.1",
  "gemini-3.1-flash-image",
]);

export type ThinkingLevel = "MINIMAL" | "MEDIUM" | "HIGH";

export const THINKING_LEVELS: { id: ThinkingLevel; label: string }[] = [
  { id: "MINIMAL", label: "Fast" },
  { id: "MEDIUM", label: "Balanced" },
  { id: "HIGH", label: "Deep" },
];

/** Models that let the caller choose how long to think before drawing. */
export const THINKING_MODELS: ReadonlySet<ModelId> = new Set<ModelId>(["gemini-nano-banana-3"]);
/** Models that can return a transparent background. */
export const TRANSPARENCY_MODELS: ReadonlySet<ModelId> = new Set<ModelId>(["gemini-nano-banana-3"]);

/** The model behind the tools that act on an existing image. */
export const IMAGE_TOOLS_MODEL: ModelId = "gemini-nano-banana-3";

export type ImageTool =
  | { kind: "upscale"; size: "2K" | "4K" }
  /** mask is a base64 PNG: white marks what may change, black is kept. */
  | { kind: "edit-area"; mask: string }
  | { kind: "layers" }
  | { kind: "svg" };

export type ImageToolRequest = ImageTool & { sourceImageId: string };

/** Generation settings beyond the ones every model shares. */
export interface GenerationExtras {
  thinkingLevel?: ThinkingLevel;
  transparentBackground?: boolean;
  tool?: ImageToolRequest;
}

export type BatchSize = 1 | 2 | 3 | 4;

// Gallery size presets — index 2 is the default (medium).
// Each step pairs a targetRowHeight hint with a maxPhotos constraint so that
// larger size steps are visually distinct even when container width would
// otherwise cause the row algorithm to produce identically-sized rows.
export const ROW_CONFIGS = [
  { targetRowHeight: 300, maxPhotos: 7  }, // index 0 — small (smallest)
  { targetRowHeight: 390, maxPhotos: 5  }, // index 1 — between small and medium
  { targetRowHeight: 480, maxPhotos: 4  }, // index 2 — medium (default)
  { targetRowHeight: 580, maxPhotos: 3  }, // index 3 — between medium and large
  { targetRowHeight: 680, maxPhotos: 2  }, // index 4 — large (largest)
] as const;
export type RowHeightIndex = 0 | 1 | 2 | 3 | 4;

// Dimensions reflect actual 1K output from the Vertex AI API (~1M px total area).
// Used for shimmer placeholder sizing and as a fallback if image load fails.
export function getAspectDimensions(ratio: AspectRatio): {
  width: number;
  height: number;
} {
  switch (ratio) {
    case "Auto":  return { width: 1024, height: 1024 };
    case "1:1":   return { width: 1024, height: 1024 };
    case "16:9":  return { width: 1344, height: 768 };
    case "9:16":  return { width: 768,  height: 1344 };
    case "3:2":   return { width: 1248, height: 832 };
    case "2:3":   return { width: 832,  height: 1248 };
    case "4:3":   return { width: 1152, height: 864 };
    case "3:4":   return { width: 864,  height: 1152 };
    case "5:4":   return { width: 1152, height: 918 };
    case "4:5":   return { width: 918,  height: 1152 };
    case "21:9":  return { width: 1536, height: 672 };
    case "1:4":   return { width: 512,  height: 2048 };
    case "4:1":   return { width: 2048, height: 512 };
    case "1:8":   return { width: 362,  height: 2896 };
    case "8:1":   return { width: 2896, height: 362 };
    default:      return { width: 1024, height: 1024 };
  }
}
