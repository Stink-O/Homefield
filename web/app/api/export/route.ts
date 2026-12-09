import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/authHelpers";
import { buildBackup } from "@/lib/backup";

export async function GET() {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const zipBuffer = await buildBackup(auth.userId);

  return new NextResponse(zipBuffer as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="homefield-export.zip"',
    },
  });
}
