import { CATALOG_TITLE_MAX, TRACK_LABELS, foldVi, type Track } from "@ttc/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { catalogNodes } from "../db/schema";
import { isUuid, stripInvisible } from "../util";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type NodeRow = typeof catalogNodes.$inferSelect;

/** Chặn CTE chạy vô hạn nếu dữ liệu lỡ có vòng (hai lần chuyển mục đồng thời). */
const WALK_LIMIT = 32;

export const foldTitle = (t: string) => foldVi(t);

export function cleanNodeTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = stripInvisible(v);
  return t && t.length <= CATALOG_TITLE_MAX ? t : null;
}

export async function ownedNode(db: Db, teacherId: string, id: string): Promise<NodeRow | null> {
  if (!isUuid(id)) return null;
  const [r] = await db
    .select()
    .from(catalogNodes)
    .where(and(eq(catalogNodes.id, id), eq(catalogNodes.teacherId, teacherId)))
    .limit(1);
  return r ?? null;
}

const rowsOf = async <T>(db: Db | Tx, q: ReturnType<typeof sql>): Promise<T[]> =>
  ((await db.execute(q)) as unknown as { rows: T[] }).rows;

/** Đường dẫn đầy đủ của nhiều mục trong một truy vấn: nhãn khối, rồi tên từng cấp tới chính mục đó. */
export async function nodePaths(db: Db, nodeIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!nodeIds.length) return out;
  const ids = sql.join(nodeIds.map((id) => sql`${id}`), sql`, `);
  const rows = await rowsOf<{ start: string; track: Track; title: string }>(
    db,
    sql`with recursive up(start, parent_id, track, title, depth) as (
      select id, parent_id, track, title, 0 from catalog_nodes where id in (${ids})
      union all
      select u.start, n.parent_id, n.track, n.title, u.depth + 1 from catalog_nodes n
        join up u on n.id = u.parent_id where u.depth < ${WALK_LIMIT}
    ) select start, track, title from up order by start, depth desc`,
  );
  for (const r of rows) {
    const path = out.get(r.start) ?? [TRACK_LABELS[r.track]];
    path.push(r.title);
    out.set(r.start, path);
  }
  return out;
}

/** Mục gốc của khối = 1. */
export async function nodeDepth(db: Db, nodeId: string): Promise<number> {
  return ((await nodePaths(db, [nodeId])).get(nodeId)?.length ?? 1) - 1;
}

/** Số cấp của cây con gốc tại `nodeId` (không có mục con = 1). */
export async function subtreeHeight(db: Db, nodeId: string): Promise<number> {
  const [r] = await rowsOf<{ h: number }>(
    db,
    sql`with recursive down(id, depth) as (
      select id, 1 from catalog_nodes where id = ${nodeId}
      union all
      select n.id, d.depth + 1 from catalog_nodes n join down d on n.parent_id = d.id where d.depth < ${WALK_LIMIT}
    ) select max(depth)::int as h from down`,
  );
  return r?.h ?? 1;
}

/** `nodeId` là chính `ancestorId` hoặc nằm dưới nó. */
export async function isDescendant(db: Db, ancestorId: string, nodeId: string): Promise<boolean> {
  const rows = await rowsOf(
    db,
    sql`with recursive up(id, parent_id, depth) as (
      select id, parent_id, 0 from catalog_nodes where id = ${nodeId}
      union all
      select n.id, n.parent_id, u.depth + 1 from catalog_nodes n join up u on n.id = u.parent_id where u.depth < ${WALK_LIMIT}
    ) select 1 as x from up where id = ${ancestorId} limit 1`,
  );
  return rows.length > 0;
}

export async function nextSortOrder(db: Db | Tx, teacherId: string, track: string, parentId: string | null): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`coalesce(max(${catalogNodes.sortOrder}), 0)::int` })
    .from(catalogNodes)
    .where(
      and(
        eq(catalogNodes.teacherId, teacherId),
        eq(catalogNodes.track, track),
        parentId ? eq(catalogNodes.parentId, parentId) : isNull(catalogNodes.parentId),
      ),
    );
  return r!.n + 1;
}

/** Tìm hoặc tạo từng cấp theo tên (không dấu); trả id mục cuối. An toàn khi hai request chạy song song. */
export async function ensurePath(db: Db | Tx, teacherId: string, track: Track, titles: string[]): Promise<string> {
  let parentId: string | null = null;
  for (const title of titles) {
    const searchText = foldTitle(title);
    const where = and(
      eq(catalogNodes.teacherId, teacherId),
      eq(catalogNodes.track, track),
      parentId ? eq(catalogNodes.parentId, parentId) : isNull(catalogNodes.parentId),
      eq(catalogNodes.searchText, searchText),
    );
    const find = async () => (await db.select({ id: catalogNodes.id }).from(catalogNodes).where(where).limit(1))[0]?.id;
    let id: string | undefined = await find();
    if (!id) {
      await db
        .insert(catalogNodes)
        .values({ teacherId, track, parentId, title, searchText, sortOrder: await nextSortOrder(db, teacherId, track, parentId) })
        .onConflictDoNothing({ target: [catalogNodes.teacherId, catalogNodes.track, catalogNodes.parentId, catalogNodes.searchText] });
      id = await find();
    }
    parentId = id!;
  }
  return parentId!;
}
