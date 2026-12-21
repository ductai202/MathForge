import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignmentTargets, assignments, attempts, classMembers } from "../db/schema";

/** Điểm TB chỉ tính bài lấy điểm (`mode = 'test'`); cần join `assignments`. */
const avg10Sql = sql<number | null>`avg(${attempts.score} / ${attempts.maxScore} * 10) filter (where ${assignments.mode} = 'test')::float8`;
const submittedScored = and(eq(attempts.status, "submitted"), sql`${attempts.score} is not null`, sql`${attempts.maxScore} > 0`);
const round1 = (v: number | null): number | null => (v == null ? null : Math.round(v * 10) / 10);

export type ClassStat = { studentCount: number; pendingCount: number; openAssignments: number; avg10: number | null };
export type MemberStat = { submittedCount: number; avg10: number | null };

/**
 * Số liệu cho danh sách lớp, mỗi loại một truy vấn gộp (không truy vấn lặp theo dòng).
 * Task 5+ mở rộng `openAssignments` và `avg10` bằng cách thêm truy vấn gộp tại đây.
 */
export async function classStats(db: Db, classIds: string[], now: Date): Promise<Map<string, ClassStat>> {
  const out = new Map<string, ClassStat>();
  for (const id of classIds) out.set(id, { studentCount: 0, pendingCount: 0, openAssignments: 0, avg10: null });
  if (!classIds.length) return out;
  const rows = await db
    .select({
      classId: classMembers.classId,
      active: sql<number>`count(*) filter (where ${classMembers.status} = 'active')::int`,
      pending: sql<number>`count(*) filter (where ${classMembers.status} = 'pending')::int`,
    })
    .from(classMembers)
    .where(inArray(classMembers.classId, classIds))
    .groupBy(classMembers.classId);
  for (const r of rows) {
    const s = out.get(r.classId)!;
    s.studentCount = r.active;
    s.pendingCount = r.pending;
  }
  // Giao đề đang mở: đã mở (opensAt <= now) và chưa quá hạn (dueAt null hoặc > now).
  const open = await db
    .select({ classId: assignmentTargets.classId, n: sql<number>`count(distinct ${assignments.id})::int` })
    .from(assignmentTargets)
    .innerJoin(assignments, eq(assignments.id, assignmentTargets.assignmentId))
    .where(
      and(
        inArray(assignmentTargets.classId, classIds),
        sql`${assignments.opensAt} <= ${now.toISOString()}::timestamptz`,
        sql`(${assignments.dueAt} is null or ${assignments.dueAt} > ${now.toISOString()}::timestamptz)`,
      ),
    )
    .groupBy(assignmentTargets.classId);
  for (const r of open) out.get(r.classId!)!.openAssignments = r.n;
  // Điểm TB lớp: mọi bài kiểm tra đã nộp của học sinh đang active, thuộc đề giao cho lớp (không chọn bài tốt nhất).
  const avgs = await db
    .select({ classId: assignmentTargets.classId, avg: avg10Sql })
    .from(assignmentTargets)
    .innerJoin(assignments, eq(assignments.id, assignmentTargets.assignmentId))
    .innerJoin(attempts, eq(attempts.assignmentId, assignmentTargets.assignmentId))
    .innerJoin(classMembers, and(eq(classMembers.classId, assignmentTargets.classId), eq(classMembers.userId, attempts.studentId)))
    .where(and(inArray(assignmentTargets.classId, classIds), eq(classMembers.status, "active"), submittedScored))
    .groupBy(assignmentTargets.classId);
  for (const r of avgs) out.get(r.classId!)!.avg10 = round1(r.avg);
  return out;
}

/** Số liệu từng học sinh trong một lớp: số bài đã nộp (mọi loại) và điểm TB thang 10 (chỉ bài kiểm tra) của đề giao cho lớp. */
export async function memberStats(db: Db, classId: string, userIds: string[]): Promise<Map<string, MemberStat>> {
  const out = new Map<string, MemberStat>(userIds.map((id) => [id, { submittedCount: 0, avg10: null }]));
  if (!userIds.length) return out;
  const rows = await db
    .select({ userId: attempts.studentId, n: sql<number>`count(*)::int`, avg: avg10Sql })
    .from(assignmentTargets)
    .innerJoin(assignments, eq(assignments.id, assignmentTargets.assignmentId))
    .innerJoin(attempts, eq(attempts.assignmentId, assignmentTargets.assignmentId))
    .where(and(eq(assignmentTargets.classId, classId), inArray(attempts.studentId, userIds), submittedScored))
    .groupBy(attempts.studentId);
  // `inArray(attempts.studentId, userIds)` loại attempt của khách, nhưng kiểu cột vẫn là `string | null`.
  for (const r of rows) if (r.userId != null) out.set(r.userId, { submittedCount: r.n, avg10: round1(r.avg) });
  return out;
}
