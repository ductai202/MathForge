import { DEFAULT_TF_SCALE, gradeQuestion, isAutoGraded, type AnswerResponse } from "@ttc/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, exams, questionGroups, questionRevisions, questions } from "../db/schema";
import { rowToQuestion } from "../exams/mapping";
import { applyRevision } from "../exams/revisions";
import { sameJson } from "../util";

const CHUNK = 500;

/**
 * Chấm lại câu `number` của đề `examId` ở mọi attempt đã nộp (mọi assignment dùng đề này):
 * mỗi attempt được chấm theo khoá của phiên bản đề (`exam_revision`) nó đã ghim.
 * `skipped`: số bài `submitted`/`awaiting_review` có `answer`/`accept` bản ghim khác bản hiện tại.
 * Trả `{ regraded, skipped }`. Attempt đang làm không bị đụng.
 */
/** Thực thi chấm lại trong transaction sẵn có của caller (hoặc từ `regradeQuestion`). */
export async function regradeQuestionInTx(tx: Db, examId: string, number: number): Promise<{ regraded: number; skipped: number }> {
  const [row] = await tx
    .select({ q: questions, groupKey: questionGroups.key, tfScale: exams.tfScale })
    .from(questions)
    .innerJoin(exams, eq(exams.id, questions.examId))
    .leftJoin(questionGroups, eq(questionGroups.id, questions.groupId))
    .where(and(eq(questions.examId, examId), eq(questions.number, number)))
    .limit(1);
  if (!row) return { regraded: 0, skipped: 0 };
  if (!isAutoGraded(row.q.type)) return { regraded: 0, skipped: 0 }; // câu tự luận chỉ chấm tay
  const tfScale = (row.tfScale as [number, number, number, number] | null) ?? DEFAULT_TF_SCALE;

  const revs = await tx
    .select()
    .from(questionRevisions)
    .where(eq(questionRevisions.questionId, row.q.id))
    .orderBy(asc(questionRevisions.lastRevision));

  const cur = await tx
    .select({
      attemptId: attemptAnswers.attemptId,
      response: attemptAnswers.response,
      correct: attemptAnswers.correct,
      points: attemptAnswers.points,
      examRevision: attempts.examRevision,
    })
    .from(attemptAnswers)
    .innerJoin(attempts, eq(attempts.id, attemptAnswers.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .where(and(eq(assignments.examId, examId), inArray(attempts.status, ["submitted", "awaiting_review"]), eq(attemptAnswers.questionNumber, number)));

  const changed: { id: string; correct: boolean; points: number }[] = [];
  let skipped = 0;
  const cache = new Map<number, { q: ReturnType<typeof rowToQuestion>; differs: boolean }>();
  const forRev = (rev: number) => {
    let hit = cache.get(rev);
    if (!hit) {
      const found = revs.find((x) => x.lastRevision >= rev);
      const pr = found ? applyRevision(row.q, found) : row.q;
      const differs = !sameJson(pr.answer, row.q.answer) || !sameJson(pr.accept, row.q.accept);
      hit = { q: rowToQuestion(pr, row.groupKey ?? null), differs };
      cache.set(rev, hit);
    }
    return hit;
  };

  for (const r of cur) {
    const { q, differs } = forRev(r.examRevision);
    if (differs) skipped++;
    const g = gradeQuestion(q, (r.response ?? null) as AnswerResponse | null, tfScale);
    if (r.correct !== g.correct || Number(r.points ?? 0) !== g.points) changed.push({ id: r.attemptId, ...g });
  }
  if (!changed.length) return { regraded: 0, skipped };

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
  return { regraded: changed.length, skipped };
}

export async function regradeQuestion(db: Db, examId: string, number: number): Promise<{ regraded: number; skipped: number }> {
  return db.transaction((tx) => regradeQuestionInTx(tx as unknown as Db, examId, number));
}
