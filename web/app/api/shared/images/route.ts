import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { images, users } from "@/lib/db/schema";
import { eq, lt, desc, and } from "drizzle-orm";
import { requireAuth } from "@/lib/authHelpers";
import { svgExists } from "@/lib/fileStorage";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = req.nextUrl;
  const cursorParam = searchParams.get("cursor");
  const limit = Math.min(parseInt(searchParams.get("limit") ?? "30", 10), 100);
  const cursor = cursorParam ? parseInt(cursorParam, 10) : undefined;

  const results = await db
    .select({
      id: images.id,
      userId: images.userId,
      username: users.username,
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
      filePath: images.filePath,
    })
    .from(images)
    .innerJoin(users, eq(images.userId, users.id))
    .where(
      // Both conditions must be combined with and() — a JS && here returns only
      // the right-hand operand, silently dropping the isShared filter and
      // exposing every user's private images on any paginated request.
      cursor !== undefined
        ? and(eq(images.isShared, true), lt(images.timestamp, cursor))
        : eq(images.isShared, true)
    )
    .orderBy(desc(images.timestamp))
    .limit(limit + 1);

  const hasMore = results.length > limit;
  // Which shared images have an SVG export beside them (the file path itself is not sent).
  const page = await Promise.all(results.slice(0, limit).map(async ({ filePath, ...img }) => ({ ...img, hasSvg: (await svgExists(filePath)) || undefined })));
  const items = page.map((img) => ({
    ...img,
    thumbnailUrl: img.thumbnailPath ? `/api/files/${img.thumbnailPath}` : null,
    thumbnailPath: undefined,
    referenceImageDataUrls: img.referenceImagePaths
      ? (() => { try { return (JSON.parse(img.referenceImagePaths!) as string[]).map((p) => `/api/files/${p}`); } catch { return undefined; } })()
      : undefined,
    referenceImagePaths: undefined,
  }));

  return NextResponse.json({ items, hasMore });
}
