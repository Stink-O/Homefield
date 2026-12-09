import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export interface AuthedUser {
  userId: string;
  role: string;
  username: string;
}

/**
 * The signed-in account as it stands now, or null.
 *
 * Sessions are JWTs, so the token keeps saying whatever was true at sign-in.
 * Reading the row makes deleting, unapproving or demoting a user take effect on
 * their next request instead of when the token expires.
 */
export async function currentUser(): Promise<AuthedUser | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const user = await db.query.users.findFirst({
    columns: { role: true, approved: true, username: true },
    where: eq(users.id, userId),
  });
  return user?.approved ? { userId, role: user.role, username: user.username } : null;
}

export async function requireAuth(): Promise<AuthedUser | NextResponse> {
  return (await currentUser()) ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export async function requireAdmin(): Promise<AuthedUser | NextResponse> {
  const result = await requireAuth();
  if (result instanceof NextResponse) return result;
  if (result.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return result;
}
