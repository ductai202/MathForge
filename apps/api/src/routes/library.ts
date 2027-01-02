import {
  LIBRARY_FILTERS, TRACKS, TRACK_LABELS, entryBadge, entryFilter, foldVi, isBlank, sortCatalogEntries,
  type CatalogPurpose, type DocKind, type LibraryDocument, type LibraryExam, type LibraryFilter, type LibraryItemView,
  type LibrarySearchHit, type LibrarySearchResult, type StudentAssignment, type StudentCatalogNode,
  type StudentLibraryNode, type StudentLibraryTree, type Track,
} from "@ttc/core";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { buildStudentAssignments, visibleToStudent } from "../assignments/student-view";
import { finalizeExpired } from "../attempts/finalize";
import { createAttempt } from "../attempts/ops";
import type { AppEnv } from "../auth/middleware";
import { canSeeNode, unlockedTracks, visibleItem, visibleItemsWhere, visibleNodeIds } from "../catalog/access";
import { nodePaths } from "../catalog/tree";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, catalogItems, catalogNodes, documents, exams, questions } from "../db/schema";
import { fileUrl } from "../documents/view";
import { isUniqueViolation } from "../util";

/**
 * Thư viện của học sinh (gắn dưới `/me/library`, đã yêu cầu vai trò học sinh). Mọi truy vấn lọc qua
 * `catalog/access.ts`; không được xem, không tồn tại hay id sai dạng đều là 404 như nhau.
 */
export const libraryRoutes = new Hono<AppEnv>();
libraryRoutes.use("*", async (c, next) => {
  await next();
  c.res.headers.set("Cache-Control", "private, no-store");
});

const TREE_LIMIT = 2000;
const ITEMS_LIMIT = 200;
const SEARCH_LIMIT = 50;
/** Số ứng viên mỗi loại trước khi lọc theo loại và cắt còn `SEARCH_LIMIT`. */
const SEARCH_SCAN = 500;
const NOT_FOUND = { error: "not_found" } as const;

type NodeRecord = { id: string; parent_id: string | null; track: Track; title: string; sort_order: number; opened: boolean };

const emptyCounts = () => ({ documents: 0, practice: 0, selftest: 0 });

/** Số item trực tiếp học sinh thấy (không đếm bài lấy điểm, không đếm đề nháp), một truy vấn. */
async function countItems(db: Db, studentId: string, nodeIds: string[]) {
  const out = new Map<string, StudentCatalogNode["counts"]>();
  if (!nodeIds.length) return out;
  const rows = await db
    .select({
      nodeId: catalogItems.nodeId,
      documents: sql<number>`count(*) filter (where ${catalogItems.documentId} is not null)::int`,
      practice: sql<number>`count(*) filter (where ${catalogItems.purpose} = 'practice')::int`,
      selftest: sql<number>`count(*) filter (where ${catalogItems.purpose} = 'selftest')::int`,
    })
    .from(catalogItems)
    .where(and(inArray(catalogItems.nodeId, nodeIds), visibleItemsWhere(studentId)))
    .groupBy(catalogItems.nodeId);
  for (const { nodeId, ...counts } of rows) out.set(nodeId, counts);
  return out;
}

const toCatalogNode = (r: NodeRecord, counts: Map<string, StudentCatalogNode["counts"]>): StudentCatalogNode => ({
  id: r.id,
  parentId: r.parent_id,
  track: r.track,
  title: r.title,
  sortOrder: r.sort_order,
  opened: r.opened,
  counts: counts.get(r.id) ?? emptyCounts(),
});

libraryRoutes.get("/", async (c) => {
  const db = c.get("db");
  const studentId = c.get("user").id;
  // Mục được xem, cộng tổ tiên của chúng (chỉ để dựng cây).
  const res = await db.execute(sql`with recursive vis as (${visibleNodeIds(studentId)}),
    tree(id, parent_id) as (
      select id, parent_id from catalog_nodes where id in (select id from vis)
      union
      select p.id, p.parent_id from catalog_nodes p join tree t on p.id = t.parent_id
    )
    select n.id, n.parent_id, n.track, n.title, n.sort_order, (n.id in (select id from vis)) as opened
    from catalog_nodes n where n.id in (select id from tree)
    order by n.track, n.sort_order, n.title limit ${TREE_LIMIT}`);
  const rows = (res as unknown as { rows: NodeRecord[] }).rows;
  const [unlocked, counts] = await Promise.all([
    unlockedTracks(db, studentId),
    countItems(db, studentId, rows.filter((r) => r.opened).map((r) => r.id)),
  ]);
  const out: StudentLibraryTree = {
    tracks: TRACKS.map((track) => ({ track, label: TRACK_LABELS[track], unlocked: unlocked.includes(track) })),
    nodes: rows.map((r) => toCatalogNode(r, counts)),
  };
  return c.json(out);
});

// ---------------------------------------------------------------- đề và tài liệu trong một mục

const itemColumns = {
  id: catalogItems.id,
  purpose: catalogItems.purpose,
  examId: catalogItems.examId,
  documentId: catalogItems.documentId,
  assignmentId: catalogItems.assignmentId,
  examTitle: exams.title,
  examCode: exams.code,
  sortOrder: catalogItems.sortOrder,
  docTitle: documents.title,
  category: documents.category,
  kind: documents.kind,
  pageCount: documents.pageCount,
  videoUrl: documents.videoUrl,
  videoMinutes: documents.videoMinutes,
  durationMinutes: assignments.durationMinutes,
};

/** `where` của người gọi phải gồm `visibleItemsWhere`. */
const selectItems = (db: Db, where: SQL) =>
  db
    .select(itemColumns)
    .from(catalogItems)
    .leftJoin(exams, eq(exams.id, catalogItems.examId))
    .leftJoin(documents, eq(documents.id, catalogItems.documentId))
    .leftJoin(assignments, eq(assignments.id, catalogItems.assignmentId))
    .where(where)
    .orderBy(asc(catalogItems.sortOrder), asc(catalogItems.createdAt), asc(catalogItems.id))
    .limit(ITEMS_LIMIT);
type ItemRecord = Awaited<ReturnType<typeof selectItems>>[number];

const toDocument = (r: ItemRecord): LibraryDocument => ({
  itemId: r.id,
  documentId: r.documentId!,
  title: r.docTitle!,
  category: r.category!,
  badge: entryBadge({ kind: "document", category: r.category! }),
  kind: r.kind as DocKind,
  pageCount: r.pageCount,
  videoUrl: r.videoUrl,
  videoMinutes: r.videoMinutes,
  fileUrl: r.kind === "pdf" ? fileUrl(r.documentId!) : null,
});

/** Đề ôn tập / thi thử kèm lượt đang làm và điểm cao nhất của em: 3 truy vấn cho cả danh sách. */
async function toExams(db: Db, studentId: string, rows: ItemRecord[]): Promise<LibraryExam[]> {
  if (!rows.length) return [];
  const [counts, mine] = await Promise.all([
    db
      .select({ examId: questions.examId, n: sql<number>`count(*)::int`, essays: sql<number>`(count(*) filter (where ${questions.type} = 'essay'))::int` })
      .from(questions)
      .where(inArray(questions.examId, rows.map((r) => r.examId!)))
      .groupBy(questions.examId),
    db
      .select()
      .from(attempts)
      .where(and(eq(attempts.studentId, studentId), inArray(attempts.assignmentId, rows.map((r) => r.assignmentId!)))),
  ]);
  const open = mine.filter((a) => a.status === "in_progress");
  const answers = open.length
    ? await db
        .select({ attemptId: attemptAnswers.attemptId, response: attemptAnswers.response })
        .from(attemptAnswers)
        .where(inArray(attemptAnswers.attemptId, open.map((a) => a.id)))
    : [];
  const questionCount = new Map(counts.map((r) => [r.examId, r.n]));
  const hasEssay = new Map(counts.map((r) => [r.examId, r.essays > 0]));
  const mapped = rows.map((r) => {
    const att = mine.filter((a) => a.assignmentId === r.assignmentId);
    const cur = att.find((a) => a.status === "in_progress");
    const best = att.filter((a) => a.status === "submitted").sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    const purpose = r.purpose as "practice" | "selftest";
    return {
      kind: "exam" as const,
      code: r.examCode,
      sortOrder: r.sortOrder,
      itemId: r.id,
      examId: r.examId!,
      title: r.examTitle!,
      purpose,
      badge: entryBadge({ kind: "exam", purpose, hasEssay: hasEssay.get(r.examId!) ?? false }),
      questionCount: questionCount.get(r.examId!) ?? 0,
      hasEssay: hasEssay.get(r.examId!) ?? false,
      durationMinutes: r.durationMinutes,
      current: cur
        ? { attemptId: cur.id, answered: answers.filter((x) => x.attemptId === cur.id && !isBlank(x.response as never)).length }
        : null,
      best: best ? { attemptId: best.id, score: best.score ?? 0, maxScore: best.maxScore } : null,
    };
  });
  return sortCatalogEntries(mapped).map(({ kind: _k, code: _c, sortOrder: _s, ...rest }) => rest);
}

/** Bài kiểm tra lấy điểm đang được giao cho em (chưa quá hạn) trên các đề `graded` của mục. */
async function gradedAssignments(
  db: Db,
  studentId: string,
  teacherId: string,
  examIds: string[],
  now: Date,
): Promise<StudentAssignment[]> {
  if (!examIds.length) return [];
  const rows = await db
    .select()
    .from(assignments)
    .where(
      and(
        visibleToStudent(studentId, now, db),
        inArray(assignments.examId, examIds),
        eq(assignments.teacherId, teacherId),
        eq(assignments.mode, "test"),
        sql`(${assignments.dueAt} is null or ${assignments.dueAt} > ${now.toISOString()}::timestamptz)`,
      ),
    )
    .orderBy(sql`${assignments.dueAt} asc nulls last`, asc(assignments.createdAt), asc(assignments.id))
    .limit(20);
  if (!rows.length) return [];
  const out = await buildStudentAssignments(db, studentId, rows, now);
  return out.map(({ description: _d, reveal: _r, shuffleQuestions: _sq, shuffleChoices: _sc, hasEssay: _he, ...a }) => a);
}

libraryRoutes.get("/nodes/:id", async (c) => {
  const db = c.get("db");
  const studentId = c.get("user").id;
  const id = c.req.param("id");
  if (!(await canSeeNode(db, studentId, id))) return c.json(NOT_FOUND, 404);
  const now = c.get("now")();
  await finalizeExpired(db, { studentId }, now);
  const [[node], children, items, paths] = await Promise.all([
    db.select().from(catalogNodes).where(eq(catalogNodes.id, id)).limit(1),
    db
      .select()
      .from(catalogNodes)
      .where(and(eq(catalogNodes.parentId, id), sql`${catalogNodes.id} in (${visibleNodeIds(studentId)})`))
      .orderBy(asc(catalogNodes.sortOrder), asc(catalogNodes.title)),
    selectItems(db, and(eq(catalogItems.nodeId, id), visibleItemsWhere(studentId))!),
    nodePaths(db, [id]),
  ]);
  const [counts, ownExams, graded] = await Promise.all([
    countItems(db, studentId, children.map((n) => n.id)),
    toExams(db, studentId, items.filter((r) => r.purpose === "practice" || r.purpose === "selftest")),
    gradedAssignments(db, studentId, node!.teacherId, items.filter((r) => r.purpose === "graded").map((r) => r.examId!), now),
  ]);
  const out: StudentLibraryNode = {
    node: { id: node!.id, track: node!.track as Track, title: node!.title, path: paths.get(id)! },
    children: children.map((n) =>
      toCatalogNode(
        { id: n.id, parent_id: n.parentId, track: n.track as Track, title: n.title, sort_order: n.sortOrder, opened: true },
        counts,
      )),
    graded,
    documents: items.filter((r) => r.documentId).map(toDocument),
    practice: ownExams.filter((e) => e.purpose === "practice"),
    selftest: ownExams.filter((e) => e.purpose === "selftest"),
  };
  return c.json(out);
});

// ---------------------------------------------------------------- link trực tiếp, bắt đầu làm

libraryRoutes.get("/items/:id", async (c) => {
  const db = c.get("db");
  const studentId = c.get("user").id;
  const item = await visibleItem(db, studentId, c.req.param("id"));
  if (!item) return c.json(NOT_FOUND, 404);
  await finalizeExpired(db, { studentId }, c.get("now")());
  const [[row], paths] = await Promise.all([
    selectItems(db, and(eq(catalogItems.id, item.id), visibleItemsWhere(studentId))!),
    nodePaths(db, [item.nodeId]),
  ]);
  if (!row) return c.json(NOT_FOUND, 404);
  const base = { nodeId: item.nodeId, path: paths.get(item.nodeId)! };
  const out: LibraryItemView = row.documentId
    ? { ...base, kind: "document", document: toDocument(row) }
    : { ...base, kind: "exam", exam: (await toExams(db, studentId, [row]))[0]! };
  return c.json(out);
});

const openAttempt = async (db: Db, assignmentId: string, studentId: string) =>
  (
    await db
      .select({ id: attempts.id })
      .from(attempts)
      .where(and(eq(attempts.assignmentId, assignmentId), eq(attempts.studentId, studentId), eq(attempts.status, "in_progress")))
      .limit(1)
  )[0];

libraryRoutes.post("/items/:id/attempts", async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  const item = await visibleItem(db, studentId, c.req.param("id"));
  if (!item?.assignmentId) return c.json(NOT_FOUND, 404);
  const id = item.assignmentId;
  await finalizeExpired(db, { studentId, assignmentId: id }, now);
  const [asg] = await db.select().from(assignments).where(and(eq(assignments.id, id), eq(assignments.audience, "library"))).limit(1);
  if (!asg) return c.json(NOT_FOUND, 404);
  const mode = asg.mode as StudentAssignment["mode"];

  const open = await openAttempt(db, id, studentId);
  if (open) return c.json({ attemptId: open.id, mode }, 200);
  const [{ n }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(attempts)
    .where(and(eq(attempts.assignmentId, id), eq(attempts.studentId, studentId)))) as [{ n: number }];
  try {
    const attemptId = await createAttempt(db, asg, { studentId }, n + 1, now, c.get("rand"));
    return c.json({ attemptId, mode }, 201);
  } catch (e) {
    // Hai request bắt đầu đồng thời: request thua trả attempt đang mở của request thắng.
    if (!isUniqueViolation(e)) throw e;
    const winner = await openAttempt(db, id, studentId);
    if (!winner) throw e;
    return c.json({ attemptId: winner.id, mode }, 200);
  }
});

// ---------------------------------------------------------------- tìm kiếm

const isFilter = (v: string): v is LibraryFilter => LIBRARY_FILTERS.some((f) => f.key === v);

libraryRoutes.get("/search", async (c) => {
  const db = c.get("db");
  const studentId = c.get("user").id;
  const raw = c.req.query("q") ?? "";
  const filter = c.req.query("filter") ?? "all";
  const track = c.req.query("track");
  if (!isFilter(filter) || (track !== undefined && !(TRACKS as readonly string[]).includes(track))) {
    return c.json({ error: "invalid_query" }, 400);
  }
  const q = foldVi(raw);
  const out: LibrarySearchResult = { q: raw, hits: [] };
  if (q.length < 2 || q.length > 100) return c.json(out);
  const escaped = q.replace(/[\\%_]/g, "\\$&");
  const like = `%${escaped}%`;
  const prefix = `${escaped}%`;
  const inTrack = track ? eq(catalogNodes.track, track) : undefined;

  const [nodes, items] = await Promise.all([
    db
      .select({ id: catalogNodes.id, title: catalogNodes.title, searchText: catalogNodes.searchText })
      .from(catalogNodes)
      .where(and(sql`${catalogNodes.searchText} like ${like}`, sql`${catalogNodes.id} in (${visibleNodeIds(studentId)})`, inTrack))
      .orderBy(sql`(${catalogNodes.searchText} like ${prefix}) desc`, asc(catalogNodes.searchText), asc(catalogNodes.id))
      .limit(SEARCH_SCAN),
    db
      .select({
        id: catalogItems.id,
        nodeId: catalogItems.nodeId,
        purpose: catalogItems.purpose,
        searchText: catalogItems.searchText,
        examTitle: exams.title,
        docTitle: documents.title,
        category: documents.category,
      })
      .from(catalogItems)
      .innerJoin(catalogNodes, eq(catalogNodes.id, catalogItems.nodeId))
      .leftJoin(exams, eq(exams.id, catalogItems.examId))
      .leftJoin(documents, eq(documents.id, catalogItems.documentId))
      .where(and(
        sql`${catalogItems.searchText} like ${like}`,
        sql`${catalogItems.purpose} is distinct from 'graded'`,
        visibleItemsWhere(studentId),
        inTrack,
      ))
      .orderBy(sql`(${catalogItems.searchText} like ${prefix}) desc`, asc(catalogItems.searchText), asc(catalogItems.id))
      .limit(SEARCH_SCAN),
  ]);
  const paths = await nodePaths(db, [...new Set([...nodes.map((n) => n.id), ...items.map((i) => i.nodeId)])]);

  const found: (LibrarySearchHit & { starts: boolean })[] = [
    ...nodes.map((n) => ({
      type: "node" as const,
      nodeId: n.id,
      itemId: null,
      title: n.title,
      path: paths.get(n.id)!.slice(0, -1),
      badge: entryBadge({ kind: "node" }),
      filter: entryFilter({ kind: "node" }),
      starts: n.searchText.startsWith(q),
    })),
    ...items.map((i) => {
      const ref = i.purpose
        ? ({ kind: "exam", purpose: i.purpose as CatalogPurpose } as const)
        : ({ kind: "document", category: i.category! } as const);
      return {
        type: "item" as const,
        nodeId: i.nodeId,
        itemId: i.id,
        title: i.examTitle ?? i.docTitle!,
        path: paths.get(i.nodeId)!,
        badge: entryBadge(ref),
        filter: entryFilter(ref),
        starts: i.searchText.startsWith(q),
      };
    }),
  ];
  const byPath = (a: LibrarySearchHit, b: LibrarySearchHit) =>
    a.path.join(" › ").localeCompare(b.path.join(" › "), "vi", { numeric: true }) || a.title.localeCompare(b.title, "vi");
  out.hits = found
    .filter((h) => filter === "all" || h.filter === filter)
    .sort((a, b) => Number(b.starts) - Number(a.starts) || byPath(a, b))
    .slice(0, SEARCH_LIMIT)
    .map(({ starts: _s, ...hit }) => hit);
  return c.json(out);
});
