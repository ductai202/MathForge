import { DEFAULT_TF_SCALE, gradeQuestion, isAutoGraded, isBlank, type AnswerResponse } from "@ttc/core";
import { and, asc, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, essayImages, essayReviews, exams } from "../db/schema";
import { rowToQuestion } from "../exams/mapping";
import { loadExamQuestions } from "./view";

/** Máy chủ còn nhận lưu và nộp tới `deadline_at + 30 giây`. */
export const GRACE_MS = 30_000;

export const isExpired = (deadlineAt: Date | null, now: Date): boolean =>
  deadlineAt != null && now.getTime() > deadlineAt.getTime() + GRACE_MS;

export type FinalizeResult = { score: number | null; maxScore: number; status: "submitted" | "awaiting_review" };

/**
 * Chấm và chốt một attempt (idempotent: đã nộp hoặc đang chờ chấm thì trả kết quả cũ).
 * Câu máy chấm: như cũ, câu chưa trả lời có dòng `correct = false`, `points = 0`.
 * Câu tự luận: `points = null` và một dòng `essay_reviews` `pending` (có chữ hoặc ảnh); câu bỏ trống hoàn toàn tự xác nhận 0 điểm.
 * Còn review `pending` thì `status = 'awaiting_review'`, `score = null`; hết thì `submitted` kèm tổng điểm.
 * `submittedAt` = `deadlineAt` khi `auto`, ngược lại = `now`.
 */
export async function finalizeAttempt(db: Db, attemptId: string, now: Date, auto: boolean): Promise<FinalizeResult> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(attempts).where(eq(attempts.id, attemptId)).for("update");
    if (!a) throw new Error(`attempt ${attemptId} not found`);
    if (a.status !== "in_progress") {
      return { score: a.score ?? null, maxScore: a.maxScore, status: a.status as FinalizeResult["status"] };
    }

    const [asg] = await tx
      .select({ examId: assignments.examId, tfScale: exams.tfScale })
      .from(assignments)
      .innerJoin(exams, eq(exams.id, assignments.examId))
      .where(eq(assignments.id, a.assignmentId))
      .limit(1);
    const tfScale = (asg!.tfScale as [number, number, number, number] | null) ?? DEFAULT_TF_SCALE;
    const { questions: qs, groupKeys } = await loadExamQuestions(tx as unknown as Db, asg!.examId, a.examRevision);
    const saved = await tx.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, a.id));
    const resp = new Map(saved.map((r) => [r.questionNumber, (r.response ?? null) as AnswerResponse | null]));
    const imgCount = new Map(
      (
        await tx
          .select({ n: essayImages.questionNumber, c: sql<number>`count(*)::int` })
          .from(essayImages)
          .where(eq(essayImages.attemptId, a.id))
          .groupBy(essayImages.questionNumber)
      ).map((r) => [r.n, r.c]),
    );

    let score = 0;
    let pending = 0;
    const reviews: (typeof essayReviews.$inferInsert)[] = [];
    const rows = qs.map((q) => {
      if (!isAutoGraded(q.type)) {
        const answered = !isBlank(resp.get(q.number) ?? null) || (imgCount.get(q.number) ?? 0) > 0;
        if (answered) {
          pending++;
          reviews.push({ attemptId: a.id, questionNumber: q.number, status: "pending", createdAt: now });
          return { attemptId: a.id, questionNumber: q.number, correct: null as boolean | null, points: null as number | null, updatedAt: now };
        }
        const steps = ((q.rubric as { points: number }[] | null) ?? []).map(() => 0);
        reviews.push({ attemptId: a.id, questionNumber: q.number, status: "confirmed", steps, points: 0, comment: null, confirmedBy: null, confirmedAt: now, createdAt: now });
        return { attemptId: a.id, questionNumber: q.number, correct: false as boolean | null, points: 0 as number | null, updatedAt: now };
      }
      const g = gradeQuestion(rowToQuestion(q, q.groupId ? (groupKeys.get(q.groupId) ?? null) : null), resp.get(q.number) ?? null, tfScale);
      score += g.points;
      return { attemptId: a.id, questionNumber: q.number, correct: g.correct as boolean | null, points: g.points as number | null, updatedAt: now };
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
    if (reviews.length) await tx.insert(essayReviews).values(reviews).onConflictDoNothing();
    const autoSubmit = auto && a.deadlineAt != null;
    const status: FinalizeResult["status"] = pending > 0 ? "awaiting_review" : "submitted";
    await tx
      .update(attempts)
      .set({ status, score: pending > 0 ? null : score, autoSubmitted: autoSubmit, submittedAt: autoSubmit ? a.deadlineAt : now })
      .where(eq(attempts.id, a.id));
    return { score: pending > 0 ? null : score, maxScore: a.maxScore, status };
  });
}

/** Mỗi lần gọi chốt tối đa chừng này lượt (theo hạn cũ nhất trước) cho các lệnh quét theo giáo viên / assignment. */
export const FINALIZE_BATCH = 25;

/**
 * Chốt các attempt `in_progress` có `deadlineAt + 30 giây < now`, hạn cũ nhất trước. Trả số attempt đã chốt.
 * Lệnh quét rộng (theo giáo viên hoặc assignment) bị chặn ở `limit` (mặc định 25) để một request đọc của giáo viên
 * không phải chốt hàng trăm bài một lúc; phần còn lại do các lần gọi sau (hoặc cron) chốt tiếp.
 * Lọc theo một học sinh / một khách thì không giới hạn (chỉ vài lượt, và người đó cần thấy kết quả ngay).
 */
export async function finalizeExpired(
  db: Db,
  filter: { studentId?: string; guestId?: string; assignmentId?: string; teacherId?: string },
  now: Date,
  limit: number | null = filter.studentId || filter.guestId ? null : FINALIZE_BATCH,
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
  const q = db.select({ id: attempts.id }).from(attempts).where(and(...conds)).orderBy(asc(attempts.deadlineAt), asc(attempts.id));
  const due = limit === null ? await q : await q.limit(limit);
  for (const d of due) await finalizeAttempt(db, d.id, now, true);
  return due.length;
}

/** Trần cứng số lượt chốt trong một lần đọc báo cáo của một assignment. */
export const FINALIZE_REPORT_MAX = 500;

/**
 * Cho báo cáo của MỘT assignment (bảng điểm, xuất file, thống kê câu hỏi): chốt hết các lượt quá hạn của assignment đó,
 * từng đợt 25 lượt cho tới khi hết hoặc chạm trần 500, để file xuất không thiếu điểm. Lệnh quét rộng theo giáo viên vẫn chỉ 25.
 */
export async function finalizeAssignmentExpired(db: Db, assignmentId: string, now: Date): Promise<number> {
  let total = 0;
  while (total < FINALIZE_REPORT_MAX) {
    const n = await finalizeExpired(db, { assignmentId }, now, FINALIZE_BATCH);
    total += n;
    if (n < FINALIZE_BATCH) break;
  }
  return total;
}
