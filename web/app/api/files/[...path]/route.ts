import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/authHelpers";
import { db } from "@/lib/db";
import { images } from "@/lib/db/schema";
import { and, eq, or, sql } from "drizzle-orm";
import fs from "fs/promises";
import path from "path";

/**
 * Is this stored path readable by this user?
 *
 * Authentication alone is not enough: stored paths are predictable
 * (`storage/images/<ownerId>/<imageId>.png`), so any signed-in account could
 * otherwise read every other account's library by guessing ids.
 *
 * The owning directory is the fast path. The slow path exists because
 * publishing to the shared gallery does NOT copy the file — it inserts a second
 * row pointing at the original owner's path (see api/images/[id]/share). So a
 * shared image legitimately lives under someone else's directory, and the only
 * way to know it is shared is to ask the database. Saving a shared image works
 * the same way, and that copy stays readable after the share is taken down.
 */
async function canRead(relativePath: string, userId: string): Promise<boolean> {
  // storage/<kind>/<ownerId>/...
  const segments = relativePath.split("/");
  const ownerSegment = segments[2];

  if (ownerSegment === userId) return true;
  // Generations broadcast to the shared space are written under "shared".
  if (ownerSegment === "shared") return true;

  // Otherwise the file is only readable if a shared row, or one of this user's
  // own rows, points at it.
  //
  // The LIKE needs an explicit ESCAPE clause: reference filenames contain "_",
  // which is a LIKE wildcard, and escaping it without declaring the escape
  // character makes the pattern match nothing at all.
  const escaped = relativePath.replace(/[\\%_]/g, (c) => `\\${c}`);
  const row = await db.query.images.findFirst({
    columns: { id: true },
    where: and(
      or(eq(images.isShared, true), eq(images.userId, userId)),
      or(
        eq(images.filePath, relativePath),
        eq(images.thumbnailPath, relativePath),
        // Reference thumbnails shown in the shared lightbox live inside a JSON
        // array on the row rather than in a column of their own.
        sql`${images.referenceImagePaths} LIKE ${`%${escaped}%`} ESCAPE '\\'`,
        // The layer files of a layer split are listed the same way. A split saved
        // from the shared gallery points at the sharer's layer directory, and
        // must stay openable by whoever saved it.
        sql`${images.layers} LIKE ${`%${escaped}%`} ESCAPE '\\'`,
      ),
    ),
  });
  return !!row;
}

// The subdirectories of storage/ that hold user files. Nothing else under
// storage/ (the database above all) is ever served.
const SERVED_KINDS = new Set(["images", "templates", "audio"]);

/**
 * Turns the URL segments into a stored path, or null if it is not one.
 *
 * An encoded slash reaches us decoded, so "..%2f..%2fhomefield.db" arrives as a
 * single segment holding "../../homefield.db". Split again and refuse dot
 * segments, so the path that is permission-checked is the path that is read.
 */
function toStoredPath(urlSegments: string[]): string | null {
  const segments = urlSegments.join("/").split("/");
  const [root, kind] = segments;
  if (segments.length < 4 || root !== "storage" || !SERVED_KINDS.has(kind)) return null;
  const unsafe = (s: string) => s === "" || s === "." || s === ".." || s.includes("\\") || s.includes("\0");
  return segments.some(unsafe) ? null : segments.join("/");
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const { path: pathSegments } = await params;
  const relativePath = toStoredPath(pathSegments);

  // 404 rather than 403 so the response does not confirm the file exists.
  if (!relativePath || !(await canRead(relativePath, auth.userId))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Stored paths are relative to the project root (e.g. "storage/images/…").
  // Keep this shape: passing relativePath to path.resolve untouched makes
  // Turbopack trace the whole project into the production output.
  const projectRoot = path.resolve(process.cwd(), "..");
  const absPath = path.resolve(projectRoot, relativePath.replace(/\//g, path.sep));

  let buffer: Buffer;
  try {
    buffer = await fs.readFile(absPath);
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ext = path.extname(absPath).toLowerCase();
  const mimeTypes: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
  };
  const contentType = mimeTypes[ext] ?? "application/octet-stream";

  return new NextResponse(buffer as unknown as BodyInit, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
