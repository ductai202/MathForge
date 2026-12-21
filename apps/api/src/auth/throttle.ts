import { normalizePhone } from "@ttc/core";
import { eq, inArray, lt, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { Db } from "../db/client";
import { authThrottle } from "../db/schema";
import type { AppEnv } from "./middleware";
import { sha256Hex } from "./tokens";

const MIN = 60_000;

/** Giới hạn tần suất của các endpoint xác thực. `max` lần trong `windowMs`, hết cửa sổ thì đếm lại từ 0. */
export const LIMITS = {
  /** Đăng nhập SAI theo cặp (định danh, IP): người lạ khoá được IP của chính họ nhưng không khoá được chủ tài khoản ở IP khác. */
  loginId: { prefix: "login:id", max: 5, windowMs: 15 * MIN },
  /** Trần chung theo định danh, mọi IP: cao để người lạ không khoá được giáo viên, vẫn chặn dò mật khẩu phân tán. */
  loginIdGlobal: { prefix: "login:idg", max: 100, windowMs: 15 * MIN },
  /** Đăng nhập SAI theo IP. */
  loginIp: { prefix: "login:ip", max: 30, windowMs: 15 * MIN },
  register: { prefix: "register:ip", max: 10, windowMs: 60 * MIN },
  forgotIp: { prefix: "forgot:ip", max: 5, windowMs: 60 * MIN },
  forgotId: { prefix: "forgot:id", max: 3, windowMs: 60 * MIN },
  /** Nhập SAI mật khẩu hiện tại khi đổi mật khẩu, theo id người dùng. */
  changePassword: { prefix: "chpw:user", max: 5, windowMs: 15 * MIN },
  /** Tra mã link khách không tồn tại, theo IP. Bị chặn thì mọi `/public/k/*` của IP đó nhận 429. */
  guestMiss: { prefix: "guest:miss:ip", max: 30, windowMs: 15 * MIN },
  /** Tra mã lớp công khai, theo IP (mọi lần gọi đều tính). */
  classLookup: { prefix: "class:lookup:ip", max: 60, windowMs: 15 * MIN },
  /** Số lần gọi start cho cùng (link, SĐT): chống dùng start để dò SĐT / chiếm lượt làm. */
  guestStartPhone: { prefix: "guest:start:phone", max: 5, windowMs: 60 * MIN },
  /** Mỗi lần gọi start của link khách, theo IP (60 vì cả lớp thường chung một IP). */
  guestStart: { prefix: "guest:start:ip", max: 60, windowMs: 60 * MIN },
  /** Số ảnh tự luận một học sinh tải lên trong 24 giờ (xoá ảnh không hoàn lại lượt). */
  essayUpload: { prefix: "essay:up:user", max: 60, windowMs: 24 * 60 * MIN },
  /** "Gọi lại tư vấn cho tôi", theo IP. */
  guestCallback: { prefix: "guest:cb:ip", max: 10, windowMs: 60 * MIN },
} as const;

export type Limit = (typeof LIMITS)[keyof typeof LIMITS];

/** Hàng cũ hơn mức này bị dọn. */
const PURGE_AFTER_MS = 24 * 60 * MIN;
const PURGE_PROBABILITY = 0.01;

export function clientIp(c: Context<AppEnv>): string {
  const cf = c.req.header("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const xff = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || "unknown";
}

/** Chuẩn hoá định danh đăng nhập: số điện thoại hợp lệ -> dạng 0xxxxxxxxx, còn lại chữ thường. */
export function loginIdent(raw: string): string {
  const s = raw.trim();
  return normalizePhone(s) ?? s.normalize("NFC").toLowerCase();
}

/** Khoá lưu trong bảng: tiền tố + SHA-256 của giá trị, nên bảng không chứa số điện thoại hay IP thô. */
export async function throttleKey(limit: Limit, value: string): Promise<string> {
  return `${limit.prefix}:${await sha256Hex(value)}`;
}

type Row = { count: number; windowStart: Date | string };

const retryAfter = (windowStart: Date | string, limit: Limit, now: Date) =>
  Math.max(1, Math.ceil((new Date(windowStart).getTime() + limit.windowMs - now.getTime()) / 1000));

/** Số giây phải chờ nếu khoá đang bị chặn (đã đủ `max` lần trong cửa sổ hiện tại), ngược lại null. */
export async function blockedFor(db: Db, key: string, limit: Limit, now: Date): Promise<number | null> {
  const [r] = await db.select().from(authThrottle).where(eq(authThrottle.key, key)).limit(1);
  if (!r) return null;
  const end = r.windowStart.getTime() + limit.windowMs;
  if (end <= now.getTime() || r.count < limit.max) return null;
  return retryAfter(r.windowStart, limit, now);
}

/**
 * Cộng một lần vào khoá, nguyên tử (INSERT .. ON CONFLICT DO UPDATE), nên nhiều Worker chạy song song vẫn đếm đúng.
 * Cửa sổ đã hết hạn thì đếm lại từ 1. Trả về số lần sau khi cộng và thời điểm bắt đầu cửa sổ.
 */
export async function hit(db: Db, key: string, limit: Limit, now: Date): Promise<{ count: number; retryAfterSec: number }> {
  const nowIso = now.toISOString();
  const cutoff = new Date(now.getTime() - limit.windowMs).toISOString();
  const res = await db.execute(sql`
    INSERT INTO auth_throttle (key, count, window_start)
    VALUES (${key}, 1, ${nowIso}::timestamptz)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN auth_throttle.window_start <= ${cutoff}::timestamptz THEN 1 ELSE auth_throttle.count + 1 END,
      window_start = CASE WHEN auth_throttle.window_start <= ${cutoff}::timestamptz THEN ${nowIso}::timestamptz ELSE auth_throttle.window_start END
    RETURNING count, window_start AS "windowStart"
  `);
  const row = (res as unknown as { rows: Row[] }).rows[0]!;
  return { count: Number(row.count), retryAfterSec: retryAfter(row.windowStart, limit, now) };
}

/** Trả lại một lượt đã giữ chỗ (đăng nhập đúng không được tính vào hạn mức đăng nhập sai). Không xuống dưới 0. */
export async function release(db: Db, keys: string[]): Promise<void> {
  if (!keys.length) return;
  await db.update(authThrottle).set({ count: sql`greatest(${authThrottle.count} - 1, 0)` }).where(inArray(authThrottle.key, keys));
}

export async function clearKeys(db: Db, keys: string[]): Promise<void> {
  if (keys.length) await db.delete(authThrottle).where(inArray(authThrottle.key, keys));
}

export async function purgeStale(db: Db, now: Date): Promise<void> {
  await db.delete(authThrottle).where(lt(authThrottle.windowStart, new Date(now.getTime() - PURGE_AFTER_MS)));
}

/** Dọn hàng cũ ngẫu nhiên khoảng 1% số request: rẻ, không cần cron. */
export async function maybePurge(db: Db, now: Date, random: () => number = Math.random): Promise<void> {
  if (random() < PURGE_PROBABILITY) await purgeStale(db, now);
}

export function tooMany(c: Context<AppEnv>, retryAfterSec: number) {
  c.header("Retry-After", String(retryAfterSec));
  return c.json({ error: "too_many_attempts", retryAfterSec }, 429);
}

/** Thời gian chờ lâu nhất trong các khoá đang bị chặn; null nếu không khoá nào bị chặn. */
export async function firstBlock(
  db: Db,
  checks: { key: string; limit: Limit }[],
  now: Date,
): Promise<number | null> {
  let worst: number | null = null;
  for (const { key, limit } of checks) {
    const s = await blockedFor(db, key, limit, now);
    if (s !== null && (worst === null || s > worst)) worst = s;
  }
  return worst;
}

/**
 * Cộng một lần cho từng khoá (kể cả khi đã vượt) và trả về thời gian chờ nếu có khoá vượt `max`.
 * Dùng cho endpoint tính mọi request (đăng ký, quên mật khẩu).
 */
export async function consume(
  db: Db,
  checks: { key: string; limit: Limit }[],
  now: Date,
): Promise<number | null> {
  for (const { key, limit } of checks) {
    const r = await hit(db, key, limit, now);
    // Dừng ngay khi một khoá vượt: không cộng thêm vào khoá còn lại (tránh kẻ xấu đốt hạn mức của người khác khi đã bị chặn theo IP).
    if (r.count > limit.max) return r.retryAfterSec;
  }
  return null;
}
