// Turns a tool request on a library image (upscale, area edit, layers, SVG)
// into what the model needs. The client names the image by id; the bytes are
// read here, after checking the caller may use it.

import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { and, eq, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { images } from "@/lib/db/schema";
import type { AttachedImage, Quality } from "@/lib/types";
import type { GeminiTool } from "./geminiRequest";

// Area edits come back at 2K at most, so there is no use sending more.
const EDIT_MAX_DIM = 2048;
const MAX_MASK_BASE64 = 10 * 1024 * 1024;

/** The picture a layer split started from; the split is saved as a copy of it. */
export interface SourceRow {
  filePath: string;
  thumbnailPath: string | null;
  width: number;
  height: number;
  mimeType: string;
}

export interface PreparedTool {
  tool: GeminiTool;
  source: AttachedImage;
  quality: Quality;
  sourceRow?: SourceRow;
}

export class ToolInputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "ToolInputError";
  }
}

/** The output size that matches the source, so a tool does not shrink it. */
const sizeFor = (longSide: number): Quality => (longSide > 1536 ? "2K" : "1K");

/**
 * The model wants the mask at exactly the base image's size, pure black and
 * white, so both are normalised here whatever the browser sent.
 */
export async function prepareAreaEdit(original: Buffer, mask: string): Promise<PreparedTool> {
  // rotate() applies EXIF orientation, matching what the user painted over.
  const base = await sharp(original)
    .rotate()
    .resize({ width: EDIT_MAX_DIM, height: EDIT_MAX_DIM, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });

  let painted: Buffer;
  try {
    painted = await sharp(Buffer.from(mask, "base64"))
      .resize(base.info.width, base.info.height, { fit: "fill" })
      .flatten({ background: "#000000" })
      .threshold(128)
      .png()
      .toBuffer();
  } catch {
    throw new ToolInputError("The painted area could not be read");
  }
  const { channels } = await sharp(painted).stats();
  if (channels[0].max === 0) throw new ToolInputError("Paint the area you want to change first");

  return {
    tool: { kind: "edit-area", mask: { base64: painted.toString("base64"), mimeType: "image/png" } },
    source: { base64: base.data.toString("base64"), mimeType: "image/png" },
    quality: sizeFor(Math.max(base.info.width, base.info.height)),
  };
}

export async function prepareImageTool(userId: string, request: unknown): Promise<PreparedTool> {
  const { kind, sourceImageId, size, mask } = (request ?? {}) as Record<string, unknown>;
  if (kind !== "upscale" && kind !== "edit-area" && kind !== "layers" && kind !== "svg") {
    throw new ToolInputError("Unknown image tool");
  }
  if (typeof sourceImageId !== "string") throw new ToolInputError("sourceImageId required");

  const row = await db.query.images.findFirst({
    where: and(eq(images.id, sourceImageId), or(eq(images.userId, userId), eq(images.isShared, true))),
  });
  if (!row) throw new ToolInputError("Image not found", 404);

  const projectRoot = path.resolve(process.cwd(), "..");
  const original = await fs.readFile(path.resolve(projectRoot, row.filePath.replace(/\//g, path.sep)));

  if (kind === "edit-area") {
    if (typeof mask !== "string" || !mask || mask.length > MAX_MASK_BASE64) {
      throw new ToolInputError("Paint the area you want to change first");
    }
    return prepareAreaEdit(original, mask);
  }

  const source = { base64: original.toString("base64"), mimeType: row.mimeType };
  switch (kind) {
    case "upscale":
      if (size !== "2K" && size !== "4K") throw new ToolInputError("size must be 2K or 4K");
      return { tool: { kind }, source, quality: size };
    case "layers":
      return {
        tool: { kind },
        source,
        quality: sizeFor(Math.max(row.width, row.height)),
        sourceRow: { filePath: row.filePath, thumbnailPath: row.thumbnailPath, width: row.width, height: row.height, mimeType: row.mimeType },
      };
    case "svg":
      return { tool: { kind }, source, quality: "2K" };
  }
}
