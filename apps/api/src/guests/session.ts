/**
 * Nhận diện khách của link công khai: tra mã link và cookie `ttc_guest`.
 * Cookie chứa token ngẫu nhiên 32 byte; DB chỉ lưu SHA-256 (`guests.resume_token_hash`).
 */
import { and, count, eq } from "drizzle-orm";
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

/** Khách của `linkId` ứng với cookie, hoặc null (không có cookie, token sai, hoặc cookie của link khác). */
export async function guestFromCookie(c: Context<AppEnv>, linkId: string): Promise<GuestRow | null> {
  const token = getCookie(c, GUEST_COOKIE);
  if (!token || token.length > 128) return null;
  const hash = await sha256Hex(token);
  const [g] = await c
    .get("db")
    .select()
    .from(guests)
    .where(and(eq(guests.resumeTokenHash, hash), eq(guests.linkId, linkId)))
    .limit(1);
  return g ?? null;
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
