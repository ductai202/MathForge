import { DEFAULT_TF_SCALE, gradeQuestion, type AnswerResponse } from "@ttc/core";
import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, exams } from "../db/schema";
import { rowToQuestion } from "../exams/mapping";
import { loadExamQuestions } from "./view";

/** Máy chủ còn nhận lưu và nộp tới `deadline_at + 30 giây`. */
export const GRACE_MS = 30_000;

export const isExpired = (deadlineAt: Date | null, now: Date): boolean =>
  deadlineAt != null && now.getTime() > deadlineAt.getTime() + GRACE_MS;

/**
 * Chấm và chốt một attempt (idempotent: đã nộp thì trả điểm cũ).
 * Câu chưa trả lời cũng có dòng với `correct = false`, `points = 0`.
 * `submittedAt` = `deadlineAt` khi `auto`, ngược lại = `now`.
 */
export async function finalizeAttempt(
  db: Db,
  attemptId: string,
  now: Date,
  auto: boolean,
): Promise<{ score: number; maxScore: number }> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(attempts).where(eq(attempts.id, attemptId)).for("update");
    if (!a) throw new Error(`attempt ${attemptId} not found`);
    if (a.status === "submitted") return { score: a.score ?? 0, maxScore: a.maxScore };

    const [asg] = await tx
      .select({ examId: assignments.examId, tfScale: exams.tfScale })
      .from(assignments)
      .innerJoin(exams, eq(exams.id, assignments.examId))
      .where(eq(assignments.id, a.assignmentId))
      .limit(1);
    const tfScale = (asg!.tfScale as [number, number, number, number] | null) ?? DEFAULT_TF_SCALE;
    const { questions: qs, groupKeys } = await loadExamQuestions(tx as unknown as Db, asg!.examId);
    const saved = await tx.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, a.id));
    const resp = new Map(saved.map((r) => [r.questionNumber, (r.response ?? null) as AnswerResponse | null]));

    let score = 0;
    const rows = qs.map((q) => {
      const g = gradeQuestion(rowToQuestion(q, q.groupId ? (groupKeys.get(q.groupId) ?? null) : null), resp.get(q.number) ?? null, tfScale);
      score += g.points;
      return { attemptId: a.id, questionNumber: q.number, correct: g.correct, points: g.points, updatedAt: now };
    });
    score = Math.round(score * 1e6) / 1e6;
    if (rows.length) {
      await tx
        .insert(attemptAnswers)
        .values(rows)
        .onConflictDoUpdate({
          target: [attemptAnswers.attemptId, attemptAnswers.questionNumber],
          set: { correct: sql`excluded.correct`, points: sql`excluded.points` },
        });
    }
    const autoSubmit = auto && a.deadlineAt != null;
    await tx
      .update(attempts)
      .set({ status: "submitted", score, autoSubmitted: autoSubmit, submittedAt: autoSubmit ? a.deadlineAt : now })
      .where(eq(attempts.id, a.id));
    return { score, maxScore: a.maxScore };
  });
}

/** Chốt mọi attempt `in_progress` có `deadlineAt + 30 giây < now`. Trả số attempt đã chốt. */
export async function finalizeExpired(
  db: Db,
  filter: { studentId?: string; guestId?: string; assignmentId?: string; teacherId?: string },
  now: Date,
): Promise<number> {
  const conds: SQL[] = [
    eq(attempts.status, "in_progress"),
    isNotNull(attempts.deadlineAt),
    sql`${attempts.deadlineAt} < ${new Date(now.getTime() - GRACE_MS).toISOString()}::timestamptz`,
  ];
  if (filter.studentId) conds.push(eq(attempts.studentId, filter.studentId));
  if (filter.guestId) conds.push(eq(attempts.guestId, filter.guestId));
  if (filter.assignmentId) conds.push(eq(attempts.assignmentId, filter.assignmentId));
  if (filter.teacherId) {
    conds.push(sql`${attempts.assignmentId} in (select ${assignments.id} from ${assignments} where ${assignments.teacherId} = ${filter.teacherId})`);
  }
  const due = await db.select({ id: attempts.id }).from(attempts).where(and(...conds));
  for (const d of due) await finalizeAttempt(db, d.id, now, true);
  return due.length;
}
