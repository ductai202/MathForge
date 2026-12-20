import {
  CLASS_GRADES, GRADE_TRACKS, normalizePhone, ROSTER_MAX_ROWS, TRACKS,
  type ClassCatalogEntry, type ClassDetail, type ClassGrade, type ClassMember, type ClassSummary, type Track,
} from "@ttc/core";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireUser, type AppEnv } from "../auth/middleware";
import { generateTempPassword } from "../auth/passwords-temp";
import { CLASS_CODE_RE, normalizeClassCode } from "../classes/access";
import { nodePaths } from "../catalog/tree";
import { finalizeExpired } from "../attempts/finalize";
import { listAssignments } from "./assignments";
import { classStats, memberStats } from "../classes/stats";
import { createStudent, parseOptText, phoneTaken } from "../classes/students";
import { checkRoster, parseRosterRows, STUDENT_NAME_MAX } from "../classes/roster";
import type { Db } from "../db/client";
import { parseSheetFormat, sheetResponse } from "../export/respond";
import { rosterSheet, ymdVn } from "../export/sheets";
import { catalogNodes, classCatalogAccess, classMembers, classes, users } from "../db/schema";
import { isObject, isUniqueViolation, isUuid, readJson, stripInvisible } from "../util";

export const classRoutes = new Hono<AppEnv>();
classRoutes.use("*", requireUser({ roles: ["teacher"] }));

type ClassRow = typeof classes.$inferSelect;

async function toSummaries(db: Db, rows: ClassRow[], now: Date): Promise<ClassSummary[]> {
  // Điểm TB phụ thuộc bài đã nộp: chốt các bài quá hạn trước khi tính.
  if (rows.length) await finalizeExpired(db, { teacherId: rows[0]!.teacherId }, now);
  const stats = await classStats(db, rows.map((r) => r.id), now);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    selfRegister: r.selfRegister,
    archivedAt: r.archivedAt ? r.archivedAt.toISOString() : null,
    grade: r.grade as ClassGrade | null,
    ...stats.get(r.id)!,
  }));
}

async function ownedClass(db: Db, teacherId: string, id: string): Promise<ClassRow | null> {
  if (!isUuid(id)) return null;
  const [r] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.id, id), eq(classes.teacherId, teacherId)))
    .limit(1);
  return r ?? null;
}

const isGrade = (v: unknown): v is ClassGrade | null => v === null || (CLASS_GRADES as readonly unknown[]).includes(v);
const notFound = (c: { json: (b: unknown, s: 404) => Response }) => c.json({ error: "not_found" }, 404);
const str = (v: unknown, max = 200): string | null => {
  if (typeof v !== "string") return null;
  const t = stripInvisible(v);
  return t && t.length <= max ? t : null;
};

classRoutes.post("/", async (c) => {
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const name = str(body.name);
  const code = typeof body.code === "string" ? normalizeClassCode(body.code) : "";
  if (!name || !CLASS_CODE_RE.test(code)) return c.json({ error: "invalid_body" }, 400);
  if (body.selfRegister !== undefined && typeof body.selfRegister !== "boolean") {
    return c.json({ error: "invalid_body" }, 400);
  }
  const grade = body.grade ?? null;
  if (!isGrade(grade)) return c.json({ error: "invalid_body" }, 400);
  const db = c.get("db");
  try {
    const [row] = await db
      .insert(classes)
      .values({
        teacherId: c.get("user").id,
        name,
        code,
        selfRegister: body.selfRegister ?? true,
        grade,
        createdAt: c.get("now")(),
      })
      .returning();
    return c.json((await toSummaries(db, [row!], c.get("now")()))[0], 201);
  } catch (e) {
    if (isUniqueViolation(e)) return c.json({ error: "class_code_exists" }, 409);
    throw e;
  }
});

classRoutes.get("/", async (c) => {
  const db = c.get("db");
  const rows = await db
    .select()
    .from(classes)
    .where(eq(classes.teacherId, c.get("user").id))
    .orderBy(sql`${classes.archivedAt} is not null`, desc(classes.createdAt), asc(classes.name));
  return c.json(await toSummaries(db, rows, c.get("now")()));
});

classRoutes.get("/:id/assignments", async (c) => {
  const db = c.get("db");
  const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
  if (!cls) return notFound(c);
  await finalizeExpired(db, { teacherId: cls.teacherId }, c.get("now")());
  return c.json(await listAssignments(db, c.get("user").id, cls.id));
});

/** Chi tiết lớp (đã kiểm quyền): chốt bài quá hạn, rồi thành viên kèm số liệu. */
async function loadClassDetail(db: Db, cls: ClassRow, now: Date): Promise<ClassDetail> {
  await finalizeExpired(db, { teacherId: cls.teacherId }, now);
  const rows = await db
    .select({
      userId: users.id,
      name: users.displayName,
      username: users.username,
      phone: users.phone,
      school: users.school,
      grade: users.grade,
      status: classMembers.status,
      lastLoginAt: users.lastLoginAt,
      requestedAt: classMembers.requestedAt,
      resetRequestedAt: users.resetRequestedAt,
    })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.userId))
    .where(eq(classMembers.classId, cls.id))
    .orderBy(asc(users.username));
  const stats = await memberStats(db, cls.id, rows.map((r) => r.userId));
  const all: ClassMember[] = rows.map((r) => ({
    userId: r.userId,
    name: r.name,
    username: r.username,
    phone: r.phone,
    school: r.school,
    grade: r.grade,
    status: r.status as ClassMember["status"],
    lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
    requestedAt: r.requestedAt.toISOString(),
    resetRequested: r.resetRequestedAt !== null,
    ...stats.get(r.userId)!,
  }));
  return {
    class: (await toSummaries(db, [cls], now))[0]!,
    members: all.filter((m) => m.status === "active"),
    pending: all.filter((m) => m.status === "pending"),
  };
}

classRoutes.get("/:id", async (c) => {
  const db = c.get("db");
  const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
  if (!cls) return notFound(c);
  return c.json(await loadClassDetail(db, cls, c.get("now")()));
});

const CATALOG_LIMIT = 2000;

/** Mọi mục lớp có thể được mở (theo khối), đánh dấu mục đang mở trực tiếp. */
classRoutes.get("/:id/catalog", async (c) => {
  const db = c.get("db");
  const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
  if (!cls) return notFound(c);
  if (!cls.grade) return c.json([]);
  const nodes = await db
    .select({ id: catalogNodes.id, track: catalogNodes.track })
    .from(catalogNodes)
    .where(and(eq(catalogNodes.teacherId, cls.teacherId), inArray(catalogNodes.track, [...GRADE_TRACKS[cls.grade as ClassGrade]])))
    .limit(CATALOG_LIMIT);
  const paths = await nodePaths(db, nodes.map((n) => n.id));
  const open = await db
    .select({ nodeId: classCatalogAccess.nodeId })
    .from(classCatalogAccess)
    .where(eq(classCatalogAccess.classId, cls.id));
  const opened = new Set(open.map((r) => r.nodeId));
  const out: ClassCatalogEntry[] = nodes.map((n) => {
    const path = paths.get(n.id)!;
    return { nodeId: n.id, track: n.track as Track, path, depth: path.length - 1, opened: opened.has(n.id) };
  });
  // Cha đứng ngay trước các con; anh em theo tên ("Chương 2" trước "Chương 10").
  const byPath = (a: string[], b: string[]) => {
    for (let i = 1; i < Math.min(a.length, b.length); i++) {
      const d = a[i]!.localeCompare(b[i]!, "vi", { numeric: true });
      if (d) return d;
    }
    return a.length - b.length;
  };
  out.sort((a, b) => TRACKS.indexOf(a.track) - TRACKS.indexOf(b.track) || byPath(a.path, b.path));
  return c.json(out);
});

classRoutes.get("/:id/export", async (c) => {
  const db = c.get("db");
  const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
  if (!cls) return notFound(c);
  const format = parseSheetFormat(c.req.query("format"));
  if (!format) return c.json({ error: "invalid_query" }, 400);
  const now = c.get("now")();
  const d = await loadClassDetail(db, cls, now);
  return sheetResponse(format, `lop-${cls.code.toLowerCase()}-${ymdVn(now)}`, [rosterSheet(cls, [...d.members, ...d.pending])]);
});

classRoutes.patch("/:id", async (c) => {
  const db = c.get("db");
  const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
  if (!cls) return notFound(c);
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const set: Partial<typeof classes.$inferInsert> = {};
  if (body.name !== undefined) {
    const name = str(body.name);
    if (!name) return c.json({ error: "invalid_body" }, 400);
    set.name = name;
  }
  for (const k of ["selfRegister", "archived"] as const) {
    if (body[k] !== undefined && typeof body[k] !== "boolean") return c.json({ error: "invalid_body" }, 400);
  }
  if (typeof body.selfRegister === "boolean") set.selfRegister = body.selfRegister;
  if (typeof body.archived === "boolean") {
    set.archivedAt = body.archived ? (cls.archivedAt ?? c.get("now")()) : null;
    if (body.archived) set.selfRegister = false;
  }
  const grade = body.grade;
  if (grade !== undefined) {
    if (!isGrade(grade)) return c.json({ error: "invalid_body" }, 400);
    set.grade = grade;
  }
  const [row] = Object.keys(set).length
    ? await db.transaction(async (tx) => {
        // Đổi khối thì đóng ngay các mục không còn hợp khối (null: đóng hết).
        if (grade !== undefined) {
          const keep = grade === null ? null
            : tx.select({ id: catalogNodes.id }).from(catalogNodes).where(inArray(catalogNodes.track, [...GRADE_TRACKS[grade as ClassGrade]]));
          await tx
            .delete(classCatalogAccess)
            .where(and(eq(classCatalogAccess.classId, cls.id), keep ? notInArray(classCatalogAccess.nodeId, keep) : undefined));
        }
        return tx.update(classes).set(set).where(eq(classes.id, cls.id)).returning();
      })
    : [cls];
  return c.json((await toSummaries(db, [row!], c.get("now")()))[0]);
});

async function decide(db: Db, classId: string, userId: string, to: "active" | "rejected", now: Date) {
  if (!isUuid(userId)) return "not_found" as const;
  const [m] = await db
    .select({ status: classMembers.status })
    .from(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)))
    .limit(1);
  if (!m) return "not_found" as const;
  if (to === "rejected" && m.status === "active") return "invalid_state" as const;
  await db
    .update(classMembers)
    .set({ status: to, decidedAt: now })
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));
  return "ok" as const;
}

for (const [action, to] of [["approve", "active"], ["reject", "rejected"]] as const) {
  classRoutes.post(`/:id/members/:userId/${action}`, async (c) => {
    const db = c.get("db");
    const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
    if (!cls) return notFound(c);
    const r = await decide(db, cls.id, c.req.param("userId"), to, c.get("now")());
    if (r === "not_found") return notFound(c);
    if (r === "invalid_state") return c.json({ error: "invalid_state" }, 409);
    return c.body(null, 204);
  });
}

classRoutes.post("/:id/approve-all", async (c) => {
  const db = c.get("db");
  const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
  if (!cls) return notFound(c);
  const done = await db
    .update(classMembers)
    .set({ status: "active", decidedAt: c.get("now")() })
    .where(and(eq(classMembers.classId, cls.id), eq(classMembers.status, "pending")))
    .returning({ userId: classMembers.userId });
  return c.json({ approved: done.length });
});

classRoutes.post("/:id/students", async (c) => {
  const db = c.get("db");
  const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
  if (!cls) return notFound(c);
  const body = await readJson(c);
  if (!isObject(body)) return c.json({ error: "invalid_body" }, 400);
  const name = str(body.name, STUDENT_NAME_MAX);
  if (!name) return c.json({ error: "invalid_body" }, 400);
  let phone: string | null = null;
  if (body.phone !== undefined && body.phone !== null && body.phone !== "") {
    phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
    if (!phone) return c.json({ error: "invalid_body" }, 400);
  }
  const school = parseOptText(body.school, 100);
  const grade = parseOptText(body.grade, 20);
  if (school === "invalid" || grade === "invalid") return c.json({ error: "invalid_body" }, 400);
  if (phone && (await phoneTaken(db, phone))) return c.json({ error: "phone_exists" }, 409);
  const tempPassword = generateTempPassword();
  try {
    const s = await createStudent(
      db,
      {
        name,
        phone,
        school,
        grade,
        password: tempPassword,
        mustChangePassword: true,
        classId: cls.id,
        status: "active",
      },
      c.get("now")(),
    );
    c.header("Cache-Control", "no-store");
    return c.json({ userId: s.id, username: s.username, tempPassword }, 201);
  } catch (e) {
    if (e instanceof Error && e.message === "phone_exists") return c.json({ error: "phone_exists" }, 409);
    throw e;
  }
});

/** Body tối đa cho `import-check`: 300 dòng tên ≤ 200 ký tự kèm SĐT, trường, lớp vẫn dưới 256 KB. */
const ROSTER_BODY_MAX = 256 * 1024;

/**
 * Kiểm tra danh sách nhập từ Excel/CSV. Chỉ kiểm tra, không tạo tài khoản, không băm mật khẩu.
 * Trình duyệt tạo từng tài khoản bằng `POST /classes/:id/students`.
 */
classRoutes.post(
  "/:id/students/import-check",
  bodyLimit({ maxSize: ROSTER_BODY_MAX, onError: (c) => c.json({ error: "payload_too_large" }, 413) }),
  async (c) => {
    const db = c.get("db");
    const cls = await ownedClass(db, c.get("user").id, c.req.param("id"));
    if (!cls) return notFound(c);
    const body = await readJson(c);
    if (!isObject(body) || !Array.isArray(body.rows) || body.rows.length === 0) {
      return c.json({ error: "invalid_body" }, 400);
    }
    if (body.rows.length > ROSTER_MAX_ROWS) return c.json({ error: "too_many_rows" }, 400);
    const rows = parseRosterRows(body.rows);
    if (!rows) return c.json({ error: "invalid_body" }, 400);
    c.header("Cache-Control", "no-store");
    return c.json(await checkRoster(db, cls.id, rows));
  },
);
