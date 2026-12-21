import { and, eq, isNull } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { Db } from "../db/client";
import { apiKeys, users } from "../db/schema";
import type { AiContext } from "../grading/secrets";
import type { BlobStore } from "../storage";
import { SESSION_COOKIE, getSessionUser, type AuthUser } from "./session";
import { sha256Hex } from "./tokens";
import type { TurnstileConfig } from "./turnstile";

export type AppEnv = {
  Variables: {
    db: Db;
    blobs: BlobStore;
    now: () => Date;
    /** Nguồn ngẫu nhiên trong [0, 1) (trộn câu, trộn phương án). */
    rand: () => number;
    config: { zaloUrl: string | null; turnstile: TurnstileConfig | null };
    user: AuthUser;
    ai: AiContext;
  };
};

export type RequireUserOpts = { roles?: AuthUser["role"][]; allowApiKey?: boolean;
  /** Cho phép user đang bị buộc đổi mật khẩu (mặc định: chặn bằng 403 must_change_password). */
  allowMustChange?: boolean;
};

export const API_KEY_PREFIX = "ttc_";

async function userFromApiKey(c: Context<AppEnv>, key: string): Promise<AuthUser | null> {
  if (!key.startsWith(API_KEY_PREFIX)) return null;
  const db = c.get("db");
  const keyHash = await sha256Hex(key);
  const rows = await db
    .select({
      keyId: apiKeys.id,
      id: users.id,
      role: users.role,
      username: users.username,
      displayName: users.displayName,
      phone: users.phone,
      mustChangePassword: users.mustChangePassword,
    })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt), eq(users.disabled, false)))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  await db.update(apiKeys).set({ lastUsedAt: c.get("now")() }).where(eq(apiKeys.id, r.keyId));
  return {
    id: r.id,
    role: r.role as AuthUser["role"],
    username: r.username,
    displayName: r.displayName,
    phone: r.phone,
    mustChangePassword: r.mustChangePassword,
    via: "api_key",
  };
}

/**
 * User từ cookie phiên nếu có, ngược lại `null` (không trả lỗi). Chỉ đọc cookie phiên: API key và cookie
 * khách (`ttc_guest`) đều bị bỏ qua. User đang bị buộc đổi mật khẩu được coi như chưa đăng nhập.
 */
export async function optionalUser(c: Context<AppEnv>): Promise<AuthUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const user = await getSessionUser(c.get("db"), token, c.get("now")());
  return user && !user.mustChangePassword ? user : null;
}

/**
 * Xác thực bằng cookie phiên; nếu `allowApiKey` thì header `Authorization: Bearer ttc_...`
 * cũng được chấp nhận. 401 `unauthorized` khi thiếu/sai, 403 `forbidden` khi sai vai trò.
 */
export function requireUser(opts: RequireUserOpts = {}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    let user: AuthUser | null = null;
    const authz = c.req.header("authorization");
    if (opts.allowApiKey && authz) {
      const m = /^Bearer\s+(\S+)$/i.exec(authz.trim());
      user = m ? await userFromApiKey(c, m[1]!) : null;
    } else {
      const token = getCookie(c, SESSION_COOKIE);
      if (token) user = await getSessionUser(c.get("db"), token, c.get("now")());
    }
    if (!user) return c.json({ error: "unauthorized" }, 401);
    if (user.mustChangePassword && !opts.allowMustChange) {
      return c.json({ error: "must_change_password" }, 403);
    }
    if (opts.roles && !opts.roles.includes(user.role)) return c.json({ error: "forbidden" }, 403);
    c.set("user", user);
    await next();
  };
}
