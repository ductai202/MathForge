import { normalizePhone, type Me } from "@ttc/core";
import { and, eq, ne, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { DUMMY_HASH, hashPassword, verifyPassword } from "../auth/password";
import { requireUser, type AppEnv } from "../auth/middleware";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  createSession,
  deleteOtherSessions,
  deleteSession,
  type AuthUser,
} from "../auth/session";
import { findJoinableClass } from "../classes/access";
import { createStudent, parseOptText, phoneTaken } from "../classes/students";
import { classMembers, users } from "../db/schema";
import { isObject, readJson } from "../util";

export const authRoutes = new Hono<AppEnv>();

const toMe = (u: Pick<AuthUser, "id" | "role" | "username" | "displayName" | "phone" | "mustChangePassword">): Me => ({
  id: u.id,
  role: u.role,
  username: u.username,
  displayName: u.displayName,
  phone: u.phone,
  mustChangePassword: u.mustChangePassword,
});

authRoutes.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const username = body && typeof body.username === "string" ? body.username.trim() : "";
  const password = body && typeof body.password === "string" ? body.password : "";
  if (!username || !password) return c.json({ error: "invalid_body" }, 400);

  const db = c.get("db");
  const phone = normalizePhone(username);
  const where = phone
    ? eq(users.phone, phone)
    : or(
        eq(users.username, username),
        and(eq(users.role, "student"), sql`lower(${users.username}) = lower(${username})`),
      );
  const [u] = await db.select().from(users).where(where).limit(1);
  // Luôn băm một lần dù user không tồn tại, để thời gian phản hồi không lộ thông tin.
  const ok = await verifyPassword(password, u?.passwordHash ?? DUMMY_HASH);
  if (!u || !ok || u.disabled) return c.json({ error: "invalid_credentials" }, 401);

  if (u.role === "student") {
    const ms = await db
      .select({ status: classMembers.status })
      .from(classMembers)
      .where(eq(classMembers.userId, u.id));
    if (ms.some((m) => m.status === "pending") && !ms.some((m) => m.status === "active")) {
      return c.json({ error: "pending_approval" }, 403);
    }
  }

  const now = c.get("now")();
  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, u.id));
  const token = await createSession(db, u.id, now);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return c.json({ user: toMe({ ...u, role: u.role as AuthUser["role"] }) });
});

authRoutes.post("/logout", async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await deleteSession(c.get("db"), token);
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
  return c.body(null, 204);
});

authRoutes.get("/me", requireUser({ allowMustChange: true }), (c) => c.json({ user: toMe(c.get("user")) }));

authRoutes.post("/change-password", requireUser({ allowMustChange: true }), async (c) => {
  const body = await c.req.json().catch(() => null);
  const newPassword = body && typeof body.newPassword === "string" ? body.newPassword : "";
  const currentPassword = body && typeof body.currentPassword === "string" ? body.currentPassword : "";
  if (newPassword.length < 8 || newPassword.length > 128) return c.json({ error: "weak_password" }, 400);

  const db = c.get("db");
  const me = c.get("user");
  const [u] = await db.select().from(users).where(eq(users.id, me.id)).limit(1);
  if (!u) return c.json({ error: "unauthorized" }, 401);
  if (!u.mustChangePassword) {
    if (!currentPassword || !(await verifyPassword(currentPassword, u.passwordHash))) {
      return c.json({ error: "invalid_credentials" }, 401);
    }
  }
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(newPassword), mustChangePassword: false })
    .where(eq(users.id, u.id));
  await deleteOtherSessions(db, u.id, getCookie(c, SESSION_COOKIE));
  return c.body(null, 204);
});

authRoutes.post("/forgot", async (c) => {
  const body = await c.req.json().catch(() => null);
  const phone = body && typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  if (phone) {
    await c
      .get("db")
      .update(users)
      .set({ resetRequestedAt: c.get("now")() })
      .where(and(eq(users.phone, phone), eq(users.role, "student"), ne(users.disabled, true)));
  }
  return c.body(null, 204);
});

authRoutes.post("/register", async (c) => {
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  const classCode = typeof body.classCode === "string" ? body.classCode : "";
  if (!name || name.length > 100 || !phone || !classCode.trim()) return c.json({ error: "invalid_body" }, 400);
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 8 || password.length > 128) return c.json({ error: "weak_password" }, 400);
  const school = parseOptText(body.school, 100);
  const grade = parseOptText(body.grade, 20);
  if (school === "invalid" || grade === "invalid") return c.json({ error: "invalid_body" }, 400);

  const db = c.get("db");
  const cls = await findJoinableClass(db, classCode);
  if (!cls.ok) return c.json({ error: cls.error }, cls.status);
  if (await phoneTaken(db, phone)) return c.json({ error: "phone_exists" }, 409);
  try {
    await createStudent(
      db,
      {
        name,
        phone,
        school,
        grade,
        password,
        mustChangePassword: false,
        classId: cls.cls.id,
        status: "pending",
      },
      c.get("now")(),
    );
  } catch (e) {
    if (e instanceof Error && e.message === "phone_exists") return c.json({ error: "phone_exists" }, 409);
    throw e;
  }
  return c.json({ status: "pending" }, 201);
});
