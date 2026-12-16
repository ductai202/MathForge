import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { classMembers, classes } from "../db/schema";

export const CLASS_CODE_RE = /^[A-Z0-9-]{3,20}$/;

/** Mã lớp: trim + viết hoa. */
export const normalizeClassCode = (s: string): string => s.trim().toUpperCase();

export async function ownsClass(db: Db, teacherId: string, classId: string): Promise<boolean> {
  const [r] = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.teacherId, teacherId)))
    .limit(1);
  return !!r;
}

/** Học sinh là thành viên đang học (active) của một lớp do giáo viên này tạo. */
export async function teacherOwnsStudent(db: Db, teacherId: string, studentId: string): Promise<boolean> {
  const [r] = await db
    .select({ userId: classMembers.userId })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(and(eq(classMembers.userId, studentId), eq(classMembers.status, "active"), eq(classes.teacherId, teacherId)))
    .limit(1);
  return !!r;
}

export type JoinableClass =
  | { ok: true; cls: { id: string; name: string; teacherId: string } }
  | { ok: false; status: 403 | 404; error: "class_not_found" | "registration_closed" };

/** Lớp nhận học sinh tự vào bằng mã: 404 nếu không có/đã lưu trữ, 403 nếu tắt tự đăng ký. */
export async function findJoinableClass(db: Db, rawCode: string): Promise<JoinableClass> {
  const code = normalizeClassCode(rawCode);
  const [c] = await db
    .select({ id: classes.id, name: classes.name, teacherId: classes.teacherId, selfRegister: classes.selfRegister })
    .from(classes)
    .where(and(eq(classes.code, code), isNull(classes.archivedAt)))
    .limit(1);
  if (!c) return { ok: false, status: 404, error: "class_not_found" };
  if (!c.selfRegister) return { ok: false, status: 403, error: "registration_closed" };
  return { ok: true, cls: { id: c.id, name: c.name, teacherId: c.teacherId } };
}
