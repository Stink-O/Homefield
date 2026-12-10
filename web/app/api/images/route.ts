import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { images } from "@/lib/db/schema";
import { eq, and, lt, desc, isNull } from "drizzle-orm";
import { requireAuth } from "@/lib/authHelpers";
import { layersToClient } from "@/lib/layers";
import { svgExists } from "@/lib/fileStorage";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = req.nextUrl;
  const workspaceId = searchParams.get("workspaceId");
  const cursorParam = searchParams.get("cursor");
  const limit = Math.min(parseInt(searchParams.get("limit") ?? "30", 10), 100);
  const cursor = cursorParam ? parseInt(cursorParam, 10) : undefined;
  // Provenance filter. Anything other than "user" or "agent" — including the
  // parameter being absent — means "no filter".
  const originParam = searchParams.get("origin");
  const origin = originParam === "user" || originParam === "agent" ? originParam : null;

  // "main" and omitted both mean the NULL workspace in the database.
  // "all" skips the workspace filter entirely (used by For You to read across all workspaces).
  const isAll  = workspaceId === "all";
  const isMain = !workspaceId || workspaceId === "main";
  const conditions = [
    eq(images.userId, auth.userId),
    eq(images.isShared, false),
    ...(isAll ? [] : [isMain ? isNull(images.workspaceId) : eq(images.workspaceId, workspaceId!)]),
  ];
  if (cursor !== undefined) conditions.push(lt(images.timestamp, cursor));
  if (origin) conditions.push(eq(images.origin, origin));

  const columns = {
    id: images.id,
    userId: images.userId,
    workspaceId: images.workspaceId,
    prompt: images.prompt,
    model: images.model,
    aspectRatio: images.aspectRatio,
    selectedAspectRatio: images.selectedAspectRatio,
    quality: images.quality,
    width: images.width,
    height: images.height,
    thumbnailPath: images.thumbnailPath,
    mimeType: images.mimeType,
    timestamp: images.timestamp,
    searchGrounding: images.searchGrounding,
    referenceImagePaths: images.referenceImagePaths,
    origin: images.origin,
    agentKeyId: images.agentKeyId,
    agentLabel: images.agentLabel,
    layers: images.layers,
    filePath: images.filePath,
  };
  const results = await db.select(columns).from(images)
    .where(and(...conditions))
    .orderBy(desc(images.timestamp))
    .limit(limit + 1);

  let hasMore = results.length > limit;
  let page = results.slice(0, limit);
  // The cursor is a timestamp, so a page must not end inside a run of equal
  // ones (a multi-file import writes them): the rest would never be fetched.
  const edge = page.at(-1)?.timestamp;
  if (hasMore && edge !== undefined && results[limit].timestamp === edge) {
    const run = await db.select(columns).from(images).where(and(...conditions, eq(images.timestamp, edge)));
    page = [...page.filter((img) => img.timestamp !== edge), ...run];
    const older = await db.select({ id: images.id }).from(images)
      .where(and(...conditions, lt(images.timestamp, edge)))
      .limit(1);
    hasMore = older.length > 0;
  }

  // Which images have an SVG export beside them (the file path itself is not sent).
  const withSvg = await Promise.all(page.map(async ({ filePath, ...img }) => ({ ...img, hasSvg: (await svgExists(filePath)) || undefined })));
  const items = withSvg.map(({ layers, ...img }) => ({
    ...img,
    layers: layersToClient(layers),
    thumbnailUrl: img.thumbnailPath ? `/api/files/${img.thumbnailPath}` : null,
    referenceImageDataUrls: img.referenceImagePaths
      ? (() => { try { return (JSON.parse(img.referenceImagePaths!) as string[]).map((p) => `/api/files/${p}`); } catch { return undefined; } })()
      : undefined,
  }));

  return NextResponse.json({ items, hasMore });
}
