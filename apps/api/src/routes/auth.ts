import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { DUMMY_HASH, verifyPassword } from "../auth/password";
import { requireUser, type AppEnv } from "../auth/middleware";
import { SESSION_COOKIE, SESSION_MAX_AGE, createSession, deleteSession } from "../auth/session";
import { users } from "../db/schema";

export const authRoutes = new Hono<AppEnv>();

authRoutes.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const username = body && typeof body.username === "string" ? body.username.trim() : "";
  const password = body && typeof body.password === "string" ? body.password : "";
  if (!username || !password) return c.json({ error: "invalid_body" }, 400);

  const db = c.get("db");
  const [u] = await db.select().from(users).where(eq(users.username, username)).limit(1);
  // Luôn băm một lần dù user không tồn tại, để thời gian phản hồi không lộ thông tin.
  const ok = await verifyPassword(password, u?.passwordHash ?? DUMMY_HASH);
  if (!u || !ok || u.disabled) return c.json({ error: "invalid_credentials" }, 401);

  const token = await createSession(db, u.id, c.get("now")());
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return c.json({
    user: { id: u.id, role: u.role, username: u.username, displayName: u.displayName },
  });
});

authRoutes.post("/logout", async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await deleteSession(c.get("db"), token);
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
  return c.body(null, 204);
});

authRoutes.get("/me", requireUser(), (c) => {
  const { id, role, username, displayName } = c.get("user");
  return c.json({ user: { id, role, username, displayName } });
});
