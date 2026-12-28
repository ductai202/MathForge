import { and, eq, sql, type SQL } from "drizzle-orm";
import type { AuthUser } from "../auth/session";
import { canReadDocumentViaLibrary } from "../catalog/access";
import type { Db } from "../db/client";
import { classMembers, classes, documentClasses, documents } from "../db/schema";

/**
 * Tài liệu học sinh `studentId` được xem (nguồn quy tắc duy nhất cho cả danh sách lẫn tải về):
 * - `public`: mọi người;
 * - `class`: học sinh `active` của đúng lớp đó;
 * - `students`: học sinh `active` của bất kỳ lớp nào có `teacher_id = documents.teacher_id`.
 */
export function studentDocumentsWhere(studentId: string): SQL {
  return sql`(${documents.visibility} = 'public'
    or (${documents.visibility} = 'class' and exists (
      select 1 from ${documentClasses} dc
      join ${classMembers} cm on cm.class_id = dc.class_id
      where dc.document_id = ${documents.id} and cm.user_id = ${studentId} and cm.status = 'active'))
    or (${documents.visibility} = 'students' and exists (
      select 1 from ${classMembers} cm join ${classes} cl on cl.id = cm.class_id
      where cl.teacher_id = ${documents.teacherId} and cm.user_id = ${studentId} and cm.status = 'active')))`;
}

/**
 * `public` luôn đúng; còn lại cần đăng nhập: giáo viên chủ tài liệu, hoặc học sinh thoả
 * `studentDocumentsWhere` hoặc thấy tài liệu trong thư viện. Giáo viên khác luôn sai (route trả 404, không trả 403).
 */
export async function canReadDocument(
  db: Db,
  doc: { id: string; teacherId: string; visibility: string },
  user: AuthUser | null,
): Promise<boolean> {
  if (doc.visibility === "public") return true;
  if (!user) return false;
  if (user.role === "teacher") return user.id === doc.teacherId;
  if (user.role !== "student") return false;
  const rows = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.id, doc.id), studentDocumentsWhere(user.id)))
    .limit(1);
  return rows.length > 0 || canReadDocumentViaLibrary(db, user.id, doc.id);
}
