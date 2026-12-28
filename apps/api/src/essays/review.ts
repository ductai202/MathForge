import {
  ESSAY_COMMENT_MAX, isQuarter, type AiErrorCode, type AiProvider, type AiStatus, type AiStep, type Block, type EssayQueue,
  type EssayRef, type EssayReviewView, type RubricStep,
} from "@ttc/core";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, essayReviews, exams, questionGroups, questions, users } from "../db/schema";
import { overlayRevisions } from "../exams/revisions";
import { isObject, isUuid } from "../util";
import { essayImagesOf } from "./images";

const POSITION_WINDOW = 500;

/** Review của giáo viên này (mọi audience trừ link khách) thuộc `status`. */
function ownReviews(teacherId: string): SQL {
  return and(eq(assignments.teacherId, teacherId), sql`${assignments.audience} <> 'guests'`)!;
}

const orderQueue = [desc(attempts.submittedAt), asc(attempts.id), asc(essayReviews.questionNumber)] as const;

function encodeCursor(submittedAt: Date, attemptId: string, number: number): string {
  return btoa(`${submittedAt.toISOString()}|${attemptId}|${number}`).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeCursor(cursor: string): { at: string; id: string; n: number } | null {
  try {
    const raw = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    const [at, id, n] = raw.split("|");
    if (!at || !id || !n || !isUuid(id) || !/^\d{1,6}$/.test(n) || Number.isNaN(Date.parse(at))) return null;
    return { at: new Date(at).toISOString(), id, n: Number(n) };
  } catch {
    return null;
  }
}

export async function essayQueue(
  db: Db,
  teacherId: string,
  q: { status: "pending" | "confirmed"; classId: string | null; cursor: string | null },
  limit = 50,
): Promise<EssayQueue> {
  const conds: SQL[] = [ownReviews(teacherId), eq(essayReviews.status, q.status)];
  if (q.classId) {
    if (!isUuid(q.classId)) return { pendingTotal: await pendingTotal(db, teacherId), rows: [], nextCursor: null };
    conds.push(sql`exists (select 1 from class_members cm join classes cl on cl.id = cm.class_id
      where cm.user_id = ${attempts.studentId} and cm.class_id = ${q.classId} and cm.status = 'active' and cl.teacher_id = ${teacherId})`);
  }
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    if (c) {
      conds.push(sql`(${attempts.submittedAt} < ${c.at}::timestamptz or (${attempts.submittedAt} = ${c.at}::timestamptz
        and (${attempts.id} > ${c.id}::uuid or (${attempts.id} = ${c.id}::uuid and ${essayReviews.questionNumber} > ${c.n}))))`);
    }
  }
  const rows = await db
    .select({
      attemptId: attempts.id,
      number: essayReviews.questionNumber,
      studentName: users.displayName,
      className: sql<string | null>`(select cl.name from class_members cm join classes cl on cl.id = cm.class_id
        where cm.user_id = ${attempts.studentId} and cm.status = 'active' and cl.teacher_id = ${teacherId} order by cl.name limit 1)`,
      examTitle: exams.title,
      submittedAt: attempts.submittedAt,
      status: essayReviews.status,
      ai: essayReviews.aiStatus,
      points: essayReviews.points,
      maxPoints: questions.points,
    })
    .from(essayReviews)
    .innerJoin(attempts, eq(attempts.id, essayReviews.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .innerJoin(users, eq(users.id, attempts.studentId))
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .innerJoin(questions, and(eq(questions.examId, assignments.examId), eq(questions.number, essayReviews.questionNumber)))
    .where(and(...conds))
    .orderBy(...orderQueue)
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    pendingTotal: await pendingTotal(db, teacherId),
    rows: page.map((r) => ({
      attemptId: r.attemptId,
      number: r.number,
      studentName: r.studentName,
      className: r.className,
      examTitle: r.examTitle,
      submittedAt: r.submittedAt!.toISOString(),
      status: r.status as "pending" | "confirmed",
      ai: r.ai as AiStatus,
      points: r.points == null ? null : Number(r.points),
      maxPoints: Number(r.maxPoints),
    })),
    nextCursor: rows.length > limit && last ? encodeCursor(last.submittedAt!, last.attemptId, last.number) : null,
  };
}

async function pendingTotal(db: Db, teacherId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(essayReviews)
    .innerJoin(attempts, eq(attempts.id, essayReviews.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .where(and(ownReviews(teacherId), eq(essayReviews.status, "pending")));
  return r!.n;
}

/** Chi tiết một câu tự luận cần chấm; null nếu không phải của giáo viên này. */
export async function essayReview(db: Db, teacherId: string, ref: EssayRef, ai: { available: boolean }): Promise<EssayReviewView | null> {
  if (!isUuid(ref.attemptId) || !Number.isInteger(ref.number)) return null;
  const [r] = await db
    .select({
      rv: essayReviews,
      studentName: users.displayName,
      className: sql<string | null>`(select cl.name from class_members cm join classes cl on cl.id = cm.class_id
        where cm.user_id = ${attempts.studentId} and cm.status = 'active' and cl.teacher_id = ${teacherId} order by cl.name limit 1)`,
      examTitle: exams.title,
      submittedAt: attempts.submittedAt,
      examRevision: attempts.examRevision,
      q: questions,
      groupContent: questionGroups.content,
    })
    .from(essayReviews)
    .innerJoin(attempts, eq(attempts.id, essayReviews.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .innerJoin(users, eq(users.id, attempts.studentId))
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .innerJoin(questions, and(eq(questions.examId, assignments.examId), eq(questions.number, essayReviews.questionNumber)))
    .leftJoin(questionGroups, eq(questionGroups.id, questions.groupId))
    .where(and(ownReviews(teacherId), eq(essayReviews.attemptId, ref.attemptId), eq(essayReviews.questionNumber, ref.number)))
    .limit(1);
  if (!r || r.submittedAt == null) return null;

  const [[q], list, imgs, [saved]] = await Promise.all([
    overlayRevisions(db, [r.q], r.examRevision),
    db
      .select({ attemptId: attempts.id, number: essayReviews.questionNumber })
      .from(essayReviews)
      .innerJoin(attempts, eq(attempts.id, essayReviews.attemptId))
      .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
      .where(and(ownReviews(teacherId), eq(essayReviews.status, r.rv.status)))
      .orderBy(...orderQueue)
      .limit(POSITION_WINDOW),
    essayImagesOf(db, ref.attemptId),
    db
      .select({ response: attemptAnswers.response })
      .from(attemptAnswers)
      .where(and(eq(attemptAnswers.attemptId, ref.attemptId), eq(attemptAnswers.questionNumber, ref.number)))
      .limit(1),
  ]);
  const idx = list.findIndex((x) => x.attemptId === ref.attemptId && x.number === ref.number);
  const at = (i: number): EssayRef | null => (i >= 0 && i < list.length ? { attemptId: list[i]!.attemptId, number: list[i]!.number } : null);
  const resp = saved?.response as { essay?: unknown } | null | undefined;
  const v = r.rv;
  return {
    ref,
    studentName: r.studentName,
    className: r.className,
    examTitle: r.examTitle,
    submittedAt: r.submittedAt.toISOString(),
    position: { index: idx >= 0 ? idx + 1 : list.length, total: list.length, prev: idx >= 0 ? at(idx - 1) : null, next: idx >= 0 ? at(idx + 1) : null },
    question: {
      content: q!.content as Block[],
      groupContent: r.groupContent == null ? null : (r.groupContent as Block[]),
      rubric: (q!.rubric as RubricStep[] | null) ?? [],
      maxPoints: Number(q!.points),
      solution: q!.solution == null ? null : (q!.solution as Block[]),
    },
    answer: { text: typeof resp?.essay === "string" ? resp.essay : "", images: imgs.get(ref.number) ?? [] },
    review: {
      status: v.status as "pending" | "confirmed",
      steps: (v.steps as number[] | null) ?? null,
      points: v.points == null ? null : Number(v.points),
      comment: v.comment,
      confirmedAt: v.confirmedAt ? v.confirmedAt.toISOString() : null,
    },
    ai: {
      status: v.aiStatus as AiStatus,
      provider: v.aiProvider as AiProvider | null,
      model: v.aiModel,
      steps: (v.aiSteps as AiStep[] | null) ?? null,
      note: v.aiNote,
      error: v.aiErrorCode ? { code: v.aiErrorCode as AiErrorCode, message: v.aiErrorMessage ?? "" } : null,
      finishedAt: v.aiFinishedAt ? v.aiFinishedAt.toISOString() : null,
    },
    aiAvailable: ai.available,
  };
}

const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export type ConfirmResult =
  | { ok: true; attemptStatus: "submitted" | "awaiting_review"; score: number | null }
  | { error: "not_found" | "invalid_body" | "attempt_open" };

/** Giáo viên chốt điểm từng bước của một câu tự luận; hết câu chờ thì bài thành `submitted` kèm điểm. */
export async function confirmEssay(db: Db, teacherId: string, ref: EssayRef, body: unknown, now: Date): Promise<ConfirmResult> {
  if (!isUuid(ref.attemptId) || !Number.isInteger(ref.number)) return { error: "not_found" };
  const [own] = await db
    .select({ rubric: questions.rubric, max: questions.points })
    .from(essayReviews)
    .innerJoin(attempts, eq(attempts.id, essayReviews.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .innerJoin(questions, and(eq(questions.examId, assignments.examId), eq(questions.number, essayReviews.questionNumber)))
    .where(and(ownReviews(teacherId), eq(essayReviews.attemptId, ref.attemptId), eq(essayReviews.questionNumber, ref.number)))
    .limit(1);
  if (!own) return { error: "not_found" };
  const rubric = (own.rubric as RubricStep[] | null) ?? [];

  if (!isObject(body) || !Array.isArray(body.steps) || body.steps.length !== rubric.length) return { error: "invalid_body" };
  const steps: number[] = [];
  for (let i = 0; i < rubric.length; i++) {
    const s = body.steps[i];
    if (typeof s !== "number" || !isQuarter(s) || s < 0 || s > rubric[i]!.points) return { error: "invalid_body" };
    steps.push(s);
  }
  let comment: string | null = null;
  if (body.comment !== undefined && body.comment !== null) {
    if (typeof body.comment !== "string") return { error: "invalid_body" };
    const c = body.comment.normalize("NFC").replace(CONTROL_RE, "").trim();
    if (c.length > ESSAY_COMMENT_MAX) return { error: "invalid_body" };
    comment = c === "" ? null : c;
  }
  const points = Math.round(steps.reduce((a, b) => a + b, 0) * 1e6) / 1e6;
  const max = Number(own.max);

  return db.transaction(async (tx): Promise<ConfirmResult> => {
    const [a] = await tx.select().from(attempts).where(eq(attempts.id, ref.attemptId)).for("update");
    if (!a) return { error: "not_found" };
    if (a.status === "in_progress") return { error: "attempt_open" };
    await tx
      .update(essayReviews)
      .set({ status: "confirmed", steps, points, comment, confirmedBy: teacherId, confirmedAt: now })
      .where(and(eq(essayReviews.attemptId, ref.attemptId), eq(essayReviews.questionNumber, ref.number)));
    await tx
      .insert(attemptAnswers)
      .values({ attemptId: ref.attemptId, questionNumber: ref.number, points, correct: points === max, updatedAt: now })
      .onConflictDoUpdate({
        target: [attemptAnswers.attemptId, attemptAnswers.questionNumber],
        set: { points: sql`excluded.points`, correct: sql`excluded.correct` },
      });
    const [p] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(essayReviews)
      .where(and(eq(essayReviews.attemptId, ref.attemptId), eq(essayReviews.status, "pending")));
    if (p!.n > 0) return { ok: true, attemptStatus: "awaiting_review", score: null };
    const [t] = await tx
      .select({ s: sql<number>`round(coalesce(sum(${attemptAnswers.points}), 0)::numeric, 6)::float8` })
      .from(attemptAnswers)
      .where(eq(attemptAnswers.attemptId, ref.attemptId));
    const score = Number(t!.s);
    await tx.update(attempts).set({ status: "submitted", score }).where(eq(attempts.id, ref.attemptId));
    return { ok: true, attemptStatus: "submitted", score };
  });
}
