import {
  CATALOG_MAX_DEPTH, CATALOG_PURPOSES, GRADE_TRACKS, TRACKS,
  type CatalogNode, type CatalogNodeClass, type CatalogPurpose, type ClassGrade, type Track,
} from "@ttc/core";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { findExposure } from "../assignments/exposure";
import { requireUser, type AppEnv } from "../auth/middleware";
import {
  createLibraryAssignment, dropLibraryAssignment, loadItems, nextItemOrder,
} from "../catalog/items";
import {
  cleanNodeTitle, ensurePath, foldTitle, isDescendant, nextSortOrder, nodeDepth, ownedNode, subtreeHeight, type NodeRow,
} from "../catalog/tree";
import type { Db } from "../db/client";
import { catalogItems, catalogNodes, classCatalogAccess, classes, documents, exams } from "../db/schema";
import { isObject, isUniqueViolation, isUuid, readJson } from "../util";

export const catalogRoutes = new Hono<AppEnv>();
catalogRoutes.use("*", requireUser({ roles: ["teacher"] }));

const NODE_LIMIT = 2000;
const notFound = (c: { json: (b: unknown, s: 404) => Response }) => c.json({ error: "not_found" }, 404);
const isTrack = (v: unknown): v is Track => (TRACKS as readonly unknown[]).includes(v);

/** `CatalogNode` kèm số item trực tiếp và lớp (chưa lưu trữ) mở trực tiếp, bằng hai truy vấn gộp. */
async function toNodes(db: Db, rows: NodeRow[]): Promise<CatalogNode[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [counts, open] = await Promise.all([
    db
      .select({ nodeId: catalogItems.nodeId, n: sql<number>`count(*)::int` })
      .from(catalogItems)
      .where(inArray(catalogItems.nodeId, ids))
      .groupBy(catalogItems.nodeId),
    db
      .select({ nodeId: classCatalogAccess.nodeId, classId: classCatalogAccess.classId })
      .from(classCatalogAccess)
      .innerJoin(classes, eq(classes.id, classCatalogAccess.classId))
      .where(and(inArray(classCatalogAccess.nodeId, ids), isNull(classes.archivedAt)))
      .orderBy(asc(classes.name)),
  ]);
  const count = new Map(counts.map((r) => [r.nodeId, r.n]));
  const opened = new Map<string, string[]>();
  for (const r of open) opened.set(r.nodeId, [...(opened.get(r.nodeId) ?? []), r.classId]);
  return rows.map((r) => ({
    id: r.id,
    parentId: r.parentId,
    track: r.track as Track,
    title: r.title,
    sortOrder: r.sortOrder,
    itemCount: count.get(r.id) ?? 0,
    openClassIds: opened.get(r.id) ?? [],
  }));
}

catalogRoutes.get("/", async (c) => {
  const db = c.get("db");
  const rows = await db
    .select()
    .from(catalogNodes)
    .where(eq(catalogNodes.teacherId, c.get("user").id))
    .orderBy(sql`${catalogNodes.parentId} nulls first`, asc(catalogNodes.sortOrder), asc(catalogNodes.title))
    .limit(NODE_LIMIT);
  // `sort` ổn định: giữ thứ tự cha/anh em, chỉ xếp lại theo khối.
  rows.sort((a, b) => TRACKS.indexOf(a.track as Track) - TRACKS.indexOf(b.track as Track));
  return c.json(await toNodes(db, rows));
});

catalogRoutes.post("/nodes", async (c) => {
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const title = cleanNodeTitle(body.title);
  const parentRef = body.parentId ?? null;
  if (!title || (parentRef !== null && typeof parentRef !== "string")) return c.json({ error: "invalid_body" }, 400);
  if (body.track !== undefined && !isTrack(body.track)) return c.json({ error: "invalid_body" }, 400);
  let track = body.track as Track | undefined;
  let parentId: string | null = null;
  if (parentRef !== null) {
    const parent = await ownedNode(db, teacherId, parentRef);
    if (!parent) return notFound(c);
    if (track && track !== parent.track) return c.json({ error: "invalid_body" }, 400);
    track = parent.track as Track;
    parentId = parent.id;
    if ((await nodeDepth(db, parent.id)) >= CATALOG_MAX_DEPTH) return c.json({ error: "too_deep" }, 400);
  }
  if (!track) return c.json({ error: "invalid_body" }, 400);
  try {
    const [row] = await db
      .insert(catalogNodes)
      .values({
        teacherId, track, parentId, title, searchText: foldTitle(title),
        sortOrder: await nextSortOrder(db, teacherId, track, parentId),
        createdAt: c.get("now")(),
      })
      .returning();
    return c.json((await toNodes(db, [row!]))[0], 201);
  } catch (e) {
    if (isUniqueViolation(e)) return c.json({ error: "node_title_exists" }, 409);
    throw e;
  }
});

catalogRoutes.patch("/nodes/:id", async (c) => {
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const node = await ownedNode(db, teacherId, c.req.param("id"));
  if (!node) return notFound(c);
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const set: Partial<typeof catalogNodes.$inferInsert> = {};
  if (body.title !== undefined) {
    const title = cleanNodeTitle(body.title);
    if (!title) return c.json({ error: "invalid_body" }, 400);
    set.title = title;
    set.searchText = foldTitle(title);
  }
  if (body.sortOrder !== undefined) {
    const n = body.sortOrder;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 1_000_000) return c.json({ error: "invalid_body" }, 400);
    set.sortOrder = n;
  }
  if (body.parentId !== undefined && body.parentId !== node.parentId) {
    const to = body.parentId;
    if (to !== null && typeof to !== "string") return c.json({ error: "invalid_body" }, 400);
    if (to !== null) {
      const parent = await ownedNode(db, teacherId, to);
      if (!parent) return notFound(c);
      if (parent.track !== node.track || (await isDescendant(db, node.id, parent.id))) {
        return c.json({ error: "invalid_parent" }, 400);
      }
      if ((await nodeDepth(db, parent.id)) + (await subtreeHeight(db, node.id)) > CATALOG_MAX_DEPTH) {
        return c.json({ error: "too_deep" }, 400);
      }
    }
    set.parentId = to;
    set.sortOrder ??= await nextSortOrder(db, teacherId, node.track, to);
  }
  try {
    const [row] = Object.keys(set).length
      ? await db.update(catalogNodes).set(set).where(eq(catalogNodes.id, node.id)).returning()
      : [node];
    return c.json((await toNodes(db, [row!]))[0]);
  } catch (e) {
    if (isUniqueViolation(e)) return c.json({ error: "node_title_exists" }, 409);
    throw e;
  }
});

catalogRoutes.delete("/nodes/:id", async (c) => {
  const db = c.get("db");
  const node = await ownedNode(db, c.get("user").id, c.req.param("id"));
  if (!node) return notFound(c);
  const [child] = await db.select({ id: catalogNodes.id }).from(catalogNodes).where(eq(catalogNodes.parentId, node.id)).limit(1);
  const [item] = await db.select({ id: catalogItems.id }).from(catalogItems).where(eq(catalogItems.nodeId, node.id)).limit(1);
  if (child || item) return c.json({ error: "node_not_empty" }, 409);
  await db.delete(catalogNodes).where(eq(catalogNodes.id, node.id));
  return c.body(null, 204);
});

const covers = (grade: string | null, track: string) =>
  grade !== null && (GRADE_TRACKS[grade as ClassGrade] as readonly string[]).includes(track);

catalogRoutes.get("/nodes/:id/classes", async (c) => {
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const node = await ownedNode(db, teacherId, c.req.param("id"));
  if (!node) return notFound(c);
  const rows = await db
    .select({ classId: classes.id, name: classes.name, grade: classes.grade, opened: classCatalogAccess.nodeId })
    .from(classes)
    .leftJoin(classCatalogAccess, and(eq(classCatalogAccess.classId, classes.id), eq(classCatalogAccess.nodeId, node.id)))
    .where(and(eq(classes.teacherId, teacherId), isNull(classes.archivedAt)))
    .orderBy(asc(classes.name));
  const out: CatalogNodeClass[] = rows
    .filter((r) => covers(r.grade, node.track))
    .map((r) => ({ classId: r.classId, name: r.name, grade: r.grade as ClassGrade, opened: r.opened !== null }));
  return c.json(out);
});

async function nodeAndClass(db: Db, teacherId: string, nodeId: string, classId: string) {
  const node = await ownedNode(db, teacherId, nodeId);
  if (!node || !isUuid(classId)) return null;
  const [cls] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.teacherId, teacherId)))
    .limit(1);
  return cls ? { node, cls } : null;
}

catalogRoutes.put("/nodes/:id/classes/:classId", async (c) => {
  const db = c.get("db");
  const r = await nodeAndClass(db, c.get("user").id, c.req.param("id"), c.req.param("classId"));
  if (!r) return notFound(c);
  if (!covers(r.cls.grade, r.node.track)) return c.json({ error: "grade_mismatch" }, 409);
  await db.insert(classCatalogAccess).values({ classId: r.cls.id, nodeId: r.node.id }).onConflictDoNothing();
  return c.body(null, 204);
});

catalogRoutes.delete("/nodes/:id/classes/:classId", async (c) => {
  const db = c.get("db");
  const r = await nodeAndClass(db, c.get("user").id, c.req.param("id"), c.req.param("classId"));
  if (!r) return notFound(c);
  await db
    .delete(classCatalogAccess)
    .where(and(eq(classCatalogAccess.classId, r.cls.id), eq(classCatalogAccess.nodeId, r.node.id)));
  return c.body(null, 204);
});

// ---------------------------------------------------------------- items

const isPurpose = (v: unknown): v is CatalogPurpose => (CATALOG_PURPOSES as readonly unknown[]).includes(v);

/** `{ track, titles }` hợp lệ, hoặc null. */
function parsePath(v: unknown): { track: Track; titles: string[] } | null {
  if (!isObject(v) || !isTrack(v.track) || !Array.isArray(v.titles)) return null;
  if (v.titles.length < 1 || v.titles.length > CATALOG_MAX_DEPTH) return null;
  const titles = v.titles.map(cleanNodeTitle);
  return titles.every((t): t is string => t !== null) ? { track: v.track, titles } : null;
}

async function ownedItem(db: Db, teacherId: string, id: string) {
  if (!isUuid(id)) return null;
  const [r] = await db
    .select({ item: catalogItems })
    .from(catalogItems)
    .innerJoin(catalogNodes, eq(catalogNodes.id, catalogItems.nodeId))
    .where(and(eq(catalogItems.id, id), eq(catalogNodes.teacherId, teacherId)))
    .limit(1);
  return r?.item ?? null;
}

catalogRoutes.get("/nodes/:id/items", async (c) => {
  const db = c.get("db");
  const node = await ownedNode(db, c.get("user").id, c.req.param("id"));
  if (!node) return notFound(c);
  return c.json(await loadItems(db, eq(catalogItems.nodeId, node.id)));
});

catalogRoutes.post("/items", async (c) => {
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const now = c.get("now")();
  const body = await readJson(c);
  const bad = () => c.json({ error: "invalid_body" }, 400);
  if (!isObject(body)) return bad();
  if ((body.nodeId === undefined) === (body.path === undefined)) return bad();
  if ((body.examId === undefined) === (body.documentId === undefined)) return bad();
  const path = body.path === undefined ? null : parsePath(body.path);
  if (body.path !== undefined ? !path : typeof body.nodeId !== "string") return bad();
  const ref = body.examId ?? body.documentId;
  if (typeof ref !== "string") return bad();
  const purpose = body.purpose ?? null;
  if (body.examId !== undefined ? !isPurpose(purpose) : purpose !== null) return bad();
  if (!isUuid(ref)) return notFound(c);

  let node: NodeRow | null = null;
  if (!path) {
    node = await ownedNode(db, teacherId, body.nodeId as string);
    if (!node) return notFound(c);
  }
  let exam: typeof exams.$inferSelect | null = null;
  let title: string;
  if (body.examId !== undefined) {
    [exam = null] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, ref), eq(exams.createdBy, teacherId)))
      .limit(1);
    if (!exam) return notFound(c);
    if (exam.status !== "published") return c.json({ error: "exam_not_published" }, 409);
    if (purpose !== "graded" && body.force !== true) {
      const exposed = await findExposure(db, exam.id, now, "library");
      if (exposed) return c.json({ error: "exam_answers_exposed", reason: exposed }, 409);
    }
    title = exam.title;
  } else {
    const [doc] = await db
      .select({ title: documents.title })
      .from(documents)
      .where(and(eq(documents.id, ref), eq(documents.teacherId, teacherId)))
      .limit(1);
    if (!doc) return notFound(c);
    title = doc.title;
  }

  try {
    const id = await db.transaction(async (tx) => {
      // Trong transaction: xếp trùng thì các mục vừa tạo theo `path` cũng bị huỷ.
      const nodeId = node ? node.id : await ensurePath(tx, teacherId, path!.track, path!.titles);
      const assignmentId = exam && purpose !== "graded"
        ? await createLibraryAssignment(tx, exam, teacherId, purpose as "practice" | "selftest", now)
        : null;
      const [row] = await tx
        .insert(catalogItems)
        .values({
          nodeId,
          examId: exam?.id ?? null,
          documentId: exam ? null : ref,
          assignmentId,
          purpose: purpose as CatalogPurpose | null,
          searchText: foldTitle(title),
          sortOrder: await nextItemOrder(tx, nodeId),
          createdAt: now,
        })
        .returning({ id: catalogItems.id });
      return row!.id;
    });
    return c.json((await loadItems(db, eq(catalogItems.id, id)))[0], 201);
  } catch (e) {
    if (isUniqueViolation(e)) return c.json({ error: "already_placed" }, 409);
    throw e;
  }
});

catalogRoutes.patch("/items/:id", async (c) => {
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const now = c.get("now")();
  const item = await ownedItem(db, teacherId, c.req.param("id"));
  if (!item) return notFound(c);
  const body = await readJson(c);
  const bad = () => c.json({ error: "invalid_body" }, 400);
  if (!isObject(body)) return bad();
  const set: Partial<typeof catalogItems.$inferInsert> = {};
  if (body.sortOrder !== undefined) {
    const n = body.sortOrder;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 1_000_000) return bad();
    set.sortOrder = n;
  }
  if (body.nodeId !== undefined) {
    if (typeof body.nodeId !== "string") return bad();
    const node = await ownedNode(db, teacherId, body.nodeId);
    if (!node) return notFound(c);
    set.nodeId = node.id;
  }
  let exam: typeof exams.$inferSelect | null = null;
  const purpose = body.purpose;
  if (purpose !== undefined) {
    if (!item.examId || !isPurpose(purpose)) return bad();
    if (purpose !== item.purpose) {
      set.purpose = purpose;
      if (purpose !== "graded") {
        [exam = null] = await db.select().from(exams).where(eq(exams.id, item.examId)).limit(1);
        if (exam!.status !== "published") return c.json({ error: "exam_not_published" }, 409);
        if (body.force !== true) {
          const exposed = await findExposure(db, item.examId, now, "library");
          if (exposed) return c.json({ error: "exam_answers_exposed", reason: exposed }, 409);
        }
      }
    }
  }
  try {
    if (Object.keys(set).length) {
      await db.transaction(async (tx) => {
        if (set.purpose !== undefined) {
          set.assignmentId = exam
            ? await createLibraryAssignment(tx, exam, teacherId, set.purpose as "practice" | "selftest", now)
            : null;
        }
        await tx.update(catalogItems).set(set).where(eq(catalogItems.id, item.id));
        if (set.purpose !== undefined && item.assignmentId) await dropLibraryAssignment(tx, item.assignmentId);
      });
    }
    return c.json((await loadItems(db, eq(catalogItems.id, item.id)))[0]);
  } catch (e) {
    if (isUniqueViolation(e)) return c.json({ error: "already_placed" }, 409);
    throw e;
  }
});

catalogRoutes.delete("/items/:id", async (c) => {
  const db = c.get("db");
  const item = await ownedItem(db, c.get("user").id, c.req.param("id"));
  if (!item) return notFound(c);
  await db.transaction(async (tx) => {
    await tx.delete(catalogItems).where(eq(catalogItems.id, item.id));
    if (item.assignmentId) await dropLibraryAssignment(tx, item.assignmentId);
  });
  return c.body(null, 204);
});
