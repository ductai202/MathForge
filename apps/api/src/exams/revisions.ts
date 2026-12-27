import { and, asc, gte, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { questionRevisions, type questions } from "../db/schema";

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
