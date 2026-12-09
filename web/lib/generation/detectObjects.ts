// Finds the distinct objects in an image with a Gemini multimodal text model, so
// the UI can let people click one. The request builder and the reply parser are
// pure and tested; detectObjects is the only part that touches the network.

import sharp from "sharp";
import { ServiceAccount, getAccessToken } from "@/lib/vertexAuth";
import { fetchWithRetry } from "./vertex";
import type { GeminiPart } from "./geminiRequest";

/**
 * The Gemini model that looks at an image and answers in JSON. It must be a
 * multimodal TEXT model, never an image-generation one.
 *
 * gemini-3.5-flash-lite is the newest Flash-Lite, Google's fast and cheap tier.
 * Read on 2026-12-09:
 *   https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/model-versions
 *     lists it as generally available, released 2026-07-21, retirement
 *     2027-07-21 or later.
 *   https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-flash-lite
 *     lists image input, structured output and the global endpoint.
 * Google's bounding-box page (.../models/bounding-box-detection) is the source of
 * the box_2d format below, and its example uses gemini-3.8-flash. That page marks
 * bounding boxes "Experimental", so if boxes from Flash-Lite are too loose, set
 * this to "gemini-3.8-flash" (GA since 2026-09-02). No other change is needed:
 * the request sends no thinkingConfig, because 3.8 Flash rejects MINIMAL.
 */
export const OBJECT_DETECTION_MODEL = "gemini-3.5-flash-lite";

/** Most objects returned for one image. */
export const MAX_OBJECTS = 12;
/** Longest side, in pixels, of the copy sent to Google. */
export const DETECTION_MAX_EDGE = 1024;
const DETECTION_TIMEOUT_MS = 60_000;
const MAX_LABEL_LENGTH = 80;
// Room for 12 objects plus any thinking the model does, and a ceiling if it
// ever loops on a repeated box.
const MAX_OUTPUT_TOKENS = 8192;

/** A box as fractions of the image, 0 to 1, from the top-left corner. */
export interface DetectionBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface DetectedObject {
  label: string;
  box: DetectionBox;
}

/** A failure with a message safe to show the user and the HTTP status to use. */
export class DetectionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "DetectionError";
  }
}

export interface DetectionBody {
  contents: { role: "user"; parts: GeminiPart[] }[];
  generationConfig: {
    responseMimeType: "application/json";
    maxOutputTokens: number;
  };
}

// box_2d is Google's own convention: [ymin, xmin, ymax, xmax], 0 to 1000.
const DETECTION_INSTRUCTION = [
  `Find the distinct objects in this image that a person could pick out and select. List the most prominent first, at most ${MAX_OBJECTS}.`,
  "Answer with JSON only, in exactly this shape:",
  '{"objects":[{"label":"short name","box_2d":[ymin,xmin,ymax,xmax]}]}',
  "box_2d is four integers from 0 to 1000, normalised to the image size with the origin at the top-left corner, in the order ymin, xmin, ymax, xmax.",
  "Give each object one tight box and a plain label of one to three words.",
  "List each separate item on its own, such as two mugs as two entries. Do not list parts of an object separately, and skip the sky, ground, walls and other backdrop.",
  'If there is nothing to find, answer {"objects":[]}.',
].join("\n");

/** The generateContent body. The image goes first, then the instruction. */
export function buildDetectionBody(imageBase64: string, mimeType: string): DetectionBody {
  return {
    contents: [{
      role: "user",
      parts: [{ inlineData: { mimeType, data: imageBase64 } }, { text: DETECTION_INSTRUCTION }],
    }],
    generationConfig: { responseMimeType: "application/json", maxOutputTokens: MAX_OUTPUT_TOKENS },
  };
}

// ── Reading the reply ────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```[a-zA-Z0-9_-]*\s*([\s\S]*?)\s*```$/);
  return (fenced ? fenced[1] : trimmed).trim();
}

/**
 * Parses what the model said into JSON, or returns undefined when it is not JSON.
 * Tolerates a markdown code fence and prose around the JSON.
 */
export function extractJson(raw: string): unknown {
  const text = stripFences(raw);
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    // Fall through to the outermost bracketed span.
  }
  const open = text.search(/[[{]/);
  if (open < 0) return undefined;
  const close = text.lastIndexOf(text[open] === "[" ? "]" : "}");
  if (close <= open) return undefined;
  try {
    return JSON.parse(text.slice(open, close + 1));
  } catch {
    return undefined;
  }
}

/** The candidate entries in whatever shape the model chose to wrap them. */
function toEntries(value: unknown): unknown[] {
  if (typeof value === "string") {
    const parsed = extractJson(value);
    return parsed === undefined || typeof parsed === "string" ? [] : toEntries(parsed);
  }
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return [];
  if (Array.isArray(value.objects)) return value.objects;
  if ("box_2d" in value) return [value];
  return Object.values(value).find(Array.isArray) ?? [];
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** [ymin, xmin, ymax, xmax] on a 0-1000 scale to fractions, or null if unusable. */
function toBox(value: unknown): DetectionBox | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  if (!value.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const [a, b, c, d] = (value as number[]).map((n) => clamp01(n / 1000));
  // A box given corner to corner the wrong way round is still a box.
  const box = { x0: Math.min(b, d), y0: Math.min(a, c), x1: Math.max(b, d), y1: Math.max(a, c) };
  return box.x1 > box.x0 && box.y1 > box.y0 ? box : null;
}

function toObject(entry: unknown): DetectedObject | null {
  if (!isRecord(entry) || typeof entry.label !== "string") return null;
  const label = entry.label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LENGTH).trim();
  if (!label) return null;
  const box = toBox(entry.box_2d);
  return box ? { label, box } : null;
}

/**
 * Turns the model's reply into objects. Accepts the reply text or JSON already
 * parsed, as an array or wrapped in an object. Entries with no label or no usable
 * box are dropped, boxes are clamped to the image, and the list is capped. Order
 * is kept: the model was asked for the most prominent first.
 */
export function parseDetection(raw: unknown): DetectedObject[] {
  const found: DetectedObject[] = [];
  for (const entry of toEntries(raw)) {
    const object = toObject(entry);
    if (object) found.push(object);
    if (found.length === MAX_OBJECTS) break;
  }
  return found;
}

// ── Network ──────────────────────────────────────────────────────────────────

/** A copy small enough to send: upright, at most 1024 px, JPEG on white. */
export async function prepareDetectionImage(source: Buffer): Promise<{ base64: string; mimeType: string }> {
  const jpeg = await sharp(source)
    .rotate()
    .resize({ width: DETECTION_MAX_EDGE, height: DETECTION_MAX_EDGE, fit: "inside", withoutEnlargement: true })
    // JPEG has no alpha; a cut-out would otherwise turn black.
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return { base64: jpeg.toString("base64"), mimeType: "image/jpeg" };
}

interface DetectionResponse {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
}

function upstreamError(status: number, error: DetectionResponse["error"]): DetectionError {
  if (status === 429) {
    const exhausted = error?.status === "RESOURCE_EXHAUSTED";
    return new DetectionError(
      exhausted
        ? "Quota exhausted — check your Vertex AI limits or try again later"
        : "Rate limit reached — please wait a moment and retry",
      429,
    );
  }
  return new DetectionError(error?.message?.slice(0, 200) || `Vertex AI error (${status})`, 502);
}

/**
 * Finds the objects in an image. Resolves to [] when Google answers with nothing
 * usable; throws DetectionError for an unreadable image or a failed request, and
 * Error("Cancelled") if cancelSignal fires.
 */
export async function detectObjects(
  sa: ServiceAccount,
  imageBuffer: Buffer,
  cancelSignal?: AbortSignal,
): Promise<DetectedObject[]> {
  let image: { base64: string; mimeType: string };
  try {
    image = await prepareDetectionImage(imageBuffer);
  } catch {
    throw new DetectionError("This image could not be read", 422);
  }

  let accessToken: string;
  try {
    accessToken = await getAccessToken(sa);
  } catch {
    throw new DetectionError("Could not sign in to Google with the available key", 502);
  }

  const url = `https://aiplatform.googleapis.com/v1/projects/${sa.project_id}/locations/global/publishers/google/models/${OBJECT_DETECTION_MODEL}:generateContent`;
  let res: Response;
  try {
    res = await fetchWithRetry(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(buildDetectionBody(image.base64, image.mimeType)),
    }, cancelSignal, DETECTION_TIMEOUT_MS);
  } catch (err) {
    if (err instanceof Error && err.message === "Cancelled") throw err;
    const timedOut = err instanceof Error && err.message.includes("timed out");
    throw new DetectionError(timedOut ? "Google took too long to answer" : "Could not reach Google", timedOut ? 504 : 502);
  }

  let data: DetectionResponse;
  try {
    data = await res.json();
  } catch {
    throw new DetectionError(`Vertex AI returned a non-JSON response (status ${res.status})`, 502);
  }
  if (!res.ok) {
    console.error(`[HomeField] object detection: Google answered ${res.status} ${data?.error?.status ?? ""}`.trim());
    throw upstreamError(res.status, data?.error);
  }

  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  const why = `finishReason=${candidate?.finishReason ?? "none"} blockReason=${data.promptFeedback?.blockReason ?? "none"}`;
  if (!text.trim()) {
    console.warn(`[HomeField] object detection: empty reply (${why})`);
    return [];
  }
  const parsed = extractJson(text);
  if (parsed === undefined) {
    console.warn(`[HomeField] object detection: reply was not JSON (${why})`);
    return [];
  }
  return parseDetection(parsed);
}
