import { CATALOG_MAX_DEPTH, GRADE_TRACKS, TRACKS, type CatalogNode, type CatalogNodeClass, type ClassGrade, type Track } from "@ttc/core";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import {
  cleanNodeTitle, foldTitle, isDescendant, nextSortOrder, nodeDepth, ownedNode, subtreeHeight, type NodeRow,
} from "../catalog/tree";
import type { Db } from "../db/client";
import { catalogItems, catalogNodes, classCatalogAccess, classes } from "../db/schema";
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
