import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { images } from "@/lib/db/schema";
import { requireAuth } from "@/lib/authHelpers";
import { svgPathFor } from "@/lib/fileStorage";
import { downloadFileName } from "@/lib/imageFiles";
import { normalizeSvgSize } from "@/lib/svg";

/** The SVG export of an image, when SVG layering has made one. */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const image = await db.query.images.findFirst({ where: eq(images.id, id) });
  if (!image || (!image.isShared && image.userId !== auth.userId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const projectRoot = path.resolve(process.cwd(), "..");
  let svg: string;
  try {
    svg = await fs.readFile(path.resolve(projectRoot, svgPathFor(image.filePath).replace(/\//g, path.sep)), "utf8");
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Given a size of its own, it fits and stays sharp wherever it is shown, and
  // opens at the right size in a design app.
  const sized = normalizeSvgSize(svg, { width: image.width, height: image.height });

  return new NextResponse(sized, {
    headers: {
      "Content-Type": "image/svg+xml",
      // SVG can carry script: always a download, never a page on this origin.
      // Only a download when navigated to; an <img> (the viewer) ignores this and draws it.
      "Content-Disposition": `attachment; filename="${downloadFileName(image.prompt, "svg")}"`,
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
