import { STORAGE_QUOTA_BYTES, isYoutubeUrl, type DocVisibility } from "@ttc/core";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { syncDocumentLibrary } from "../catalog/items";
import { optionalUser, requireUser, type AppEnv } from "../auth/middleware";
import type { Db } from "../db/client";
import { documentClasses, documents } from "../db/schema";
import { canReadDocument } from "../documents/access";
import { classesOf, resolveClassIds, setDocumentClasses } from "../documents/classes";
import {
  VIDEO_MINUTES_MAX,
  cleanTitle,
  intInRange,
  isCategory,
  isVisibility,
  parsePageCount,
  parseUploadQuery,
  receivePdf,
  usedBytes,
} from "../documents/upload";
import { docColumns, pdfContentDisposition, toTeacherDocument } from "../documents/view";
import { isObject, isUuid, readJson } from "../util";

export const DOCUMENTS_LIST_LIMIT = 500;

export const documentRoutes = new Hono<AppEnv>();
const teacherOnly = requireUser({ roles: ["teacher"] });

/** Lấy raw classIds từ body JSON: `classIds` ưu tiên hơn `classId` đơn (tương thích tab cũ). */
function bodyClassIds(body: Record<string, unknown>): { provided: boolean; raw: unknown } {
  if (body.classIds !== undefined) return { provided: true, raw: body.classIds };
  if (body.classId !== undefined) {
    if (body.classId === null) return { provided: true, raw: null };
    return { provided: true, raw: typeof body.classId === "string" ? [body.classId] : body.classId };
  }
  return { provided: false, raw: undefined };
}

async function loadTeacherDocument(db: Db, id: string) {
  const [row] = await db.select(docColumns).from(documents).where(eq(documents.id, id));
  if (!row) return null;
  const byDoc = await classesOf(db, [row.id]);
  return toTeacherDocument(row, byDoc.get(row.id) ?? []);
}

/** Tài liệu của chính giáo viên đang đăng nhập (kể cả `r2Key`, chỉ dùng nội bộ), hoặc null. */
async function ownDocument(c: Context<AppEnv>, id: string) {
  if (!isUuid(id)) return null;
  const [d] = await c
    .get("db")
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.teacherId, c.get("user").id)));
  return d ?? null;
}

async function deleteBlobQuietly(c: Context<AppEnv>, key: string) {
  try {
    await c.get("blobs").delete(key);
  } catch (e) {
    console.error("documents: blob delete failed", e);
  }
}

// ---------------------------------------------------------------- tải về (dùng chung, kể cả ẩn danh)

documentRoutes.get("/:id/file", async (c) => {
  const notFound = () => c.json({ error: "not_found" }, 404);
  const id = c.req.param("id");
  if (!isUuid(id)) return notFound();
  const db = c.get("db");
  const [doc] = await db
    .select({
      id: documents.id,
      teacherId: documents.teacherId,
      kind: documents.kind,
      r2Key: documents.r2Key,
      bytes: documents.bytes,
      title: documents.title,
      visibility: documents.visibility,
    })
    .from(documents)
    .where(eq(documents.id, id));
  if (!doc || doc.kind !== "pdf" || !doc.r2Key) return notFound();
  const user = await optionalUser(c);
  if (!(await canReadDocument(db, doc, user))) return notFound();
  const isHead = c.req.method === "HEAD";
  // HEAD không cần thân file: chỉ kiểm tồn tại, không mở stream R2 và không tính lượt tải.
  const blob = isHead ? ((await c.get("blobs").has(doc.r2Key)) ? { body: null } : null) : await c.get("blobs").get(doc.r2Key);
  if (!blob) return notFound();
  const isOwner = user?.role === "teacher" && user.id === doc.teacherId;
  if (!isOwner && !isHead) {
    await db
      .update(documents)
      .set({ downloads: sql`${documents.downloads} + 1` })
      .where(eq(documents.id, doc.id));
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/pdf",
    "Content-Disposition": pdfContentDisposition(doc.title),
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
    "Cache-Control": doc.visibility === "public" ? "public, max-age=300" : "private, no-store",
  };
  if (doc.bytes !== null) headers["Content-Length"] = String(doc.bytes);
  return new Response(blob.body, { status: 200, headers });
});

// ---------------------------------------------------------------- giáo viên

documentRoutes.get("/", teacherOnly, async (c) => {
  const classId = c.req.query("classId");
  if (classId !== undefined && !isUuid(classId)) return c.json({ error: "invalid_query" }, 400);
  const db = c.get("db");
  const where = and(
    eq(documents.teacherId, c.get("user").id),
    classId !== undefined
      ? sql`exists (select 1 from ${documentClasses} dc where dc.document_id = ${documents.id} and dc.class_id = ${classId})`
      : undefined,
  );
  const [rows, used] = await Promise.all([
    db
      .select(docColumns)
      .from(documents)
      .where(where)
      .orderBy(desc(documents.createdAt), desc(documents.id))
      .limit(DOCUMENTS_LIST_LIMIT),
    usedBytes(db),
  ]);
  const byDoc = await classesOf(db, rows.map((r) => r.id));
  return c.json({
    items: rows.map((r) => toTeacherDocument(r, byDoc.get(r.id) ?? [])),
    usedBytes: used,
    quotaBytes: STORAGE_QUOTA_BYTES,
  });
});

documentRoutes.post("/pdf", teacherOnly, async (c) => {
  const db = c.get("db");
  const user = c.get("user");
  const meta = await parseUploadQuery(db, user.id, c.req.query());
  if (!meta) return c.json({ error: "invalid_query" }, 400);
  const got = await receivePdf(c);
  if (!got.ok) return got.res;
  const now = c.get("now")();
  let id: string;
  try {
    id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(documents)
        .values({
          teacherId: user.id,
          title: meta.title,
          category: meta.category,
          kind: "pdf",
          r2Key: got.key,
          bytes: got.bytes,
          pageCount: meta.pageCount,
          visibility: meta.visibility,
          classId: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: documents.id });
      const docId = row!.id;
      await setDocumentClasses(tx, docId, meta.classIds);
      return docId;
    });
  } catch (e) {
    await deleteBlobQuietly(c, got.key); // không để blob mồ côi khi chèn dòng lỗi
    throw e;
  }
  return c.json(await loadTeacherDocument(db, id), 201);
});

documentRoutes.post("/video", teacherOnly, async (c) => {
  const body = await readJson(c);
  const bad = () => c.json({ error: "invalid_body" }, 400);
  if (!isObject(body)) return bad();
  const title = cleanTitle(body.title);
  if (!title || !isCategory(body.category) || !isVisibility(body.visibility)) return bad();
  if (typeof body.videoUrl !== "string" || !isYoutubeUrl(body.videoUrl.trim())) return bad();
  const minutes = body.videoMinutes;
  const videoMinutes = minutes === undefined || minutes === null ? null : intInRange(minutes, 1, VIDEO_MINUTES_MAX);
  if (videoMinutes === null && minutes !== undefined && minutes !== null) return bad();
  const db = c.get("db");
  const user = c.get("user");
  const category = body.category;
  const visibility = body.visibility;
  const videoUrl = new URL(body.videoUrl.trim()).href;
  const classIds = await resolveClassIds(db, user.id, visibility, bodyClassIds(body).raw);
  if (classIds === undefined) return bad();
  const now = c.get("now")();
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(documents)
      .values({
        teacherId: user.id,
        title,
        category,
        kind: "video",
        videoUrl,
        videoMinutes,
        visibility,
        classId: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: documents.id });
    const docId = row!.id;
    await setDocumentClasses(tx, docId, classIds);
    return docId;
  });
  return c.json(await loadTeacherDocument(db, id), 201);
});

documentRoutes.patch("/:id", teacherOnly, async (c) => {
  const doc = await ownDocument(c, c.req.param("id"));
  if (!doc) return c.json({ error: "not_found" }, 404);
  const body = await readJson(c);
  const bad = () => c.json({ error: "invalid_body" }, 400);
  if (!isObject(body)) return bad();
  const set: Partial<typeof documents.$inferInsert> = {};
  if (body.title !== undefined) {
    const t = cleanTitle(body.title);
    if (!t) return bad();
    set.title = t;
  }
  if (body.category !== undefined) {
    if (!isCategory(body.category)) return bad();
    set.category = body.category;
  }
  if (body.visibility !== undefined && !isVisibility(body.visibility)) return bad();
  const visibility = (body.visibility ?? doc.visibility) as DocVisibility;
  const db = c.get("db");
  // Lớp: nếu body gửi lớp thì kiểm tra và thay; không gửi mà vẫn là `class` thì giữ nguyên; đổi sang mức khác thì xoá sạch.
  const clsInput = bodyClassIds(body);
  let nextClassIds: string[] | null = null; // null = giữ nguyên danh sách lớp hiện tại
  if (clsInput.provided) {
    const resolved = await resolveClassIds(db, doc.teacherId, visibility, clsInput.raw);
    if (resolved === undefined) return bad();
    nextClassIds = resolved;
  } else if (visibility === "class") {
    if (doc.visibility !== "class") return bad();
  } else {
    nextClassIds = [];
  }
  set.visibility = visibility;
  set.classId = null;
  if (body.videoUrl !== undefined) {
    if (doc.kind !== "video" || typeof body.videoUrl !== "string" || !isYoutubeUrl(body.videoUrl.trim())) return bad();
    set.videoUrl = new URL(body.videoUrl.trim()).href;
  }
  if (body.videoMinutes !== undefined) {
    if (doc.kind !== "video") return bad();
    if (body.videoMinutes === null) set.videoMinutes = null;
    else {
      const m = intInRange(body.videoMinutes, 1, VIDEO_MINUTES_MAX);
      if (m === null) return bad();
      set.videoMinutes = m;
    }
  }
  set.updatedAt = c.get("now")();
  await db.transaction(async (tx) => {
    await tx.update(documents).set(set).where(eq(documents.id, doc.id));
    if (nextClassIds !== null) await setDocumentClasses(tx, doc.id, nextClassIds);
  });
  if (set.title !== undefined) await syncDocumentLibrary(db, doc.id);
  return c.json(await loadTeacherDocument(db, doc.id));
});

documentRoutes.put("/:id/file", teacherOnly, async (c) => {
  const doc = await ownDocument(c, c.req.param("id"));
  if (!doc) return c.json({ error: "not_found" }, 404);
  if (doc.kind !== "pdf" || !doc.r2Key) return c.json({ error: "not_pdf_document" }, 409);
  const pageCount = parsePageCount(c.req.query("pageCount"));
  if (pageCount === undefined) return c.json({ error: "invalid_query" }, 400);
  const got = await receivePdf(c);
  if (!got.ok) return got.res;
  const db = c.get("db");
  let swapped: { id: string }[];
  try {
    // Chỉ thay khi khoá cũ vẫn là khoá đã đọc: hai PUT song song thì chỉ một bên thắng, bên kia không để blob mồ côi.
    swapped = await db
      .update(documents)
      .set({ r2Key: got.key, bytes: got.bytes, pageCount, updatedAt: c.get("now")() })
      .where(and(eq(documents.id, doc.id), eq(documents.r2Key, doc.r2Key)))
      .returning({ id: documents.id });
  } catch (e) {
    await deleteBlobQuietly(c, got.key);
    throw e;
  }
  if (!swapped.length) {
    await deleteBlobQuietly(c, got.key);
    return c.json({ error: "not_found" }, 404);
  }
  await deleteBlobQuietly(c, doc.r2Key); // khoá cũ: xoá sau khi dòng đã trỏ sang khoá mới
  return c.json(await loadTeacherDocument(db, doc.id));
});

documentRoutes.delete("/:id", teacherOnly, async (c) => {
  const doc = await ownDocument(c, c.req.param("id"));
  if (!doc) return c.json({ error: "not_found" }, 404);
  await c.get("db").delete(documents).where(eq(documents.id, doc.id));
  if (doc.r2Key) await deleteBlobQuietly(c, doc.r2Key);
  return c.body(null, 204);
});
