import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/authHelpers";
import { BackupError, restoreBackup } from "@/lib/backup";
import JSZip from "jszip";

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  let zip: JSZip;
  try {
    const buffer = Buffer.from(await req.arrayBuffer());
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return NextResponse.json({ error: "Invalid or corrupt ZIP file. The file may be too large or damaged." }, { status: 400 });
  }

  try {
    const result = await restoreBackup(auth.userId, zip);
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof BackupError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
