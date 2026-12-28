import type { QuestionRevision } from "@ttc/core";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attempts, questionRevisions, type questions } from "../db/schema";
import { rowToQuestion } from "./mapping";

export type QuestionRow = typeof questions.$inferSelect;
export type QuestionRevisionRow = typeof questionRevisions.$inferSelect;

/** Thay 6 cột nội dung từ bản cũ; các trường siêu dữ liệu (`tags`, `level`, `points`, `rubric`, `videoUrl`, `number`, `type`, `groupId`) giữ từ `questions`. */
export function applyRevision(q: QuestionRow, rev: QuestionRevisionRow): QuestionRow {
  return {
    ...q,
    content: rev.content,
    choices: rev.choices,
    statements: rev.statements,
    answer: rev.answer,
    accept: rev.accept,
    solution: rev.solution,
  };
}

/**
 * Phủ bản chụp phù hợp lên danh sách câu hỏi cho attempt ghim `revision`:
 * mỗi câu dùng dòng `question_revisions` có `last_revision` nhỏ nhất `>= revision`; không có thì giữ bản hiện tại.
 */
export async function overlayRevisions(db: Db, rows: QuestionRow[], revision: number): Promise<QuestionRow[]> {
  if (rows.length === 0) return rows;
  const revs = await db
    .select()
    .from(questionRevisions)
    .where(and(inArray(questionRevisions.questionId, rows.map((r) => r.id)), gte(questionRevisions.lastRevision, revision)))
    .orderBy(asc(questionRevisions.lastRevision));
  if (revs.length === 0) return rows;
  const firstByQ = new Map<string, QuestionRevisionRow>();
  for (const rev of revs) {
    if (!firstByQ.has(rev.questionId)) firstByQ.set(rev.questionId, rev);
  }
  return rows.map((q) => {
    const rev = firstByQ.get(q.id);
    return rev ? applyRevision(q, rev) : q;
  });
}

/** Liệt kê mọi bản cũ của câu hỏi (mới nhất trước), kèm số attempt ghim vào từng bản. */
export async function listQuestionRevisions(
  db: Db,
  examId: string,
  q: QuestionRow,
  groupKey: string | null,
): Promise<QuestionRevision[]> {
  const revs = await db
    .select()
    .from(questionRevisions)
    .where(eq(questionRevisions.questionId, q.id))
    .orderBy(asc(questionRevisions.lastRevision));
  if (revs.length === 0) return [];

  const attCounts = await db
    .select({ rev: attempts.examRevision, n: sql<number>`count(*)::int` })
    .from(attempts)
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .where(eq(assignments.examId, examId))
    .groupBy(attempts.examRevision);

  const items: QuestionRevision[] = revs.map((rev, i) => {
    const prev = i === 0 ? 0 : revs[i - 1]!.lastRevision;
    let count = 0;
    for (const a of attCounts) {
      if (a.rev > prev && a.rev <= rev.lastRevision) count += a.n;
    }
    return {
      lastRevision: rev.lastRevision,
      replacedAt: rev.replacedAt.toISOString(),
      replacedBy: rev.replacedBy ?? null,
      attempts: count,
      question: rowToQuestion(applyRevision(q, rev), groupKey),
    };
  });
  return items.reverse();
}
