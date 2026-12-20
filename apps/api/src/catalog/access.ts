import { GRADE_TRACKS, tracksForGrades, type ClassGrade, type Track } from "@ttc/core";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { catalogItems, catalogNodes, classMembers, classes } from "../db/schema";
import { isUuid } from "../util";

/**
 * Quyền xem thư viện của học sinh. `visibleNodeIds` là **quy tắc duy nhất**; mọi thứ khác trong file chỉ áp nó.
 * Tên bảng/cột viết tay: Drizzle bỏ tiền tố bảng trong truy vấn một bảng nên subquery dễ bám nhầm cột.
 */

/** Bảng (khối lớp, khối nội dung) dựng từ `GRADE_TRACKS`. */
const gradeTrackValues = (): SQL =>
  sql.join(
    Object.entries(GRADE_TRACKS).flatMap(([grade, tracks]) => tracks.map((track) => sql`(${grade}::text, ${track}::text)`)),
    sql`, `,
  );

/**
 * Subquery một cột `id`: mục được mở cho một lớp `active`, chưa lưu trữ của học sinh, đúng giáo viên của lớp và
 * đúng khối lớp được xem, cộng mọi mục con. Dùng dạng `id in (${visibleNodeIds(s)})`.
 */
export function visibleNodeIds(studentId: string): SQL {
  return sql`with recursive gt(grade, track) as (values ${gradeTrackValues()}),
  opened as (
    select n.id from class_catalog_access cca
      join classes cl on cl.id = cca.class_id and cl.archived_at is null
      join class_members cm on cm.class_id = cl.id and cm.user_id = ${studentId} and cm.status = 'active'
      join catalog_nodes n on n.id = cca.node_id and n.teacher_id = cl.teacher_id
      join gt on gt.grade = cl.grade and gt.track = n.track
    union
    select c.id from catalog_nodes c join opened o on c.parent_id = o.id
  ) select id from opened`;
}

export async function unlockedTracks(db: Db, studentId: string): Promise<Track[]> {
  const rows = await db
    .select({ grade: classes.grade })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(and(eq(classMembers.userId, studentId), eq(classMembers.status, "active"), isNull(classes.archivedAt)));
  return tracksForGrades(rows.map((r) => r.grade as ClassGrade | null));
}

export async function canSeeNode(db: Db, studentId: string, nodeId: string): Promise<boolean> {
  if (!isUuid(nodeId)) return false;
  const rows = await db
    .select({ id: catalogNodes.id })
    .from(catalogNodes)
    .where(and(eq(catalogNodes.id, nodeId), sql`${catalogNodes.id} in (${visibleNodeIds(studentId)})`))
    .limit(1);
  return rows.length > 0;
}

/** Điều kiện trên `catalog_items` cho danh sách và tìm kiếm: mục được xem, đề (nếu là đề) đã xuất bản. */
export const visibleItemsWhere = (studentId: string): SQL =>
  sql`(catalog_items.node_id in (${visibleNodeIds(studentId)}) and (catalog_items.exam_id is null or exists (
    select 1 from exams e where e.id = catalog_items.exam_id and e.status = 'published')))`;

export type VisibleItem = typeof catalogItems.$inferSelect & { track: Track };

/** Một đề/tài liệu mở bằng link trực tiếp. Bài kiểm tra lấy điểm (`graded`) chỉ hiện trong trang mục. */
export async function visibleItem(db: Db, studentId: string, itemId: string): Promise<VisibleItem | null> {
  if (!isUuid(itemId)) return null;
  const [r] = await db
    .select({ item: catalogItems, track: catalogNodes.track })
    .from(catalogItems)
    .innerJoin(catalogNodes, eq(catalogNodes.id, catalogItems.nodeId))
    .where(and(eq(catalogItems.id, itemId), sql`${catalogItems.purpose} is distinct from 'graded'`, visibleItemsWhere(studentId)))
    .limit(1);
  return r ? { ...r.item, track: r.track as Track } : null;
}

export async function canReadDocumentViaLibrary(db: Db, studentId: string, documentId: string): Promise<boolean> {
  if (!isUuid(documentId)) return false;
  const rows = await db
    .select({ id: catalogItems.id })
    .from(catalogItems)
    .where(and(eq(catalogItems.documentId, documentId), visibleItemsWhere(studentId)))
    .limit(1);
  return rows.length > 0;
}
