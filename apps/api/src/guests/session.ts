/**
 * Nhận diện khách của link công khai: tra mã link và cookie `ttc_guest`.
 * Cookie chứa token ngẫu nhiên 32 byte; DB chỉ lưu SHA-256 (`guests.resume_token_hash`).
 */
import { and, count, eq, or } from "drizzle-orm";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../auth/middleware";
import { sha256Hex } from "../auth/tokens";
import type { Db } from "../db/client";
import { assignments, exams, guestLinks, guests, questions, users } from "../db/schema";

export type GuestRow = typeof guests.$inferSelect;
export type GuestLinkRow = typeof guestLinks.$inferSelect;
export type LinkContext = {
  link: GuestLinkRow;
  examTitle: string;
  questionCount: number;
  durationMinutes: number;
  teacherName: string;
};

export const GUEST_COOKIE = "ttc_guest";
export const GUEST_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
/** Mã link hợp lệ về hình thức; sai thì coi như không tồn tại (không truy vấn). */
export const LINK_CODE_RE = /^[A-Za-z0-9-]{4,48}$/;

export const guestCookiePath = (code: string) => `/api/v1/public/k/${code}`;

/** Cờ giống `ttc_session`; Path giới hạn trong link nên cookie của link này không gửi sang link khác. */
export function setGuestCookie(c: Context<AppEnv>, code: string, token: string): void {
  setCookie(c, GUEST_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: guestCookiePath(code),
    maxAge: GUEST_COOKIE_MAX_AGE,
  });
}

/** Token trước lần xoay gần nhất còn dùng được trong chừng này (hai lần start gần như đồng thời). */
export const PREV_TOKEN_GRACE_MS = 60_000;

/** Token trong cookie `ttc_guest` (đã giới hạn độ dài), hoặc null. */
export function guestCookieToken(c: Context<AppEnv>): string | null {
  const token = getCookie(c, GUEST_COOKIE);
  return token && token.length <= 128 ? token : null;
}

/** Token `hash` có còn là token trước (chưa quá 60 giây kể từ lần xoay) của khách này không? */
export function prevTokenValid(g: GuestRow, hash: string, now: Date): boolean {
  return (
    g.prevResumeTokenHash === hash &&
    g.prevResumeRotatedAt != null &&
    now.getTime() - g.prevResumeRotatedAt.getTime() <= PREV_TOKEN_GRACE_MS
  );
}

/**
 * Khách của `linkId` ứng với cookie, hoặc null (không có cookie, token sai, hoặc cookie của link khác).
 * Token hiện hành luôn hợp lệ; token trước lần xoay gần nhất hợp lệ thêm 60 giây và được nâng lên thành
 * token hiện hành khi được dùng (token kia thành "token trước"), nên phản hồi nào tới trình duyệt sau cùng cũng không bị khoá.
 */
export async function guestFromCookie(c: Context<AppEnv>, linkId: string): Promise<GuestRow | null> {
  const token = guestCookieToken(c);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const db = c.get("db");
  const [g] = await db
    .select()
    .from(guests)
    .where(and(eq(guests.linkId, linkId), or(eq(guests.resumeTokenHash, hash), eq(guests.prevResumeTokenHash, hash))))
    .limit(1);
  if (!g) return null;
  if (g.resumeTokenHash === hash) return g;
  const now = c.get("now")();
  if (!prevTokenValid(g, hash, now)) return null;
  return promotePrevToken(db, g, hash);
}

/**
 * Nâng token "trước" `hash` lên làm token hiện hành (token kia thành "token trước"). GIỮ NGUYÊN `prevResumeRotatedAt` gốc,
 * nên cửa sổ 60 giây không được làm mới: hai thiết bị không thể thay phiên nhau giữ chung một phiên khách mãi mãi.
 */
export async function promotePrevToken(db: Db, g: GuestRow, hash: string): Promise<GuestRow> {
  const swap = { resumeTokenHash: hash, prevResumeTokenHash: g.resumeTokenHash, prevResumeRotatedAt: g.prevResumeRotatedAt };
  await db
    .update(guests)
    .set(swap)
    .where(and(eq(guests.id, g.id), eq(guests.resumeTokenHash, g.resumeTokenHash)));
  return { ...g, ...swap };
}

export async function findLink(db: Db, code: string): Promise<LinkContext | null> {
  if (!LINK_CODE_RE.test(code)) return null;
  const [r] = await db
    .select({
      link: guestLinks,
      examId: assignments.examId,
      examTitle: exams.title,
      durationMinutes: assignments.durationMinutes,
      teacherName: users.displayName,
    })
    .from(guestLinks)
    .innerJoin(assignments, eq(assignments.id, guestLinks.assignmentId))
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .innerJoin(users, eq(users.id, guestLinks.teacherId))
    .where(eq(guestLinks.code, code))
    .limit(1);
  if (!r) return null;
  const [q] = await db.select({ n: count() }).from(questions).where(eq(questions.examId, r.examId));
  return {
    link: r.link,
    examTitle: r.examTitle,
    questionCount: Number(q?.n ?? 0),
    durationMinutes: r.durationMinutes ?? 0,
    teacherName: r.teacherName,
  };
}
