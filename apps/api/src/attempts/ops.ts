/**
 * Thao tác attempt dùng chung cho học sinh (route P2) và khách (link khách P3):
 * tạo lượt làm, lưu câu trả lời, nộp bài. Route chỉ lo xác thực/quyền rồi gọi các hàm này.
 */
import { ESSAY_TEXT_MAX } from "@ttc/core";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { examMaxScores } from "../assignments/access";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, exams, questionGroups, questions } from "../db/schema";
import { isObject } from "../util";
import { finalizeAttempt, isExpired } from "./finalize";
import { buildChoiceOrders, buildQuestionOrder } from "./shuffle";
import type { AttemptRow } from "./view";

export type AssignmentRow = typeof assignments.$inferSelect;
export type AttemptOwner = { studentId: string } | { guestId: string };

/** Bộ lọc assignment của học sinh (loại assignment ẩn của link khách). */
export const studentAudience: SQL = eq(assignments.audience, "students");

const MAX_BATCH = 200;
const MAX_TEXT = 200;

/** Response hợp lệ theo loại câu (hoặc null = xoá câu trả lời). */
export function validResponse(type: string, r: unknown): boolean {
  if (r === null) return true;
  if (!isObject(r)) return false;
  const keys = Object.keys(r);
  if (keys.length !== 1) return false;
  switch (type) {
    case "mcq":
      return keys[0] === "choice" && ["A", "B", "C", "D"].includes(r.choice as string);
    case "true_false":
      return (
        keys[0] === "tf" &&
        Array.isArray(r.tf) &&
        r.tf.length === 4 &&
        r.tf.every((v) => v === null || typeof v === "boolean")
      );
    case "short_answer":
      return keys[0] === "text" && typeof r.text === "string" && r.text.length <= MAX_TEXT;
    case "essay":
      return keys[0] === "essay" && typeof r.essay === "string" && r.essay.length <= ESSAY_TEXT_MAX;
    default:
      return false;
  }
}

/** So sánh hai response đã qua `validResponse` (khoá duy nhất nên JSON ổn định). */
const sameResponse = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Tạo attempt `in_progress` cho `owner` trên `asg`: dựng thứ tự câu, thứ tự lựa chọn, `deadlineAt`, `maxScore`.
 * Lỗi unique (hai request bắt đầu đồng thời) ném nguyên cho bên gọi xử lý.
 */
export async function createAttempt(
  db: Db,
  asg: AssignmentRow,
  owner: AttemptOwner,
  attemptNo: number,
  now: Date,
  rand: () => number,
): Promise<string> {
  // Đọc phiên bản đề TRƯỚC khi đọc câu hỏi: nếu đề bị sửa ngay sau đó, attempt vẫn đọc đúng bản cũ qua lịch sử.
  const [ex] = await db.select({ revision: exams.revision }).from(exams).where(eq(exams.id, asg.examId)).limit(1);
  const examRevision = ex?.revision ?? 1;
  const [qs, groups, maxes] = await Promise.all([
    db.select({ number: questions.number, type: questions.type, groupId: questions.groupId }).from(questions).where(eq(questions.examId, asg.examId)),
    db.select({ id: questionGroups.id, key: questionGroups.key }).from(questionGroups).where(eq(questionGroups.examId, asg.examId)),
    examMaxScores(db, [asg.examId]),
  ]);
  const groupKey = new Map(groups.map((g) => [g.id, g.key]));
  const questionOrder = buildQuestionOrder(
    qs.map((q) => ({ number: q.number, type: q.type, groupKey: q.groupId ? (groupKey.get(q.groupId) ?? null) : null })),
    asg.shuffleQuestions,
    rand,
  );
  const choiceOrders = buildChoiceOrders(
    qs.filter((q) => q.type === "mcq").map((q) => q.number).sort((a, b) => a - b),
    asg.shuffleChoices,
    rand,
  );
  // Test: min(bắt đầu + thời lượng, hạn nộp). Ôn tập: đóng đúng hạn nộp (null nếu không có hạn).
  let deadlineAt: Date | null = asg.dueAt ?? null;
  if (asg.mode === "test" && asg.durationMinutes != null) {
    const byDuration = new Date(now.getTime() + asg.durationMinutes * 60_000);
    deadlineAt = asg.dueAt && asg.dueAt < byDuration ? asg.dueAt : byDuration;
  }
  const [row] = await db
    .insert(attempts)
    .values({
      assignmentId: asg.id,
      studentId: "studentId" in owner ? owner.studentId : null,
      guestId: "guestId" in owner ? owner.guestId : null,
      attemptNo,
      status: "in_progress",
      startedAt: now,
      deadlineAt,
      questionOrder,
      choiceOrders,
      maxScore: maxes.get(asg.examId) ?? 0,
      examRevision,
    })
    .returning({ id: attempts.id });
  return row!.id;
}

type Entry = { number: number; response?: unknown; flagged?: boolean };

export type SaveResult = { ok: true; savedAt: string } | { error: "invalid_body" | "attempt_closed" | "already_checked" };

/**
 * Lưu một lô câu trả lời/cờ. Gộp theo số câu (phần tử sau ghi đè theo từng khoá), khoá dòng attempt,
 * ở chế độ ôn tập không cho đổi câu đã kiểm tra, quá `deadline + 30 giây` thì chốt `autoSubmitted`.
 */
export async function saveAnswers(db: Db, a: AttemptRow, body: unknown, now: Date): Promise<SaveResult> {
  const bad = { error: "invalid_body" } as const;
  const list = isObject(body) ? body.answers : undefined;
  if (!Array.isArray(list) || list.length > MAX_BATCH) return bad;
  const qRows = await db
    .select({ number: questions.number, type: questions.type })
    .from(questions)
    .innerJoin(assignments, eq(assignments.examId, questions.examId))
    .where(eq(assignments.id, a.assignmentId));
  const typeOf = new Map(qRows.map((q) => [q.number, q.type]));

  const merged = new Map<number, Entry>();
  for (const e of list) {
    if (!isObject(e) || typeof e.number !== "number" || !typeOf.has(e.number)) return bad;
    const cur: Entry = merged.get(e.number) ?? { number: e.number };
    if ("response" in e) {
      if (!validResponse(typeOf.get(e.number)!, e.response)) return bad;
      cur.response = e.response;
    }
    if ("flagged" in e) {
      if (typeof e.flagged !== "boolean") return bad;
      cur.flagged = e.flagged;
    }
    merged.set(e.number, cur);
  }
  const entries = [...merged.values()].filter((e) => "response" in e || "flagged" in e);

  const outcome = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(attempts).where(eq(attempts.id, a.id)).for("update");
    if (!cur || cur.status !== "in_progress") return "closed" as const;
    if (isExpired(cur.deadlineAt, now)) return "expired" as const;
    if (!entries.length) return "ok" as const;

    const [asg] = await tx.select({ mode: assignments.mode }).from(assignments).where(eq(assignments.id, cur.assignmentId));
    if (asg!.mode === "practice") {
      const withResp = entries.filter((e) => "response" in e).map((e) => e.number);
      if (withResp.length) {
        const existing = await tx
          .select()
          .from(attemptAnswers)
          .where(and(eq(attemptAnswers.attemptId, cur.id), inArray(attemptAnswers.questionNumber, withResp)));
        const resp = new Map(entries.map((e) => [e.number, e.response]));
        for (const r of existing) {
          if (r.checkedAt && !sameResponse(r.response, resp.get(r.questionNumber))) return "already_checked" as const;
        }
      }
    }

    const both = entries.filter((e) => "response" in e && "flagged" in e);
    const respOnly = entries.filter((e) => "response" in e && !("flagged" in e));
    const flagOnly = entries.filter((e) => !("response" in e) && "flagged" in e);
    const values = (es: Entry[]) =>
      es.map((e) => ({
        attemptId: cur.id,
        questionNumber: e.number,
        response: (e.response ?? null) as never,
        flagged: e.flagged ?? false,
        updatedAt: now,
      }));
    const target = [attemptAnswers.attemptId, attemptAnswers.questionNumber];
    const upd = { updatedAt: sql`excluded.updated_at` };
    if (both.length) {
      await tx.insert(attemptAnswers).values(values(both)).onConflictDoUpdate({
        target,
        set: { ...upd, response: sql`excluded.response`, flagged: sql`excluded.flagged` },
      });
    }
    if (respOnly.length) {
      await tx.insert(attemptAnswers).values(values(respOnly)).onConflictDoUpdate({
        target,
        set: { ...upd, response: sql`excluded.response` },
      });
    }
    if (flagOnly.length) {
      await tx.insert(attemptAnswers).values(values(flagOnly)).onConflictDoUpdate({
        target,
        set: { ...upd, flagged: sql`excluded.flagged` },
      });
    }
    return "ok" as const;
  });

  if (outcome === "expired") await finalizeAttempt(db, a.id, now, true);
  if (outcome === "closed" || outcome === "expired") return { error: "attempt_closed" };
  if (outcome === "already_checked") return { error: "already_checked" };
  return { ok: true, savedAt: now.toISOString() };
}

/** Nộp bài (idempotent). Quá `deadline + 30 giây` thì chốt như tự nộp. Có câu tự luận chưa chấm thì `awaiting_review`, `score = null`. */
export async function submitAttempt(
  db: Db,
  a: AttemptRow,
  now: Date,
): Promise<{ attemptId: string; status: "submitted" | "awaiting_review"; score: number | null; maxScore: number; autoSubmitted: boolean }> {
  if (a.status === "in_progress") await finalizeAttempt(db, a.id, now, isExpired(a.deadlineAt, now));
  const [done] = await db.select().from(attempts).where(eq(attempts.id, a.id));
  const awaiting = done!.status === "awaiting_review";
  return {
    attemptId: done!.id,
    status: awaiting ? "awaiting_review" : "submitted",
    score: awaiting ? null : (done!.score ?? 0),
    maxScore: done!.maxScore,
    autoSubmitted: done!.autoSubmitted,
  };
}
