import { entryBadge, foldVi, sortCatalogEntries, type CatalogItem, type CatalogPurpose } from "@ttc/core";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { assignments, catalogItems, documents, exams } from "../db/schema";
import { loadSettings } from "../settings/load";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type ExamRow = typeof exams.$inferSelect;

/**
 * Assignment ẩn (audience 'library') cho một đề ôn tập / thi thử trong thư viện: không có target, không giới hạn lượt.
 * Ôn tập không tính giờ, không trộn; thi thử theo thời lượng của đề và cài đặt trộn của giáo viên.
 */
export async function createLibraryAssignment(
  tx: Tx,
  exam: ExamRow,
  teacherId: string,
  purpose: "practice" | "selftest",
  now: Date,
): Promise<string> {
  const test = purpose === "selftest";
  const defaults = test ? (await loadSettings(tx as unknown as Db, teacherId, { zaloUrl: null })).defaults : null;
  const [a] = await tx
    .insert(assignments)
    .values({
      examId: exam.id,
      teacherId,
      audience: "library",
      mode: test ? "test" : "practice",
      durationMinutes: test ? exam.durationMinutes : null,
      opensAt: now,
      dueAt: null,
      maxAttempts: null,
      shuffleQuestions: defaults?.shuffle ?? false,
      shuffleChoices: defaults?.shuffleChoices ?? false,
      reveal: "after_submit",
      createdAt: now,
    })
    .returning({ id: assignments.id });
  return a!.id;
}

/** Xoá assignment ẩn không còn item trỏ tới, trừ khi đã có lượt làm (giữ để học sinh còn xem lại kết quả). */
export async function dropLibraryAssignment(tx: Tx, assignmentId: string): Promise<void> {
  await tx
    .delete(assignments)
    .where(
      and(
        eq(assignments.id, assignmentId),
        eq(assignments.audience, "library"),
        sql`not exists (select 1 from attempts a where a.assignment_id = ${assignmentId})`,
      ),
    );
}

/** Gọi sau khi đổi tên / thời lượng đề. */
export async function syncExamLibrary(db: Db, examId: string): Promise<void> {
  const [e] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
  if (!e) return;
  await db.update(catalogItems).set({ searchText: foldVi(e.title) }).where(eq(catalogItems.examId, examId));
  await db
    .update(assignments)
    .set({ durationMinutes: e.durationMinutes })
    .where(
      inArray(
        assignments.id,
        db
          .select({ id: sql<string>`${catalogItems.assignmentId}` })
          .from(catalogItems)
          .where(and(eq(catalogItems.examId, examId), eq(catalogItems.purpose, "selftest"))),
      ),
    );
}

export async function syncDocumentLibrary(db: Db, documentId: string): Promise<void> {
  const [d] = await db.select({ title: documents.title }).from(documents).where(eq(documents.id, documentId)).limit(1);
  if (d) await db.update(catalogItems).set({ searchText: foldVi(d.title) }).where(eq(catalogItems.documentId, documentId));
}

/** `CatalogItem[]` cho giáo viên, theo thứ tự sắp xếp của mục. */
export async function loadItems(db: Db, where: SQL, limit = 500): Promise<CatalogItem[]> {
  const rows = await db
    .select({
      item: catalogItems,
      examTitle: exams.title,
      examCode: exams.code,
      docTitle: documents.title,
      category: documents.category,
      hasEssay: sql<boolean>`exists (select 1 from questions q where q.exam_id = ${catalogItems.examId} and q.type = 'essay')`,
    })
    .from(catalogItems)
    .leftJoin(exams, eq(exams.id, catalogItems.examId))
    .leftJoin(documents, eq(documents.id, catalogItems.documentId))
    .where(where)
    .orderBy(asc(catalogItems.sortOrder), asc(catalogItems.createdAt), asc(catalogItems.id))
    .limit(limit);
  const mapped = rows.map(({ item, examTitle, examCode, docTitle, category, hasEssay }) => {
    const purpose = item.purpose as CatalogPurpose | null;
    return {
      id: item.id,
      nodeId: item.nodeId,
      kind: (item.examId ? "exam" : "document") as "exam" | "document",
      examId: item.examId,
      documentId: item.documentId,
      title: examTitle ?? docTitle ?? "",
      code: examCode,
      purpose,
      category,
      badge: purpose ? entryBadge({ kind: "exam", purpose, hasEssay }) : entryBadge({ kind: "document", category: category ?? "" }),
      sortOrder: item.sortOrder,
    };
  });
  return sortCatalogEntries(mapped).map(({ code: _code, ...rest }) => rest);
}

export async function nextItemOrder(tx: Tx, nodeId: string): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`coalesce(max(${catalogItems.sortOrder}), 0)::int` })
    .from(catalogItems)
    .where(eq(catalogItems.nodeId, nodeId));
  return r!.n + 1;
}
