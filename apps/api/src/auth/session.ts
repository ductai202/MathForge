import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../db/client";
import { sessions, users } from "../db/schema";
import { randomToken, sha256Hex } from "./tokens";

export const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
export const SESSION_COOKIE = "ttc_session";

export type AuthUser = {
  id: string;
  role: "teacher" | "student";
  username: string;
  displayName: string;
  via: "session" | "api_key";
};

export async function createSession(db: Db, userId: string, now: Date): Promise<string> {
  const token = randomToken(32);
  await db.insert(sessions).values({
    tokenHash: await sha256Hex(token),
    userId,
    expiresAt: new Date(now.getTime() + SESSION_MAX_AGE * 1000),
    createdAt: now,
  });
  return token;
}

export async function getSessionUser(db: Db, token: string, now: Date): Promise<AuthUser | null> {
  const rows = await db
    .select({
      id: users.id,
      role: users.role,
      username: users.username,
      displayName: users.displayName,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, await sha256Hex(token)),
        gt(sessions.expiresAt, now),
        eq(users.disabled, false),
      ),
    )
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return { ...r, role: r.role as AuthUser["role"], via: "session" };
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, await sha256Hex(token)));
}
