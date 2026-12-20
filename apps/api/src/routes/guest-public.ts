/**
 * Route công khai của link khách (không cần đăng nhập): trạng thái link, bắt đầu / vào lại lượt làm.
 * Mọi route: chặn IP đã dò quá nhiều mã sai (`guestMiss`), tìm link, chốt lượt quá giờ của link.
 */
import {
  consentText,
  maskPhone,
  normalizePhone,
  type GuestAlreadySubmitted,
  type GuestLinkKind,
  type GuestLinkState,
  type GuestMine,
  type GuestStartResult,
} from "@ttc/core";
import { and, count, eq, isNotNull, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import type { AppEnv } from "../auth/middleware";
import { LIMITS, blockedFor, clientIp, consume, hit, throttleKey, tooMany } from "../auth/throttle";
import { requireHuman } from "../auth/turnstile";
import { randomToken, sha256Hex } from "../auth/tokens";
import { finalizeExpired } from "../attempts/finalize";
import { createAttempt, saveAnswers, submitAttempt } from "../attempts/ops";
import { buildAttemptView } from "../attempts/view";
import type { Db } from "../db/client";
import { assignments, attempts, guestLinks, guests } from "../db/schema";
import { linkStatus } from "../guests/links";
import { buildGuestResult } from "../guests/result";
import { findLink, guestCookieToken, guestFromCookie, prevTokenValid, promotePrevToken, setGuestCookie, type GuestRow, type LinkContext } from "../guests/session";
import { loadSettings } from "../settings/load";
import { INVISIBLE_RE, isObject, isUniqueViolation, readJson } from "../util";

export const guestPublicRoutes = new Hono<AppEnv>();

/**
 * Bước chung của mọi route `/public/k/:code*`: 429 nếu IP đang bị chặn vì dò mã, 404 (và cộng `guestMiss`)
 * nếu mã không tồn tại, rồi chốt lượt quá giờ của link. Trả `Response` khi phải dừng.
 */
export async function resolveLink(c: Context<AppEnv>, opts: { finalize?: boolean } = {}): Promise<LinkContext | Response> {
  const db = c.get("db");
  const now = c.get("now")();
  const missKey = await throttleKey(LIMITS.guestMiss, clientIp(c));
  const blocked = await blockedFor(db, missKey, LIMITS.guestMiss, now);
  if (blocked !== null) return tooMany(c, blocked);
  const ctx = await findLink(db, c.req.param("code") ?? "");
  if (!ctx) {
    // Đếm nguyên tử rồi mới trả lời: cả loạt request song song cũng chỉ có tối đa `max` lần 404.
    const r = await hit(db, missKey, LIMITS.guestMiss, now);
    if (r.count > LIMITS.guestMiss.max) return tooMany(c, r.retryAfterSec);
    return c.json({ error: "link_not_found" }, 404);
  }
  if (opts.finalize !== false) await finalizeExpired(db, { assignmentId: ctx.link.assignmentId }, now);
  return ctx;
}

/** Số bài khách đã nộp của link (để tính `used` cho link mời). */
async function submittedCount(db: Db, assignmentId: string): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(attempts)
    .where(and(eq(attempts.assignmentId, assignmentId), isNotNull(attempts.guestId), eq(attempts.status, "submitted")));
  return Number(r?.n ?? 0);
}

async function guestAttempt(db: Db, guestId: string, assignmentId: string) {
  const [a] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.guestId, guestId), eq(attempts.assignmentId, assignmentId)))
    .limit(1);
  return a ?? null;
}

guestPublicRoutes.get("/:code", async (c) => {
  const ctx = await resolveLink(c);
  if (ctx instanceof Response) return ctx;
  const db = c.get("db");
  const now = c.get("now")();
  const { link } = ctx;

  let mine: GuestMine | null = null;
  const g = await guestFromCookie(c, link.id);
  if (g) {
    const a = await guestAttempt(db, g.id, link.assignmentId);
    if (a?.status === "in_progress") {
      mine = { state: "in_progress", attemptId: a.id, deadlineAt: a.deadlineAt!.toISOString() };
    } else if (a?.status === "submitted") {
      mine = { state: "submitted", attemptId: a.id, maskedPhone: maskPhone(g.phone), submittedAt: a.submittedAt!.toISOString() };
    }
  }
  if (!mine) await db.update(guestLinks).set({ openCount: sql`${guestLinks.openCount} + 1` }).where(eq(guestLinks.id, link.id));

  const [settings, submitted] = await Promise.all([
    loadSettings(db, link.teacherId, c.get("config")),
    submittedCount(db, link.assignmentId),
  ]);
  const body: GuestLinkState = {
    link: {
      code: link.code,
      kind: link.kind as GuestLinkKind,
      status: linkStatus({ kind: link.kind as GuestLinkKind, lockedAt: link.lockedAt, expiresAt: link.expiresAt }, submitted, now),
      examTitle: ctx.examTitle,
      questionCount: ctx.questionCount,
      durationMinutes: ctx.durationMinutes,
      teacherName: ctx.teacherName,
      logoUrl: settings.logoUrl,
      consentText: consentText(ctx.teacherName),
      cta: settings.cta,
    },
    mine,
  };
  return c.json(body);
});

const CONTROL = /[\u0000-\u001f\u007f]/;
/** C1, zero-width, bidi override/isolate, BOM: vô hình, dùng để giả mạo tên trong danh sách của giáo viên. */
const SRC_RE = /^[A-Za-z0-9._-]{1,64}$/;

/** Chuỗi sau NFC + trim; `undefined` nếu sai kiểu, độ dài, hoặc có ký tự điều khiển. */
function cleanText(v: unknown, min: number, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  if (v.length > max * 4) return undefined; // chặn sớm chuỗi khổng lồ trước khi normalize
  const s = v.normalize("NFC").replace(INVISIBLE_RE, "").trim();
  const len = [...s].length;
  if (len < min || len > max || CONTROL.test(s)) return undefined;
  return s;
}

/** Trường tuỳ chọn: thiếu/null/rỗng -> null; sai -> undefined. */
function optionalText(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  const s = cleanText(v, 0, max);
  if (s === undefined) return undefined;
  return s === "" ? null : s;
}

type StartInput = { name: string; phone: string; grade: string | null; school: string | null; src: string | null };

function parseStart(body: unknown): StartInput | null {
  if (!isObject(body)) return null;
  const name = cleanText(body.name, 2, 80);
  const phone = typeof body.phone === "string" && body.phone.length <= 32 ? normalizePhone(body.phone) : null;
  const grade = optionalText(body.grade, 20);
  const school = optionalText(body.school, 120);
  if (name === undefined || !phone || grade === undefined || school === undefined) return null;
  const src = typeof body.src === "string" && SRC_RE.test(body.src) ? body.src : null;
  return { name, phone, grade, school, src };
}

type StartOutcome =
  | { kind: "created" | "resumed"; attemptId: string; token: string }
  | { kind: "submitted"; body: GuestAlreadySubmitted }
  | { kind: "gone"; error: "link_locked" | "link_expired" | "link_used" };

/**
 * Khách `(link, phone)` đã tồn tại: đã nộp thì 409; đang làm thì vào lại.
 * Request đã mang cookie hợp lệ của chính khách này (`presented`) thì giữ nguyên token; ngược lại xoay token mới và giữ token cũ
 * dùng được thêm 60 giây (hai lần start gần như đồng thời đều có cookie dùng được).
 */
async function existingOutcome(
  db: Db,
  g: GuestRow,
  assignmentId: string,
  presented: { token: string; hash: string } | null,
  now: Date,
): Promise<StartOutcome | null> {
  const a = await guestAttempt(db, g.id, assignmentId);
  if (!a) return null;
  if (a.status === "submitted") {
    return { kind: "submitted", body: { error: "already_submitted", maskedPhone: maskPhone(g.phone) } };
  }
  if (presented && presented.hash === g.resumeTokenHash) return { kind: "resumed", attemptId: a.id, token: presented.token };
  if (presented && prevTokenValid(g, presented.hash, now)) {
    await promotePrevToken(db, g, presented.hash); // còn trong cửa sổ: nâng lên hiện hành để không bị 401 ở lần sau
    return { kind: "resumed", attemptId: a.id, token: presented.token };
  }
  const token = randomToken(32);
  await db
    .update(guests)
    .set({ resumeTokenHash: await sha256Hex(token), prevResumeTokenHash: g.resumeTokenHash, prevResumeRotatedAt: now })
    .where(eq(guests.id, g.id));
  return { kind: "resumed", attemptId: a.id, token };
}

guestPublicRoutes.post("/:code/start", async (c) => {
  // Thứ tự: chặn dò mã -> tìm link -> tính lượt guestStart -> mới chốt lượt quá giờ (flood không tốn DB).
  const ctx = await resolveLink(c, { finalize: false });
  if (ctx instanceof Response) return ctx;
  const db = c.get("db");
  const now = c.get("now")();
  const rand = c.get("rand");
  const { link } = ctx;

  const startKey = await throttleKey(LIMITS.guestStart, clientIp(c));
  const wait = await consume(db, [{ key: startKey, limit: LIMITS.guestStart }], now);
  if (wait !== null) return tooMany(c, wait);
  await finalizeExpired(db, { assignmentId: link.assignmentId }, now);

  const body = await readJson(c);
  const input = parseStart(body);
  if (!input) return c.json({ error: "invalid_body" }, 400);
  const notHuman = await requireHuman(c, (body as { turnstileToken?: unknown }).turnstileToken);
  if (notHuman) return notHuman;
  // Cùng (link, SĐT) chỉ được gọi start 5 lần/giờ: chặn dùng start để dò xem SĐT đã làm link chưa hoặc chiếm lượt đang làm.
  const phoneWait = await consume(
    db,
    [{ key: await throttleKey(LIMITS.guestStartPhone, `${link.id}\n${input.phone}`), limit: LIMITS.guestStartPhone }],
    now,
  );
  if (phoneWait !== null) return tooMany(c, phoneWait);

  const cookieToken = guestCookieToken(c);
  const presented = cookieToken ? { token: cookieToken, hash: await sha256Hex(cookieToken) } : null;
  let outcome: StartOutcome;
  try {
    outcome = await db.transaction(async (txRaw) => {
      const tx = txRaw as unknown as Db;
      // Khoá theo link: hai request đồng thời của cùng link chạy lần lượt.
      const [l] = await tx.select().from(guestLinks).where(eq(guestLinks.id, link.id)).for("update");
      const [g] = await tx
        .select()
        .from(guests)
        .where(and(eq(guests.linkId, link.id), eq(guests.phone, input.phone)))
        .limit(1);
      if (g) {
        const o = await existingOutcome(tx, g, link.assignmentId, presented, now);
        if (o) return o;
      }

      const status = linkStatus(
        { kind: l!.kind as GuestLinkKind, lockedAt: l!.lockedAt, expiresAt: l!.expiresAt },
        await submittedCount(tx, link.assignmentId),
        now,
      );
      if (status === "locked") return { kind: "gone", error: "link_locked" } as const;
      if (status === "expired") return { kind: "gone", error: "link_expired" } as const;
      if (status === "used") return { kind: "gone", error: "link_used" } as const;
      if (l!.kind === "invite") {
        const [other] = await tx.select({ id: guests.id }).from(guests).where(eq(guests.linkId, link.id)).limit(1);
        if (other) return { kind: "gone", error: "link_used" } as const;
      }

      const token = randomToken(32);
      const [created] = await tx
        .insert(guests)
        .values({
          linkId: link.id,
          teacherId: link.teacherId,
          name: input.name,
          phone: input.phone,
          grade: input.grade,
          school: input.school,
          src: input.src,
          consentAt: now,
          consentText: consentText(ctx.teacherName),
          status: "new",
          resumeTokenHash: await sha256Hex(token),
          createdAt: now,
        })
        .returning({ id: guests.id });
      const [asg] = await tx.select().from(assignments).where(eq(assignments.id, link.assignmentId));
      const attemptId = await createAttempt(tx, asg!, { guestId: created!.id }, 1, now, rand);
      return { kind: "created", attemptId, token } as const;
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Request khác vừa tạo cùng (link, SĐT): trả như khách đã có.
    const [g] = await db
      .select()
      .from(guests)
      .where(and(eq(guests.linkId, link.id), eq(guests.phone, input.phone)))
      .limit(1);
    const o = g ? await existingOutcome(db, g, link.assignmentId, presented, now) : null;
    if (!o) throw e;
    outcome = o;
  }

  switch (outcome.kind) {
    case "submitted":
      return c.json(outcome.body, 409);
    case "gone":
      return c.json({ error: outcome.error }, 410);
    default: {
      setGuestCookie(c, link.code, outcome.token);
      const body: GuestStartResult = { attemptId: outcome.attemptId, resumed: outcome.kind === "resumed" };
      return c.json(body, outcome.kind === "created" ? 201 : 200);
    }
  }
});

type AttemptRow = typeof attempts.$inferSelect;

/**
 * Bước chung của bốn route làm bài: link hợp lệ + cookie đúng link, trả khách và lượt làm của họ.
 * Link khoá/hết hạn không chặn ở đây (lượt đang làm vẫn lưu/nộp được tới deadline + 30 giây).
 */
async function guestSession(
  c: Context<AppEnv>,
): Promise<{ ctx: LinkContext; guest: GuestRow; attempt: AttemptRow } | Response> {
  const ctx = await resolveLink(c);
  if (ctx instanceof Response) return ctx;
  const guest = await guestFromCookie(c, ctx.link.id);
  if (!guest) return c.json({ error: "guest_unauthorized" }, 401);
  // resolveLink chỉ chốt tối đa một lô theo assignment: lượt của chính khách này luôn được chốt riêng.
  await finalizeExpired(c.get("db"), { guestId: guest.id }, c.get("now")());
  const attempt = await guestAttempt(c.get("db"), guest.id, ctx.link.assignmentId);
  if (!attempt) return c.json({ error: "not_found" }, 404);
  return { ctx, guest, attempt };
}

guestPublicRoutes.get("/:code/attempt", async (c) => {
  const s = await guestSession(c);
  if (s instanceof Response) return s;
  return c.json(await buildAttemptView(c.get("db"), s.attempt, c.get("now")()));
});

guestPublicRoutes.put("/:code/answers", async (c) => {
  const s = await guestSession(c);
  if (s instanceof Response) return s;
  const now = c.get("now")();
  const r = await saveAnswers(c.get("db"), s.attempt, await readJson(c), now);
  if ("ok" in r) return c.json({ savedAt: r.savedAt, serverNow: now.toISOString() });
  if (r.error === "invalid_body") return c.json({ error: "invalid_body" }, 400);
  if (r.error === "attempt_closed") return c.json({ error: "attempt_closed", attemptId: s.attempt.id }, 409);
  return c.json({ error: "already_checked" }, 409);
});

guestPublicRoutes.post("/:code/submit", async (c) => {
  const s = await guestSession(c);
  if (s instanceof Response) return s;
  return c.json(await submitAttempt(c.get("db"), s.attempt, c.get("now")()));
});

guestPublicRoutes.get("/:code/result", async (c) => {
  const s = await guestSession(c);
  if (s instanceof Response) return s;
  try {
    const res = await buildGuestResult(c.get("db"), s.guest, s.ctx, c.get("config"), c.get("now")());
    if (!res) return c.json({ error: "not_found" }, 404);
    return c.json(res);
  } catch (e) {
    if (e instanceof Error && e.message === "not_submitted") return c.json({ error: "not_submitted" }, 409);
    throw e;
  }
});

/**
 * "Gọi lại tư vấn cho tôi". Luôn 204 (không lộ SĐT nào đã làm); khách nhận diện bằng cookie, không có thì bằng SĐT.
 * Chỉ đặt `wants_callback` khi đang `new`, không ghi đè trạng thái đã gọi.
 */
guestPublicRoutes.post("/:code/callback", async (c) => {
  const ctx = await resolveLink(c);
  if (ctx instanceof Response) return ctx;
  const db = c.get("db");
  const now = c.get("now")();
  const wait = await consume(db, [{ key: await throttleKey(LIMITS.guestCallback, clientIp(c)), limit: LIMITS.guestCallback }], now);
  if (wait !== null) return tooMany(c, wait);

  let g = await guestFromCookie(c, ctx.link.id);
  if (!g) {
    const body = await readJson(c);
    const raw = isObject(body) && typeof body.phone === "string" && body.phone.length <= 32 ? body.phone : null;
    const phone = raw ? normalizePhone(raw) : null;
    if (phone) {
      [g] = await db
        .select()
        .from(guests)
        .where(and(eq(guests.linkId, ctx.link.id), eq(guests.phone, phone)))
        .limit(1);
    }
  }
  if (g) {
    await db
      .update(guests)
      .set({
        callbackRequestedAt: sql`coalesce(${guests.callbackRequestedAt}, ${now.toISOString()}::timestamptz)`,
        status: sql`case when ${guests.status} = 'new' then 'wants_callback' else ${guests.status} end`,
      })
      .where(eq(guests.id, g.id));
  }
  return c.body(null, 204);
});
