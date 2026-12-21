import { ESSAY_IMAGE_MAX_BYTES, ESSAY_IMAGE_MAX_EDGE, ESSAY_MAX_IMAGES, STORAGE_QUOTA_BYTES, type EssayImage } from "@ttc/core";
import { and, asc, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../auth/middleware";
import type { Db } from "../db/client";
import { assignments, attempts, essayImages, questions } from "../db/schema";
import { usedBytes } from "../documents/upload";
import type { BlobStore } from "../storage";

export type EssayImageRow = typeof essayImages.$inferSelect;

/**
 * Đọc kích thước từ marker SOF của JPEG (không giải mã ảnh). Bắt đầu bằng `FF D8 FF`; dữ liệu cụt hoặc sai thì null.
 */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let p = 2;
  while (p + 3 < b.length) {
    if (b[p] !== 0xff) return null;
    let m = b[p + 1]!;
    while (m === 0xff && p + 2 < b.length) {
      p++; // byte đệm 0xFF
      m = b[p + 1]!;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      p += 2;
      continue;
    }
    if (m === 0xd9 || m === 0xda) return null; // hết ảnh / bắt đầu dữ liệu mà chưa gặp SOF
    const len = (b[p + 2]! << 8) | b[p + 3]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (len < 8 || p + 9 > b.length) return null;
      const height = (b[p + 5]! << 8) | b[p + 6]!;
      const width = (b[p + 7]! << 8) | b[p + 8]!;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (len < 2) return null;
    p += 2 + len;
  }
  return null;
}

export const essayImageUrl = (id: string) => `/api/v1/essay-images/${id}`;

/** Ảnh của một bài làm theo số câu, mỗi câu theo `position`. */
export async function essayImagesOf(db: Db, attemptId: string): Promise<Map<number, EssayImage[]>> {
  const rows = await db
    .select({ id: essayImages.id, number: essayImages.questionNumber })
    .from(essayImages)
    .where(eq(essayImages.attemptId, attemptId))
    .orderBy(asc(essayImages.questionNumber), asc(essayImages.position));
  const out = new Map<number, EssayImage[]>();
  for (const r of rows) {
    const list = out.get(r.number) ?? [];
    list.push({ id: r.id, url: essayImageUrl(r.id) });
    out.set(r.number, list);
  }
  return out;
}

/** Xoá dòng rồi blob; lỗi blob chỉ ghi log (blob mồ côi không ảnh hưởng dữ liệu). */
export async function deleteEssayImage(db: Db, blobs: BlobStore, row: EssayImageRow): Promise<void> {
  await db.delete(essayImages).where(eq(essayImages.id, row.id));
  await blobs.delete(row.r2Key).catch((e) => console.warn("essay_image_blob_delete_failed", row.id, e));
}

type Received = { ok: true; id: string; position: number } | { ok: false; error: string; status: 400 | 404 | 409 | 411 | 413 | 415 | 507 };

/**
 * `PUT /attempts/:id/essay-images?number=N` cho bài đang làm của học sinh. Thứ tự kiểm:
 * 404 → 409 attempt_closed → 415 unsupported_type → 411 length_required → 413 too_large (chưa đọc body)
 * → 409 too_many_images → 507 storage_full → 415 not_jpeg → 400 image_too_large_dimensions → ghi R2 → insert.
 */
export async function receiveEssayImage(c: Context<AppEnv>, a: typeof attempts.$inferSelect, rawNumber: string | undefined, now: Date): Promise<Received> {
  const fail = (error: string, status: Exclude<Received, { ok: true }>["status"]): Received => ({ ok: false, error, status });
  const number = rawNumber !== undefined && /^[1-9]\d{0,5}$/.test(rawNumber) ? Number(rawNumber) : NaN;
  const db = c.get("db");
  if (!Number.isInteger(number)) return fail("not_found", 404);
  const [q] = await db
    .select({ type: questions.type })
    .from(questions)
    .innerJoin(assignments, eq(assignments.examId, questions.examId))
    .where(and(eq(assignments.id, a.assignmentId), eq(questions.number, number)))
    .limit(1);
  if (!q || q.type !== "essay") return fail("not_found", 404);
  if (a.status !== "in_progress" || (a.deadlineAt != null && now.getTime() > a.deadlineAt.getTime() + 30_000)) return fail("attempt_closed", 409);

  const mime = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (mime !== "image/jpeg") return fail("unsupported_type", 415);
  const rawLen = (c.req.header("content-length") ?? "").trim();
  const length = /^[1-9]\d{0,15}$/.test(rawLen) ? Number(rawLen) : NaN;
  if (!Number.isSafeInteger(length)) return fail("length_required", 411);
  if (length > ESSAY_IMAGE_MAX_BYTES) return fail("too_large", 413);
  const body = new Uint8Array(await c.req.arrayBuffer());
  if (body.byteLength > ESSAY_IMAGE_MAX_BYTES) return fail("too_large", 413);

  const blobs = c.get("blobs");
  const key = `essay/${a.id}/${crypto.randomUUID()}.jpg`;
  const out = await db.transaction(async (tx): Promise<Received> => {
    const [cur] = await tx.select().from(attempts).where(eq(attempts.id, a.id)).for("update");
    if (!cur || cur.status !== "in_progress") return fail("attempt_closed", 409);
    const existing = await tx
      .select({ position: essayImages.position })
      .from(essayImages)
      .where(and(eq(essayImages.attemptId, a.id), eq(essayImages.questionNumber, number)));
    if (existing.length >= ESSAY_MAX_IMAGES) return fail("too_many_images", 409);
    if ((await usedBytes(tx as unknown as Db)) + body.byteLength > Math.floor((STORAGE_QUOTA_BYTES * 95) / 100)) {
      return fail("storage_full", 507);
    }
    const dims = jpegSize(body);
    if (!dims) return fail("not_jpeg", 415);
    if (dims.width > ESSAY_IMAGE_MAX_EDGE || dims.height > ESSAY_IMAGE_MAX_EDGE) return fail("image_too_large_dimensions", 400);
    const taken = new Set(existing.map((r) => r.position));
    let position = 1;
    while (taken.has(position)) position++;
    await blobs.put(key, body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer, "image/jpeg");
    try {
      const [row] = await tx
        .insert(essayImages)
        .values({ attemptId: a.id, questionNumber: number, position, r2Key: key, bytes: body.byteLength, width: dims.width, height: dims.height, createdAt: now })
        .returning({ id: essayImages.id });
      return { ok: true, id: row!.id, position };
    } catch (e) {
      await blobs.delete(key).catch(() => {});
      throw e;
    }
  });
  if (!out.ok) await blobs.delete(key).catch(() => {});
  return out;
}
