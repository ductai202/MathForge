import { isBlank, isTopicTag, tagKey, type StudentAssignment, type StudentAssignmentDetail } from "@ttc/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { studentAudience } from "../attempts/ops";
import type { Db } from "../db/client";
import { assignmentTargets, assignments, attemptAnswers, attempts, classMembers, classes, exams, questions } from "../db/schema";
import { studentAssignmentIds } from "./access";

export type AsgRow = typeof assignments.$inferSelect;

/** Dựng StudentAssignment cho một tập assignment đã lọc quyền, bằng các truy vấn gộp. */
export async function buildStudentAssignments(db: Db, studentId: string, rows: AsgRow[], now: Date) {
  const ids = rows.map((r) => r.id);
  const examIds = [...new Set(rows.map((r) => r.examId))];
  const [exs, qs, myClasses, mine] = await Promise.all([
    db.select().from(exams).where(inArray(exams.id, examIds)),
    db
      .select({ examId: questions.examId, tags: questions.tags, type: questions.type })
      .from(questions)
      .where(inArray(questions.examId, examIds))
      .orderBy(asc(questions.examId), asc(questions.number)),
    db
      .select({ a: assignmentTargets.assignmentId, name: classes.name })
      .from(assignmentTargets)
      .innerJoin(classMembers, and(eq(classMembers.classId, assignmentTargets.classId), eq(classMembers.userId, studentId), eq(classMembers.status, "active")))
      .innerJoin(classes, eq(classes.id, assignmentTargets.classId))
      .where(inArray(assignmentTargets.assignmentId, ids))
      .orderBy(asc(classes.name)),
    db.select().from(attempts).where(and(eq(attempts.studentId, studentId), inArray(attempts.assignmentId, ids))),
  ]);
  const open = mine.filter((a) => a.status === "in_progress");
  const answers = open.length
    ? await db
        .select({ attemptId: attemptAnswers.attemptId, response: attemptAnswers.response })
        .from(attemptAnswers)
        .where(inArray(attemptAnswers.attemptId, open.map((a) => a.id)))
    : [];
  const answered = new Map<string, number>();
  for (const r of answers) if (!isBlank(r.response as never)) answered.set(r.attemptId, (answered.get(r.attemptId) ?? 0) + 1);

  const exById = new Map(exs.map((e) => [e.id, e]));
  const qCount = new Map<string, number>();
  const essayExams = new Set<string>();
  const topics = new Map<string, string[]>();
  for (const q of qs) {
    qCount.set(q.examId, (qCount.get(q.examId) ?? 0) + 1);
    if (q.type === "essay") essayExams.add(q.examId);
    const t = topics.get(q.examId) ?? [];
    // Chuyên đề cấp câu hỏi: gộp theo tagKey, bỏ nhãn cờ, tối đa 12 (giữ thứ tự gặp đầu tiên).
    for (const tag of q.tags) {
      if (t.length < 12 && isTopicTag(tag) && !t.some((x) => tagKey(x) === tagKey(tag))) t.push(tag);
    }
    topics.set(q.examId, t);
  }
  const className = new Map<string, string>();
  for (const c of myClasses) if (!className.has(c.a)) className.set(c.a, c.name);
  const byAsg = new Map<string, (typeof mine)[number][]>();
  for (const a of mine) byAsg.set(a.assignmentId, [...(byAsg.get(a.assignmentId) ?? []), a]);

  return rows.map((r) => {
    const ex = exById.get(r.examId)!;
    const att = byAsg.get(r.id) ?? [];
    const cur = att.find((a) => a.status === "in_progress") ?? null;
    const subs = att.filter((a) => a.status === "submitted" && a.submittedAt);
    // Bài đã nộp nhưng còn câu tự luận chờ thầy chấm: chưa có điểm, chưa tính vào `best`.
    const pendingReview = att.some((a) => a.status === "awaiting_review");
    const best = subs.reduce<(typeof subs)[number] | null>(
      (b, a) => (!b || (a.score ?? 0) > (b.score ?? 0) ? a : b),
      null,
    );
    const pastDue = r.dueAt != null && r.dueAt <= now;
    const exhausted = r.maxAttempts != null && att.length >= r.maxAttempts;
    const state: StudentAssignment["state"] = cur
      ? "in_progress"
      : (subs.length > 0 && (exhausted || pastDue)) || (pendingReview && subs.length === 0)
        ? "done"
        : subs.length === 0 && pastDue && att.length === 0
          ? "closed"
          : "not_started";
    const base: StudentAssignment = {
      id: r.id,
      examTitle: ex.title,
      mode: r.mode as StudentAssignment["mode"],
      className: className.get(r.id) ?? null,
      questionCount: qCount.get(r.examId) ?? 0,
      durationMinutes: r.durationMinutes,
      opensAt: r.opensAt.toISOString(),
      dueAt: r.dueAt ? r.dueAt.toISOString() : null,
      maxAttempts: r.maxAttempts,
      attemptsUsed: att.length,
      pendingReview,
      tags: ex.tags,
      topics: topics.get(r.examId) ?? [],
      state,
      current: cur
        ? { attemptId: cur.id, answered: answered.get(cur.id) ?? 0, deadlineAt: cur.deadlineAt ? cur.deadlineAt.toISOString() : null }
        : null,
      best: best
        ? {
            attemptId: best.id,
            score: best.score ?? 0,
            maxScore: best.maxScore,
            submittedAt: best.submittedAt!.toISOString(),
            durationMinutes: Math.round((best.submittedAt!.getTime() - best.startedAt.getTime()) / 60000),
          }
        : null,
    };
    const detail: StudentAssignmentDetail = {
      ...base,
      description: ex.description,
      reveal: r.reveal as StudentAssignmentDetail["reveal"],
      shuffleQuestions: r.shuffleQuestions,
      shuffleChoices: r.shuffleChoices,
      hasEssay: essayExams.has(r.examId),
    };
    return detail;
  });
}

/** Bài giao học sinh đang thấy: được giao cho em và đã mở. */
export const visibleToStudent = (studentId: string, now: Date, db: Db) =>
  and(
    studentAudience,
    sql`${assignments.id} in ${studentAssignmentIds(db, studentId)}`,
    sql`${assignments.opensAt} <= ${now.toISOString()}::timestamptz`,
  );
