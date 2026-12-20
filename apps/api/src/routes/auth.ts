import { requireHuman } from "../auth/turnstile";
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
import { loadSettings } from "../settings/load";
import { createStudent, parseOptText, phoneTaken } from "../classes/students";
import {
  LIMITS,
  clearKeys,
  clientIp,
  consume,
  type Limit,
  loginIdent,
  maybePurge,
  release,
  throttleKey,
  tooMany,
} from "../auth/throttle";
import { classMembers, users } from "../db/schema";
import { isObject, readJson, stripInvisible } from "../util";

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
  const body = await readJson(c);
  const username = isObject(body) && typeof body.username === "string" ? body.username.trim() : "";
  const password = isObject(body) && typeof body.password === "string" ? body.password : "";
  if (!username || !password) return c.json({ error: "invalid_body" }, 400);
  // Ký tự điều khiển (\n...) không bao giờ nằm trong tên đăng nhập hợp lệ; chặn sớm để không dựng được khoá throttle giả.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(username)) return c.json({ error: "invalid_body" }, 400);

  const db = c.get("db");
  const at = c.get("now")();
  const ident = loginIdent(username);
  const ip = clientIp(c);
  const ipKey = await throttleKey(LIMITS.loginIp, ip);
  const idKey = await throttleKey(LIMITS.loginId, `${ident}\n${ip}`); // khoá theo (định danh, IP)
  const idGlobalKey = await throttleKey(LIMITS.loginIdGlobal, ident);
  // Giữ chỗ TRƯỚC khi băm PBKDF2 (nguyên tử): N request song song chỉ có tối đa `max` cái được thử mật khẩu.
  // Không phân biệt định danh có tồn tại hay không. IP đứng đầu để IP đã bị chặn không đốt hạn mức của người khác.
  const wait = await consume(
    db,
    [
      { key: ipKey, limit: LIMITS.loginIp },
      { key: idKey, limit: LIMITS.loginId },
      { key: idGlobalKey, limit: LIMITS.loginIdGlobal },
    ],
    at,
  );
  if (wait !== null) return tooMany(c, wait);
  await maybePurge(db, at);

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
  if (!u || !ok || u.disabled) return c.json({ error: "invalid_credentials" }, 401); // lượt đã được tính từ lúc giữ chỗ
  // Đúng mật khẩu: trả lại lượt giữ chỗ (đăng nhập đúng không tính là sai) và xoá bộ đếm (định danh, IP).
  await release(db, [ipKey, idGlobalKey]);
  await clearKeys(db, [idKey]);

  if (u.role === "student") {
    const ms = await db
      .select({ status: classMembers.status })
      .from(classMembers)
      .where(eq(classMembers.userId, u.id));
    if (ms.some((m) => m.status === "pending") && !ms.some((m) => m.status === "active")) {
      return c.json({ error: "pending_approval" }, 403);
    }
  }

  const now = at;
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
  const body = await readJson(c);
  const newPassword = isObject(body) && typeof body.newPassword === "string" ? body.newPassword : "";
  const currentPassword = isObject(body) && typeof body.currentPassword === "string" ? body.currentPassword : "";
  if (newPassword.length < 8 || newPassword.length > 128) return c.json({ error: "weak_password" }, 400);

  const db = c.get("db");
  const me = c.get("user");
  const [u] = await db.select().from(users).where(eq(users.id, me.id)).limit(1);
  if (!u) return c.json({ error: "unauthorized" }, 401);
  const cpKey = await throttleKey(LIMITS.changePassword, u.id);
  if (!u.mustChangePassword) {
    const at = c.get("now")();
    const wait = await consume(db, [{ key: cpKey, limit: LIMITS.changePassword }], at); // giữ chỗ trước khi băm
    if (wait !== null) return tooMany(c, wait);
    if (!currentPassword || !(await verifyPassword(currentPassword, u.passwordHash))) {
      return c.json({ error: "invalid_credentials" }, 401);
    }
    await clearKeys(db, [cpKey]);
  }
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(newPassword), mustChangePassword: false })
    .where(eq(users.id, u.id));
  await deleteOtherSessions(db, u.id, getCookie(c, SESSION_COOKIE));
  return c.body(null, 204);
});

authRoutes.post("/forgot", async (c) => {
  const body = await readJson(c);
  const phone = isObject(body) && typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  const db = c.get("db");
  const at = c.get("now")();
  const checks: { key: string; limit: Limit }[] = [{ key: await throttleKey(LIMITS.forgotIp, clientIp(c)), limit: LIMITS.forgotIp }];
  if (phone) checks.push({ key: await throttleKey(LIMITS.forgotId, phone), limit: LIMITS.forgotId });
  const wait = await consume(db, checks, at);
  if (wait !== null) return tooMany(c, wait);
  await maybePurge(db, at);
  if (phone) {
    await db
      .update(users)
      .set({ resetRequestedAt: c.get("now")() })
      .where(and(eq(users.phone, phone), eq(users.role, "student"), ne(users.disabled, true)));
  }
  return c.body(null, 204);
});

authRoutes.post("/register", async (c) => {
  const at = c.get("now")();
  const wait = await consume(c.get("db"), [{ key: await throttleKey(LIMITS.register, clientIp(c)), limit: LIMITS.register }], at);
  if (wait !== null) return tooMany(c, wait);
  await maybePurge(c.get("db"), at);
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const name = typeof body.name === "string" ? stripInvisible(body.name) : "";
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  const classCode = typeof body.classCode === "string" ? body.classCode : "";
  if (!name || name.length > 100 || !phone || !classCode.trim()) return c.json({ error: "invalid_body" }, 400);
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 8 || password.length > 128) return c.json({ error: "weak_password" }, 400);
  const school = parseOptText(body.school, 100);
  const grade = parseOptText(body.grade, 20);
  if (school === "invalid" || grade === "invalid") return c.json({ error: "invalid_body" }, 400);

  const blocked = await requireHuman(c, body.turnstileToken);
  if (blocked) return blocked;

  const db = c.get("db");
  const cls = await findJoinableClass(db, classCode);
  if (!cls.ok) return c.json({ error: cls.error }, cls.status);
  if (await phoneTaken(db, phone)) return c.json({ error: "phone_exists" }, 409);
  const status = (await loadSettings(db, cls.cls.teacherId, c.get("config"))).defaults.autoApprove ? "active" : "pending";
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
        status,
      },
      c.get("now")(),
    );
  } catch (e) {
    if (e instanceof Error && e.message === "phone_exists") return c.json({ error: "phone_exists" }, 409);
    throw e;
  }
  return c.json({ status }, 201);
});
