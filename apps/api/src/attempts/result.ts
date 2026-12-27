import { isBlank, tfCorrectCount, type AnswerResponse, type Block, type EssayResult, type ResultQuestion, type ResultView, type RubricStep } from "@ttc/core";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, essayReviews, exams, guests, users } from "../db/schema";
import { essayImagesOf } from "../essays/images";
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
  if ((a.status !== "submitted" && a.status !== "awaiting_review") || !a.submittedAt) throw new Error("not_submitted");
  const awaiting = a.status === "awaiting_review";

  let reveal: ResultView["reveal"];
  let revealAt: string | null = null;
  // Bài còn câu tự luận chờ chấm: học sinh chỉ thấy bài đã nộp, chưa có điểm hay đáp án; giáo viên xem đầy đủ.
  if (awaiting && !isTeacher) reveal = "awaiting_review";
  else if (isTeacher || row.mode === "practice" || row.reveal === "after_submit") reveal = "full";
  else if (row.reveal === "after_due") {
    if (row.dueAt == null || now >= row.dueAt) reveal = "full";
    else {
      reveal = "pending";
      revealAt = row.dueAt.toISOString();
    }
  } else reveal = "score_only";

  const [{ questions: qs, groupKeys }, saved, reviewRows, imgs] = await Promise.all([
    loadExamQuestions(db, row.examId, a.examRevision),
    db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, a.id)).orderBy(asc(attemptAnswers.questionNumber)),
    db.select().from(essayReviews).where(eq(essayReviews.attemptId, a.id)),
    essayImagesOf(db, a.id),
  ]);
  const reviewOf = new Map(reviewRows.map((r) => [r.questionNumber, r]));
  const byAnswer = new Map(saved.map((r) => [r.questionNumber, r]));
  const items = toStudentItems(qs, groupKeys, a.questionOrder, a.choiceOrders);
  const byNo = new Map(qs.map((q) => [q.number, q]));

  const summary: NonNullable<ResultView["summary"]> = { correct: 0, wrong: 0, blank: 0 };
  const tagStats = new Map<string, { correct: number; total: number }>();
  const full: ResultQuestion[] = [];
  for (const item of items) {
    const q = byNo.get(item.number)!;
    const r = byAnswer.get(item.number);
    const response = (r?.response ?? null) as AnswerResponse | null;
    const isEssay = q.type === "essay";
    const rev = isEssay ? reviewOf.get(q.number) : undefined;
    const confirmed = rev?.status === "confirmed";
    const images = imgs.get(q.number) ?? [];
    const correct = isEssay ? confirmed && Number(rev!.points) === q.points : r?.correct === true;
    const points = isEssay ? (confirmed ? Number(rev!.points) : 0) : (r?.points ?? 0);
    const tfCorrect = q.type === "true_false" ? tfCorrectCount(q.answer, response) : undefined;
    if (isBlank(response) && images.length === 0) summary.blank++;
    else if (correct) summary.correct++;
    else if (isEssay ? points > 0 : (tfCorrect ?? 0) > 0) summary.partial = (summary.partial ?? 0) + 1;
    else summary.wrong++;
    const rq: ResultQuestion = { ...item, response, correct, points };
    if (tfCorrect !== undefined) rq.tfCorrect = tfCorrect;
    if (isEssay) {
      const rubric = (q.rubric as RubricStep[] | null) ?? [];
      const steps = (rev?.steps as number[] | null) ?? [];
      const essay: EssayResult = {
        text: response && "essay" in response ? response.essay : "",
        images,
        // Bài còn chờ chấm: học sinh chưa được thấy điểm/bước/nhận xét, kể cả câu đã xác nhận.
        review: confirmed && !(awaiting && !isTeacher)
          ? { points, maxPoints: q.points, steps: rubric.map((s, i) => ({ text: s.text, max: s.points, points: steps[i] ?? 0 })), comment: rev!.comment }
          : null,
      };
      rq.essay = essay;
    }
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
    // Tự luận tính theo tỉ lệ điểm đạt được (đã chấm xong mới có điểm), các loại khác đúng/sai.
    const earned =
      q.type === "essay"
        ? q.points > 0 ? (full.find((x) => x.number === q.number)?.points ?? 0) / q.points : 0
        : byAnswer.get(q.number)?.correct === true ? 1 : 0;
    for (const tag of new Set(q.tags)) {
      const t = tagStats.get(tag) ?? { correct: 0, total: 0 };
      t.total++;
      t.correct = Math.round((t.correct + earned) * 1e6) / 1e6;
      tagStats.set(tag, t);
    }
  }

  if (reveal === "awaiting_review") {
    // Chỉ các câu tự luận đã nộp, không điểm, không đáp án, không thống kê.
    const essays = full.filter((q) => q.type === "essay").map((q) => ({ ...q, correct: false, points: 0 }));
    return {
      attempt: attemptHeader(),
      summary: { correct: 0, wrong: 0, blank: 0 },
      byTag: [],
      reveal,
      revealAt: null,
      questions: essays,
    };
  }

  return {
    attempt: attemptHeader(),
    summary,
    byTag: [...tagStats].map(([tag, v]) => ({ tag, ...v })),
    reveal,
    revealAt,
    questions: reveal === "score_only" ? [] : full,
  };

  function attemptHeader(): ResultView["attempt"] {
    return {
      id: a.id,
      mode: row.mode as ResultView["attempt"]["mode"],
      startedAt: a.startedAt.toISOString(),
      submittedAt: a.submittedAt!.toISOString(),
      autoSubmitted: a.autoSubmitted,
      durationSeconds: Math.max(0, Math.round((a.submittedAt!.getTime() - a.startedAt.getTime()) / 1000)),
      score: awaiting ? null : (a.score ?? 0),
      status: awaiting ? "awaiting_review" : "submitted",
      maxScore: a.maxScore,
      examTitle: row.examTitle,
      studentName: row.studentName,
    };
  }
}
