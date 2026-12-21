import { ESSAY_ATTEMPT_MAX_BYTES, ESSAY_ATTEMPT_MAX_IMAGES, ESSAY_IMAGE_MAX_BYTES, ESSAY_IMAGE_MAX_EDGE, ESSAY_MAX_IMAGES, STORAGE_QUOTA_BYTES, type EssayImage } from "@ttc/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../auth/middleware";
import { blockedFor, hit, LIMITS, throttleKey } from "../auth/throttle";
import type { Db } from "../db/client";
import { assignments, attempts, essayImages, questions } from "../db/schema";
import { usedBytes } from "../documents/upload";
import type { BlobStore } from "../storage";

export type EssayImageRow = typeof essayImages.$inferSelect;

/**
 * Kiểm JPEG chặt và đọc kích thước từ marker SOF (không giải mã ảnh): bắt đầu `FF D8 FF`, có SOF rồi SOS,
 * kết thúc đúng bằng EOI `FF D9` ở hai byte cuối; có byte thừa sau EOI hoặc cụt giữa chừng thì null.
 */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null;
  let p = 2;
  let dims: { width: number; height: number } | null = null;
  let sawScan = false;
  while (p + 1 < b.length) {
    if (b[p] !== 0xff) return null;
    let m = b[p + 1]!;
    while (m === 0xff && p + 2 < b.length) {
      p++; // byte đệm 0xFF
      m = b[p + 1]!;
    }
    if (m === 0xd9) return sawScan && dims && p + 2 === b.length ? dims : null; // EOI chỉ được ở cuối
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      p += 2;
      continue;
    }
    if (p + 3 >= b.length) return null;
    const len = (b[p + 2]! << 8) | b[p + 3]!;
    if (len < 2 || p + 2 + len > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (dims || len < 8) return null;
      const height = (b[p + 5]! << 8) | b[p + 6]!;
      const width = (b[p + 7]! << 8) | b[p + 8]!;
      if (width <= 0 || height <= 0) return null;
      dims = { width, height };
    }
    p += 2 + len;
    if (m === 0xda) {
      if (!dims) return null; // dữ liệu ảnh mà chưa có SOF
      sawScan = true;
      // Dữ liệu entropy: FF luôn đi kèm 00 hoặc RSTn; marker khác kết thúc đoạn quét.
      while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] !== 0x00 && !(b[p + 1]! >= 0xd0 && b[p + 1]! <= 0xd7) && b[p + 1] !== 0xff)) p++;
    }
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

/**
 * Xoá blob R2 của mọi ảnh thuộc các bài này (gọi TRƯỚC khi xoá attempt/assignment, vì khoá ngoại cascade chỉ xoá dòng,
 * không xoá object). Hiện app không có đường xoá attempt nào (assignment có bài thì không xoá được); hàm này dành cho
 * mọi đường xoá thêm sau này. Lỗi blob chỉ ghi log.
 */
export async function purgeEssayBlobs(db: Db, blobs: BlobStore, attemptIds: string[]): Promise<number> {
  if (attemptIds.length === 0) return 0;
  const rows = await db.select({ id: essayImages.id, key: essayImages.r2Key }).from(essayImages).where(inArray(essayImages.attemptId, attemptIds));
  for (const r of rows) await blobs.delete(r.key).catch((e) => console.warn("essay_image_blob_delete_failed", r.id, e));
  return rows.length;
}

type Received = { ok: true; id: string; position: number } | { ok: false; error: string; status: 400 | 404 | 409 | 411 | 413 | 415 | 429 | 507 };

/**
 * `PUT /attempts/:id/essay-images?number=N` cho bài đang làm của học sinh. Thứ tự kiểm:
 * 404 → 409 attempt_closed → 415 unsupported_type → 411 length_required → 413 too_large (chưa đọc body)
 * → 409 too_many_images → 413 attempt_images_too_large → 429 daily_upload_limit → 507 storage_full → 415 not_jpeg → 400 image_too_large_dimensions → ghi R2 → insert.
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
    const [tot] = await tx
      .select({ n: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${essayImages.bytes}), 0)::float8` })
      .from(essayImages)
      .where(eq(essayImages.attemptId, a.id));
    if (tot!.n >= ESSAY_ATTEMPT_MAX_IMAGES) return fail("too_many_images", 409);
    if (Number(tot!.bytes) + body.byteLength > ESSAY_ATTEMPT_MAX_BYTES) return fail("attempt_images_too_large", 413);
    // Trần theo học sinh mỗi 24 giờ; xoá ảnh không hoàn lại lượt nên tải-xoá-tải lại không lách được.
    const dailyKey = a.studentId ? await throttleKey(LIMITS.essayUpload, a.studentId) : null;
    if (dailyKey && (await blockedFor(tx as unknown as Db, dailyKey, LIMITS.essayUpload, now)) != null) return fail("daily_upload_limit", 429);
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
      if (dailyKey) await hit(tx as unknown as Db, dailyKey, LIMITS.essayUpload, now);
      return { ok: true, id: row!.id, position };
    } catch (e) {
      await blobs.delete(key).catch(() => {});
      throw e;
    }
  });
  if (!out.ok) await blobs.delete(key).catch(() => {});
  return out;
}
