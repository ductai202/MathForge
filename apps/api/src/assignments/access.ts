import { DEFAULT_TF_SCALE, type AssignmentSummary } from "@ttc/core";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignmentTargets, assignments, attempts, classMembers, classes, exams, questions } from "../db/schema";
import { isUuid } from "../util";

/** Subquery: id các assignment học sinh được nhận (target trực tiếp, hoặc qua lớp mà em đang `active`). */
export function studentAssignmentIds(_db: Db, studentId: string): SQL {
  return sql`(
    select ${assignmentTargets.assignmentId} from ${assignmentTargets}
      where ${assignmentTargets.studentId} = ${studentId}
    union
    select t2.assignment_id from ${assignmentTargets} t2
      inner join ${classMembers} cm on cm.class_id = t2.class_id
      where cm.user_id = ${studentId} and cm.status = 'active'
  )`;
}

export async function canAccessAssignment(db: Db, assignmentId: string, studentId: string): Promise<boolean> {
  if (!isUuid(assignmentId)) return false;
  const [r] = await db
    .select({ id: assignments.id })
    .from(assignments)
    .where(and(eq(assignments.id, assignmentId), sql`${assignments.id} in ${studentAssignmentIds(db, studentId)}`))
    .limit(1);
  return !!r;
}

type AssignmentRow = typeof assignments.$inferSelect;

/** Điểm tối đa của đề: tổng điểm câu (câu đúng/sai tính theo bậc cao nhất của thang). */
export async function examMaxScores(db: Db, examIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!examIds.length) return out;
  const rows = await db
    .select({ examId: questions.examId, type: questions.type, points: questions.points, tfScale: exams.tfScale })
    .from(questions)
    .innerJoin(exams, eq(exams.id, questions.examId))
    .where(inArray(questions.examId, examIds));
  for (const r of rows) {
    const top = r.type === "true_false" ? (r.tfScale?.[3] ?? DEFAULT_TF_SCALE[3]) : 1;
    out.set(r.examId, (out.get(r.examId) ?? 0) + r.points * top);
  }
  return out;
}

/** Học sinh được nhận mỗi assignment: thành viên active của lớp được giao, cộng học sinh được giao trực tiếp. */
export async function targetedStudents(db: Db, ids: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>(ids.map((i) => [i, new Set()]));
  const direct = await db
    .select({ a: assignmentTargets.assignmentId, s: assignmentTargets.studentId })
    .from(assignmentTargets)
    .where(and(inArray(assignmentTargets.assignmentId, ids), sql`${assignmentTargets.studentId} is not null`));
  for (const r of direct) out.get(r.a)!.add(r.s!);
  const viaClass = await db
    .select({ a: assignmentTargets.assignmentId, s: classMembers.userId })
    .from(assignmentTargets)
    .innerJoin(classMembers, eq(classMembers.classId, assignmentTargets.classId))
    .where(and(inArray(assignmentTargets.assignmentId, ids), eq(classMembers.status, "active")));
  for (const r of viaClass) out.get(r.a)!.add(r.s);
  return out;
}

/** Chuyển các dòng assignment thành AssignmentSummary bằng vài truy vấn gộp (không lặp theo dòng). */
export async function summarize(db: Db, rows: AssignmentRow[]): Promise<AssignmentSummary[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const examIds = [...new Set(rows.map((r) => r.examId))];
  const [titles, maxes, labels, targeted, scored] = await Promise.all([
    db.select({ id: exams.id, title: exams.title }).from(exams).where(inArray(exams.id, examIds)),
    examMaxScores(db, examIds),
    db
      .select({ a: assignmentTargets.assignmentId, className: classes.name, studentId: assignmentTargets.studentId })
      .from(assignmentTargets)
      .leftJoin(classes, eq(classes.id, assignmentTargets.classId))
      .where(inArray(assignmentTargets.assignmentId, ids)),
    targetedStudents(db, ids),
    db
      .select({ a: attempts.assignmentId, s: attempts.studentId, best: sql<number>`max(${attempts.score})` })
      .from(attempts)
      .where(and(inArray(attempts.assignmentId, ids), eq(attempts.status, "submitted"), sql`${attempts.studentId} is not null`))
      .groupBy(attempts.assignmentId, attempts.studentId),
  ]);
  const titleOf = new Map(titles.map((t) => [t.id, t.title]));
  const classNames = new Map<string, string[]>();
  const directCount = new Map<string, number>();
  for (const l of labels) {
    if (l.className) classNames.set(l.a, [...(classNames.get(l.a) ?? []), l.className]);
    else directCount.set(l.a, (directCount.get(l.a) ?? 0) + 1);
  }
  const scores = new Map<string, number[]>();
  for (const s of scored) scores.set(s.a, [...(scores.get(s.a) ?? []), Number(s.best ?? 0)]);
  return rows.map((r) => {
    const parts = [...(classNames.get(r.id) ?? []).sort()];
    const nd = directCount.get(r.id) ?? 0;
    if (nd) parts.push(`${nd} học sinh`);
    const sc = scores.get(r.id) ?? [];
    return {
      id: r.id,
      examId: r.examId,
      examTitle: titleOf.get(r.examId) ?? "",
      mode: r.mode as AssignmentSummary["mode"],
      targetsLabel: parts.join(" + "),
      opensAt: r.opensAt.toISOString(),
      dueAt: r.dueAt ? r.dueAt.toISOString() : null,
      submitted: sc.length,
      targeted: targeted.get(r.id)!.size,
      avgScore: sc.length ? Math.round((sc.reduce((a, b) => a + b, 0) / sc.length) * 100) / 100 : null,
      maxScore: maxes.get(r.examId) ?? 0,
    };
  });
}
