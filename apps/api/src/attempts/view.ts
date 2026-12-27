/**
 * Bộ chuyển đổi DUY NHẤT cho payload gửi học sinh trong lúc làm bài.
 * Không bao giờ chép `answer`, `accept`, `solution`, `videoUrl` vào item; chỉ `checked`
 * (câu đã kiểm tra ở chế độ ôn tập) mới mang lời giải.
 */
import { examSections, type AnswerResponse, type AttemptView, type Block, type Letter, type Reveal1, type SavedAnswer, type StudentItem } from "@ttc/core";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { essayImagesOf } from "../essays/images";
import { overlayRevisions } from "../exams/revisions";
import { assignmentTargets, assignments, attemptAnswers, attempts, classMembers, classes, exams, questionGroups, questions } from "../db/schema";

const LETTERS: Letter[] = ["A", "B", "C", "D"];

export type QuestionRow = typeof questions.$inferSelect;
export type AttemptRow = typeof attempts.$inferSelect;

/** Câu hỏi của đề (theo `number`, phủ bản ghim `revision`) và bảng groupId -> key, nội dung nhóm. */
export async function loadExamQuestions(db: Db, examId: string, revision: number) {
  const [qs, gs] = await Promise.all([
    db.select().from(questions).where(eq(questions.examId, examId)).orderBy(asc(questions.number)),
    db.select().from(questionGroups).where(eq(questionGroups.examId, examId)),
  ]);
  const pinned = await overlayRevisions(db, qs, revision);
  const groupKeys = new Map(gs.map((g) => [g.id, g.key]));
  return { questions: pinned, groupKeys, groups: gs };
}

/** Dựng `StudentItem[]` theo thứ tự `order`; chỉ giữ các trường của `StudentItem`. */
export function toStudentItems(
  qs: QuestionRow[],
  groupKeys: Map<string, string>,
  order: number[],
  choiceOrders: Record<string, Letter[]> | null,
): StudentItem[] {
  const byNo = new Map(qs.map((q) => [q.number, q]));
  const items: StudentItem[] = [];
  for (const num of order) {
    const q = byNo.get(num);
    if (!q) continue;
    const item: StudentItem = {
      position: items.length + 1,
      number: q.number,
      type: q.type as StudentItem["type"],
      groupKey: q.groupId ? (groupKeys.get(q.groupId) ?? null) : null,
      content: q.content as Block[],
    };
    if (q.type === "mcq") {
      const raw = (q.choices as Block[][] | null) ?? [];
      const ord = choiceOrders?.[String(q.number)] ?? LETTERS;
      item.choices = ord.map((key) => ({ key, content: raw[LETTERS.indexOf(key)] ?? [] }));
    }
    if (q.type === "true_false") item.statements = (q.statements as Block[][] | null) ?? [];
    if (q.type === "essay") item.maxPoints = q.points; // thang chấm không gửi cho học sinh trong lúc làm
    items.push(item);
  }
  addSections(qs, groupKeys, items);
  return items;
}

/** Gắn `section` cho từng câu. Bài cũ đã trộn lẫn các phần thì giữ nguyên thứ tự đã lưu và không gắn nhãn phần. */
function addSections(qs: QuestionRow[], groupKeys: Map<string, string>, items: StudentItem[]): void {
  const sections = examSections(
    qs.map((q) => ({ number: q.number, type: q.type, groupKey: q.groupId ? (groupKeys.get(q.groupId) ?? null) : null })),
  );
  if (!sections) return;
  const seq = items.map((it) => sections.get(it.number)!);
  if (seq.some((s, i) => i > 0 && s < seq[i - 1]!)) return;
  items.forEach((it, i) => (it.section = seq[i]!));
}

/** Lời giải của một câu đã kiểm tra (chỉ dùng cho chế độ ôn tập). */
export function toReveal(q: QuestionRow, correct: boolean, points: number): Reveal1 {
  const r: Reveal1 = { number: q.number, correct, points, answer: q.answer as Reveal1["answer"] };
  if (q.accept != null) r.accept = q.accept as string[];
  if (q.solution != null) r.solution = q.solution as Block[];
  if (q.videoUrl != null) r.videoUrl = q.videoUrl;
  return r;
}

/**
 * Tên lớp mà qua đó học sinh nhận assignment (lớp đầu tiên theo tên), hoặc null nếu được giao trực tiếp.
 * Attempt của khách (`studentId` null) không thuộc lớp nào nên luôn là null.
 */
async function classNameFor(db: Db, assignmentId: string, studentId: string | null): Promise<string | null> {
  if (studentId == null) return null;
  const [r] = await db
    .select({ name: classes.name })
    .from(assignmentTargets)
    .innerJoin(classMembers, and(eq(classMembers.classId, assignmentTargets.classId), eq(classMembers.userId, studentId), eq(classMembers.status, "active")))
    .innerJoin(classes, eq(classes.id, assignmentTargets.classId))
    .where(eq(assignmentTargets.assignmentId, assignmentId))
    .orderBy(asc(classes.name))
    .limit(1);
  return r?.name ?? null;
}

export async function buildAttemptView(db: Db, a: AttemptRow, now: Date): Promise<AttemptView> {
  const [asg] = await db
    .select({ mode: assignments.mode, examId: assignments.examId, title: exams.title })
    .from(assignments)
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .where(eq(assignments.id, a.assignmentId))
    .limit(1);
  const [{ questions: qs, groupKeys, groups }, rows, className, imgs] = await Promise.all([
    loadExamQuestions(db, asg!.examId, a.examRevision),
    db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, a.id)).orderBy(asc(attemptAnswers.questionNumber)),
    classNameFor(db, a.assignmentId, a.studentId),
    essayImagesOf(db, a.id),
  ]);
  const mode = asg!.mode as AttemptView["attempt"]["mode"];
  const items = toStudentItems(qs, groupKeys, a.questionOrder, a.choiceOrders);
  const usedGroups = new Set(items.map((i) => i.groupKey).filter((k): k is string => k != null));
  const byNo = new Map(qs.map((q) => [q.number, q]));
  const answers: SavedAnswer[] = rows.map((r) => ({
    number: r.questionNumber,
    response: (r.response ?? null) as AnswerResponse | null,
    flagged: r.flagged,
  }));
  const checked: Reveal1[] =
    mode === "practice"
      ? rows
          .filter((r) => r.checkedAt != null && byNo.has(r.questionNumber))
          .map((r) => toReveal(byNo.get(r.questionNumber)!, r.correct ?? false, r.points ?? 0))
      : [];
  return {
    attempt: {
      id: a.id,
      assignmentId: a.assignmentId,
      mode,
      status: a.status as AttemptView["attempt"]["status"],
      startedAt: a.startedAt.toISOString(),
      deadlineAt: a.deadlineAt ? a.deadlineAt.toISOString() : null,
      serverNow: now.toISOString(),
      examTitle: asg!.title,
      className,
    },
    groups: groups
      .filter((g) => usedGroups.has(g.key))
      .sort((x, y) => items.findIndex((i) => i.groupKey === x.key) - items.findIndex((i) => i.groupKey === y.key))
      .map((g) => ({ key: g.key, content: g.content as Block[] })),
    items,
    answers,
    checked,
    essayImages: Object.fromEntries([...imgs].map(([n, list]) => [String(n), list])),
  };
}
