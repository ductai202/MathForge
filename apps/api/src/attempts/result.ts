import { isBlank, type AnswerResponse, type Block, type ResultQuestion, type ResultView } from "@ttc/core";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, exams, guests, users } from "../db/schema";
import { loadExamQuestions, toReveal, toStudentItems } from "./view";

export type Viewer = { role: "teacher" | "student"; id: string } | { role: "guest"; guestId: string };

/**
 * Kết quả của một attempt đã nộp, theo quy tắc `reveal`. Trả null nếu attempt không tồn tại
 * hoặc người xem không có quyền (học sinh/khách khác, giáo viên không sở hữu assignment).
 * Attempt của khách: tên lấy từ `guests`; quy tắc `reveal` của khách giống học sinh.
 * Ném `Error("not_submitted")` nếu chưa nộp.
 */
export async function buildResult(db: Db, attemptId: string, viewer: Viewer, now: Date): Promise<ResultView | null> {
  const [row] = await db
    .select({
      a: attempts,
      mode: assignments.mode,
      reveal: assignments.reveal,
      dueAt: assignments.dueAt,
      teacherId: assignments.teacherId,
      examId: assignments.examId,
      examTitle: exams.title,
      studentName: sql<string>`coalesce(${users.displayName}, ${guests.name})`,
    })
    .from(attempts)
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .leftJoin(users, eq(users.id, attempts.studentId))
    .leftJoin(guests, eq(guests.id, attempts.guestId))
    .where(eq(attempts.id, attemptId))
    .limit(1);
  if (!row) return null;
  const a = row.a;
  const isTeacher = viewer.role === "teacher";
  const allowed =
    viewer.role === "teacher"
      ? row.teacherId === viewer.id
      : viewer.role === "guest"
        ? a.guestId != null && a.guestId === viewer.guestId
        : a.studentId != null && a.studentId === viewer.id;
  if (!allowed) return null;
  if (a.status !== "submitted" || !a.submittedAt) throw new Error("not_submitted");

  let reveal: ResultView["reveal"];
  let revealAt: string | null = null;
  if (isTeacher || row.mode === "practice" || row.reveal === "after_submit") reveal = "full";
  else if (row.reveal === "after_due") {
    if (row.dueAt == null || now >= row.dueAt) reveal = "full";
    else {
      reveal = "pending";
      revealAt = row.dueAt.toISOString();
    }
  } else reveal = "score_only";

  const [{ questions: qs, groupKeys }, saved] = await Promise.all([
    loadExamQuestions(db, row.examId),
    db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, a.id)).orderBy(asc(attemptAnswers.questionNumber)),
  ]);
  const byAnswer = new Map(saved.map((r) => [r.questionNumber, r]));
  const items = toStudentItems(qs, groupKeys, a.questionOrder, a.choiceOrders);
  const byNo = new Map(qs.map((q) => [q.number, q]));

  const summary = { correct: 0, wrong: 0, blank: 0 };
  const tagStats = new Map<string, { correct: number; total: number }>();
  const full: ResultQuestion[] = [];
  for (const item of items) {
    const q = byNo.get(item.number)!;
    const r = byAnswer.get(item.number);
    const response = (r?.response ?? null) as AnswerResponse | null;
    const correct = r?.correct === true;
    const points = r?.points ?? 0;
    if (isBlank(response)) summary.blank++;
    else if (correct) summary.correct++;
    else summary.wrong++;
    const rq: ResultQuestion = { ...item, response, correct, points };
    if (reveal === "full") {
      const rv = toReveal(q, correct, points);
      rq.answer = rv.answer;
      if (rv.accept) rq.accept = rv.accept;
      if (rv.solution) rq.solution = rv.solution as Block[];
      if (rv.videoUrl != null) rq.videoUrl = rv.videoUrl;
    }
    full.push(rq);
  }

  // Thống kê theo tag đi theo thứ tự số câu (không theo thứ tự trộn của attempt) để kết quả ổn định.
  for (const q of qs) {
    const correct = byAnswer.get(q.number)?.correct === true;
    for (const tag of new Set(q.tags)) {
      const t = tagStats.get(tag) ?? { correct: 0, total: 0 };
      t.total++;
      if (correct) t.correct++;
      tagStats.set(tag, t);
    }
  }

  return {
    attempt: {
      id: a.id,
      mode: row.mode as ResultView["attempt"]["mode"],
      startedAt: a.startedAt.toISOString(),
      submittedAt: a.submittedAt.toISOString(),
      autoSubmitted: a.autoSubmitted,
      durationSeconds: Math.max(0, Math.round((a.submittedAt.getTime() - a.startedAt.getTime()) / 1000)),
      score: a.score ?? 0,
      status: "submitted",
      maxScore: a.maxScore,
      examTitle: row.examTitle,
      studentName: row.studentName,
    },
    summary,
    byTag: [...tagStats].map(([tag, v]) => ({ tag, ...v })),
    reveal,
    revealAt,
    questions: reveal === "score_only" ? [] : full,
  };
}
