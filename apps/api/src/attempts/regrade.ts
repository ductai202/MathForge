import { DEFAULT_TF_SCALE, gradeQuestion, isAutoGraded, type AnswerResponse } from "@ttc/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, exams, questionGroups, questions } from "../db/schema";
import { rowToQuestion } from "../exams/mapping";

const CHUNK = 500;

/**
 * Chấm lại câu `number` của đề `examId` ở mọi attempt đã nộp (mọi assignment dùng đề này):
 * cập nhật `attempt_answers.correct/points`, rồi tính lại `attempts.score` = tổng `points` (chỉ bài `submitted`; bài `awaiting_review` chưa có điểm).
 * Chỉ đọc các dòng của đúng một câu; chấm bằng JS vì cần `gradeQuestion`.
 * Trả số attempt có điểm câu này thay đổi. Attempt đang làm không bị đụng (sẽ chấm theo đáp án mới khi nộp).
 */
export async function regradeQuestion(db: Db, examId: string, number: number, _now: Date): Promise<number> {
  const [row] = await db
    .select({ q: questions, groupKey: questionGroups.key, tfScale: exams.tfScale })
    .from(questions)
    .innerJoin(exams, eq(exams.id, questions.examId))
    .leftJoin(questionGroups, eq(questionGroups.id, questions.groupId))
    .where(and(eq(questions.examId, examId), eq(questions.number, number)))
    .limit(1);
  if (!row) return 0;
  if (!isAutoGraded(row.q.type)) return 0; // câu tự luận chỉ chấm tay
  const q = rowToQuestion(row.q, row.groupKey ?? null);
  const tfScale = (row.tfScale as [number, number, number, number] | null) ?? DEFAULT_TF_SCALE;

  const cur = await db
    .select({
      attemptId: attemptAnswers.attemptId,
      response: attemptAnswers.response,
      correct: attemptAnswers.correct,
      points: attemptAnswers.points,
    })
    .from(attemptAnswers)
    .innerJoin(attempts, eq(attempts.id, attemptAnswers.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .where(and(eq(assignments.examId, examId), inArray(attempts.status, ["submitted", "awaiting_review"]), eq(attemptAnswers.questionNumber, number)));

  const changed: { id: string; correct: boolean; points: number }[] = [];
  for (const r of cur) {
    const g = gradeQuestion(q, (r.response ?? null) as AnswerResponse | null, tfScale);
    if (r.correct !== g.correct || Number(r.points ?? 0) !== g.points) changed.push({ id: r.attemptId, ...g });
  }
  if (!changed.length) return 0;

  await db.transaction(async (tx) => {
    for (let i = 0; i < changed.length; i += CHUNK) {
      const part = changed.slice(i, i + CHUNK);
      const vals = sql.join(
        part.map((c) => sql`(${c.id}::uuid, ${c.correct}::boolean, ${c.points}::numeric)`),
        sql`, `,
      );
      await tx.execute(sql`
        update attempt_answers aa set correct = v.correct, points = v.points
        from (values ${vals}) as v(attempt_id, correct, points)
        where aa.attempt_id = v.attempt_id and aa.question_number = ${number}`);
      // Bài đang chờ chấm chưa có điểm: tổng sẽ được tính khi giáo viên xác nhận câu tự luận cuối cùng.
      await tx
        .update(attempts)
        .set({
          score: sql`(select round(coalesce(sum(${attemptAnswers.points}), 0)::numeric, 6) from ${attemptAnswers} where ${attemptAnswers.attemptId} = ${attempts.id})`,
        })
        .where(
          and(
            eq(attempts.status, "submitted"),
            inArray(
              attempts.id,
              part.map((c) => c.id),
            ),
          ),
        );
    }
  });
  return changed.length;
}
