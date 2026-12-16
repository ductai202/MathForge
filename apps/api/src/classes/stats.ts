import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignmentTargets, assignments, classMembers } from "../db/schema";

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
  return out;
}

/** Số liệu từng học sinh trong một lớp; chưa có bài nộp nên mặc định 0/null (Task 5 bổ sung). */
export async function memberStats(_db: Db, _classId: string, userIds: string[]): Promise<Map<string, MemberStat>> {
  return new Map(userIds.map((id) => [id, { submittedCount: 0, avg10: null }]));
}

