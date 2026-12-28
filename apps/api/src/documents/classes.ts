import type { DocVisibility } from "@ttc/core";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { classes, documentClasses } from "../db/schema";
import { isUuid } from "../util";

export const DOC_CLASSES_MAX = 50;

/**
 * Chuẩn hoá và kiểm tra danh sách lớp đích theo mức người xem:
 * - `class`: 1..50 UUID lớp, tất cả thuộc `teacherId`, gộp trùng.
 * - mức khác: không được gửi lớp (trả `[]`); nếu gửi danh sách khác rỗng hoặc sai kiểu → `undefined`.
 * Trả `undefined` khi không hợp lệ.
 */
export async function resolveClassIds(
  db: Db,
  teacherId: string,
  visibility: DocVisibility,
  raw: unknown,
): Promise<string[] | undefined> {
  if (visibility !== "class") {
    if (raw === undefined || raw === null) return [];
    if (Array.isArray(raw) && raw.length === 0) return [];
    return undefined;
  }
  if (!Array.isArray(raw)) return undefined;
  if (raw.length < 1 || raw.length > DOC_CLASSES_MAX) return undefined;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string" || !isUuid(item)) return undefined;
    if (!seen.has(item)) {
      seen.add(item);
      ids.push(item);
    }
  }
  if (ids.length < 1 || ids.length > DOC_CLASSES_MAX) return undefined;
  const owned = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.teacherId, teacherId), inArray(classes.id, ids)));
  return owned.length === ids.length ? ids : undefined;
}

/** Ghi đè danh sách lớp của một tài liệu trong transaction `tx`. */
export async function setDocumentClasses(
  tx: Pick<Db, "delete" | "insert">,
  documentId: string,
  classIds: string[],
): Promise<void> {
  await tx.delete(documentClasses).where(eq(documentClasses.documentId, documentId));
  if (classIds.length > 0) {
    await tx
      .insert(documentClasses)
      .values(classIds.map((classId) => ({ documentId, classId })))
      .onConflictDoNothing();
  }
}

/** Đọc danh sách lớp của nhiều tài liệu, mỗi tài liệu sắp theo tên lớp tăng dần. */
export async function classesOf(
  db: Db,
  documentIds: string[],
): Promise<Map<string, { id: string; name: string }[]>> {
  const out = new Map<string, { id: string; name: string }[]>();
  if (documentIds.length === 0) return out;
  const rows = await db
    .select({
      documentId: documentClasses.documentId,
      id: classes.id,
      name: classes.name,
    })
    .from(documentClasses)
    .innerJoin(classes, eq(classes.id, documentClasses.classId))
    .where(inArray(documentClasses.documentId, documentIds))
    .orderBy(asc(classes.name), asc(classes.id));
  for (const r of rows) {
    const list = out.get(r.documentId);
    if (list) list.push({ id: r.id, name: r.name });
    else out.set(r.documentId, [{ id: r.id, name: r.name }]);
  }
  return out;
}
