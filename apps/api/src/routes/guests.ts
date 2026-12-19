/** Danh sách khách của giáo viên: tìm kiếm, lọc theo link/trạng thái, đánh dấu đã gọi. SĐT chỉ trả cho giáo viên sở hữu. */
import { formatPhone, normalizePhone, type GuestListView, type GuestRow, type GuestStatus } from "@ttc/core";
import { and, desc, eq, ilike, like, sql, type SQL } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { parseSheetFormat, sheetResponse } from "../export/respond";
import { guestsSheet, ymdVn } from "../export/sheets";
import { finalizeExpired } from "../attempts/finalize";
import { attempts, guestLinks, guests } from "../db/schema";
import { isObject, isUuid, readJson } from "../util";

export const guestRoutes = new Hono<AppEnv>();
guestRoutes.use("*", requireUser({ roles: ["teacher"] }));

const STATUSES: GuestStatus[] = ["new", "wants_callback", "called_enrolled", "called_pending"];
const isStatus = (s: unknown): s is GuestStatus => typeof s === "string" && (STATUSES as string[]).includes(s);
const SETTABLE: GuestStatus[] = ["called_enrolled", "called_pending"];
const PAGE_SIZE = 50;
/** Trần số dòng của file xuất: một giáo viên không có chừng ấy khách, đủ để Worker không phải dựng file vô hạn. */
export const GUEST_EXPORT_MAX = 5000;
const esc = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

const select = {
  id: guests.id,
  name: guests.name,
  phone: guests.phone,
  school: guests.school,
  grade: guests.grade,
  linkId: guests.linkId,
  linkName: guestLinks.name,
  src: guests.src,
  attemptId: attempts.id,
  score: attempts.score,
  maxScore: attempts.maxScore,
  startedAt: guests.createdAt,
  submittedAt: attempts.submittedAt,
  status: guests.status,
  callbackRequestedAt: guests.callbackRequestedAt,
};

function toRow(r: {
  id: string; name: string; phone: string; school: string | null; grade: string | null; linkId: string;
  linkName: string; src: string | null; attemptId: string | null; score: number | null; maxScore: number | null;
  startedAt: Date; submittedAt: Date | null; status: string; callbackRequestedAt: Date | null;
}): GuestRow {
  const done = r.submittedAt !== null;
  return {
    id: r.id,
    name: r.name,
    phone: formatPhone(r.phone),
    school: r.school,
    grade: r.grade,
    linkId: r.linkId,
    linkName: r.linkName,
    src: r.src,
    attemptId: r.attemptId,
    score: done ? r.score : null,
    maxScore: done ? r.maxScore : null,
    startedAt: r.startedAt.toISOString(),
    submittedAt: r.submittedAt?.toISOString() ?? null,
    status: r.status as GuestStatus,
    callbackRequestedAt: r.callbackRequestedAt?.toISOString() ?? null,
  };
}

/** Bộ lọc dùng chung cho danh sách và xuất file; trả `Response` lỗi khi tham số sai hoặc link của người khác. */
async function parseFilter(c: Context<AppEnv>) {
  const db = c.get("db");
  const me = c.get("user").id;
  const status = c.req.query("status");
  if (status !== undefined && status !== "" && !isStatus(status)) return { err: c.json({ error: "invalid_body" }, 400) };
  const link = c.req.query("link");
  if (link) {
    if (!isUuid(link)) return { err: c.json({ error: "not_found" }, 404) };
    const [l] = await db
      .select({ id: guestLinks.id })
      .from(guestLinks)
      .where(and(eq(guestLinks.id, link), eq(guestLinks.teacherId, me)))
      .limit(1);
    if (!l) return { err: c.json({ error: "not_found" }, 404) };
  }
  const q = (c.req.query("q") ?? "").trim().slice(0, 80);
  const rawDigits = q.replace(/\D/g, "");
  // "+84 987 …" / "84987…" tìm được SĐT lưu dạng 0987…; "84…" ngắn không kèm "+" vẫn là chuỗi con thường.
  const digits = normalizePhone(q) ?? (/^\+\s*84/.test(q) ? `0${rawDigits.slice(2)}` : rawDigits);
  // Khách bỏ dở quá deadline + 30 giây: chốt trước để cột điểm không trống.
  await finalizeExpired(db, { teacherId: me }, c.get("now")());
  const conds: (SQL | undefined)[] = [eq(guests.teacherId, me)];
  if (link) conds.push(eq(guests.linkId, link));
  if (q) conds.push(digits.length >= 3 ? like(guests.phone, `%${digits}%`) : ilike(guests.name, `%${esc(q)}%`));
  return { err: null, status: status ? (status as GuestStatus) : undefined, scope: and(...conds) };
}

guestRoutes.get("/export", async (c) => {
  const db = c.get("db");
  const format = parseSheetFormat(c.req.query("format"));
  if (!format) return c.json({ error: "invalid_query" }, 400);
  const f = await parseFilter(c);
  if (f.err) return f.err;
  const rows = await db
    .select(select)
    .from(guests)
    .innerJoin(guestLinks, eq(guestLinks.id, guests.linkId))
    .leftJoin(attempts, eq(attempts.guestId, guests.id))
    .where(and(f.scope, f.status ? eq(guests.status, f.status) : undefined))
    .orderBy(desc(guests.createdAt), desc(guests.id))
    .limit(GUEST_EXPORT_MAX);
  return sheetResponse(format, `khach-${ymdVn(c.get("now")())}`, [guestsSheet(rows.map(toRow))]);
});

guestRoutes.get("/", async (c) => {
  const db = c.get("db");
  const f = await parseFilter(c);
  if (f.err) return f.err;
  const { status, scope } = f;
  const pageNum = Number.parseInt(c.req.query("page") ?? "1", 10);
  const page = Number.isFinite(pageNum) && pageNum >= 1 ? Math.min(pageNum, 100_000) : 1;

  const [counts] = await db
    .select({
      all: sql<number>`count(*)::int`,
      wants_callback: sql<number>`count(*) filter (where ${guests.status} = 'wants_callback')::int`,
      new: sql<number>`count(*) filter (where ${guests.status} = 'new')::int`,
      filtered: sql<number>`count(*) filter (where ${status ? sql`${guests.status} = ${status}` : sql`true`})::int`,
    })
    .from(guests)
    .where(scope);

  const rows = await db
    .select(select)
    .from(guests)
    .innerJoin(guestLinks, eq(guestLinks.id, guests.linkId))
    .leftJoin(attempts, eq(attempts.guestId, guests.id))
    .where(and(scope, status ? eq(guests.status, status) : undefined))
    .orderBy(desc(guests.createdAt), desc(guests.id))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const out: GuestListView = {
    total: counts!.filtered,
    counts: { all: counts!.all, wants_callback: counts!.wants_callback, new: counts!.new },
    page,
    pageSize: PAGE_SIZE,
    rows: rows.map(toRow),
  };
  return c.json(out);
});

guestRoutes.patch("/:id", async (c) => {
  const db = c.get("db");
  const me = c.get("user").id;
  const id = c.req.param("id");
  const body = await readJson(c);
  if (!isObject(body) || !isStatus(body.status) || !SETTABLE.includes(body.status)) {
    return c.json({ error: "invalid_body" }, 400);
  }
  if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
  const set: Partial<typeof guests.$inferInsert> = { status: body.status, contactedAt: c.get("now")() };
  const [u] = await db
    .update(guests)
    .set(set)
    .where(and(eq(guests.id, id), eq(guests.teacherId, me)))
    .returning({ id: guests.id });
  if (!u) return c.json({ error: "not_found" }, 404);
  const [r] = await db
    .select(select)
    .from(guests)
    .innerJoin(guestLinks, eq(guestLinks.id, guests.linkId))
    .leftJoin(attempts, eq(attempts.guestId, guests.id))
    .where(eq(guests.id, id))
    .limit(1);
  return c.json(toRow(r!));
});
