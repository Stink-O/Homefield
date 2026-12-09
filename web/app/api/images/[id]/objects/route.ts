import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { images } from "@/lib/db/schema";
import { requireAuth } from "@/lib/authHelpers";
import { resolveCredentialsForUser } from "@/lib/credentialStore";
import { checkRateLimit } from "@/lib/rateLimit";
import { DetectionError, detectObjects, type DetectedObject } from "@/lib/generation/detectObjects";

export const dynamic = "force-dynamic";

const DETECTIONS_PER_WINDOW = 30;
const DETECTION_WINDOW_MS = 10 * 60 * 1000;

/**
 * Finds the distinct objects in one library image and returns their boxes as
 * fractions of the image, so the UI can let people click an object.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const image = await db.query.images.findFirst({ where: eq(images.id, id) });
  if (!image || (!image.isShared && image.userId !== auth.userId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Detection bills the caller's own Google project, or the instance's if their
  // tier allows it. See lib/credentialStore.ts.
  const { sa } = resolveCredentialsForUser(auth.userId);
  if (!sa) {
    return NextResponse.json({ error: "No Google key is available to your account" }, { status: 403 });
  }

  const projectRoot = path.resolve(process.cwd(), "..");
  const absPath = path.resolve(projectRoot, image.filePath.replace(/\//g, path.sep));
  // The stored path is ours, but a row that points outside the project is still
  // never read.
  const fromRoot = path.relative(projectRoot, absPath);
  if (fromRoot === ".." || fromRoot.startsWith(".." + path.sep) || path.isAbsolute(fromRoot)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  let source: Buffer;
  try {
    source = await fs.readFile(absPath);
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Counted only once there is a real detection to pay for. Admins are exempt,
  // as they are on /api/generate and /api/generate-music.
  const rl = auth.role === "admin"
    ? { allowed: true, retryAfterMs: 0 }
    : checkRateLimit(`objects:${auth.userId}`, DETECTIONS_PER_WINDOW, DETECTION_WINDOW_MS);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit reached — please wait before finding more objects." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } }
    );
  }

  let objects: DetectedObject[];
  try {
    objects = await detectObjects(sa, source, req.signal);
  } catch (err) {
    if (err instanceof DetectionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Error && err.message === "Cancelled") {
      // The caller went away; nobody is left to read this.
      return NextResponse.json({ error: "Cancelled" }, { status: 499 });
    }
    console.error("[HomeField] object detection failed:", err instanceof Error ? err.name : "unknown error");
    return NextResponse.json({ error: "Could not find objects in this image" }, { status: 500 });
  }

  return NextResponse.json({ objects });
}
