import { DOC_CATEGORIES, MAX_DOC_BYTES, STORAGE_QUOTA_BYTES, type DocVisibility } from "@ttc/core";
import { sql } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../auth/middleware";
import { ownsClass } from "../classes/access";
import type { Db } from "../db/client";
import { assets, documents } from "../db/schema";
import { LENGTH_MISMATCH } from "../storage";
import { isUuid } from "../util";

export const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
export const VISIBILITIES: readonly DocVisibility[] = ["class", "students", "public"];
export const TITLE_MAX = 200;
export const PAGE_COUNT_MAX = 5000;
export const VIDEO_MINUTES_MAX = 600;

/**
 * Đọc `n` byte đầu của stream mà không làm mất byte nào: các mẩu đã đọc được giữ lại và phát lại
 * trước phần còn lại (peek-and-prepend). Stream trả về đọc từ cùng reader, kéo theo nhu cầu (`pull`),
 * nên không đệm thêm gì ngoài các mẩu chứa `n` byte đầu. Huỷ stream trả về thì huỷ stream gốc.
 */
export async function peekPrefix(
  s: ReadableStream<Uint8Array>,
  n: number,
): Promise<{ prefix: Uint8Array; stream: ReadableStream<Uint8Array> }> {
  const reader = s.getReader();
  const buffered: Uint8Array[] = [];
  let have = 0;
  let ended = false;
  while (have < n) {
    const r = await reader.read();
    if (r.done) {
      ended = true;
      break;
    }
    if (r.value.byteLength === 0) continue;
    buffered.push(r.value);
    have += r.value.byteLength;
  }
  const prefix = new Uint8Array(Math.min(n, have));
  let o = 0;
  for (const b of buffered) {
    if (o >= prefix.length) break;
    const take = b.subarray(0, prefix.length - o);
    prefix.set(take, o);
    o += take.length;
  }
  const stream = new ReadableStream<Uint8Array>({
    async pull(c) {
      const next = buffered.shift();
      if (next) return c.enqueue(next);
      if (ended) return c.close();
      const r = await reader.read();
      if (r.done) c.close();
      else c.enqueue(r.value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { prefix, stream };
}

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);

/** Chỉ `https://` tới đúng host YouTube, không kèm user/mật khẩu, không đổi cổng. */
export function isYoutubeUrl(u: string): boolean {
  if (typeof u !== "string" || u.length > 2000) return false;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" && YOUTUBE_HOSTS.has(url.hostname) && !url.username && !url.password && url.port === ""
  );
}

// ---------------------------------------------------------------- kiểm metadata

export type DocMeta = { title: string; category: string; visibility: DocVisibility; classId: string | null };

export function cleanTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length >= 1 && t.length <= TITLE_MAX ? t : null;
}

export const isCategory = (v: unknown): v is string => typeof v === "string" && (DOC_CATEGORIES as readonly string[]).includes(v);
export const isVisibility = (v: unknown): v is DocVisibility =>
  typeof v === "string" && (VISIBILITIES as readonly string[]).includes(v);

/** Số nguyên trong [min, max] (đã là number), hoặc null nếu không hợp lệ. */
export function intInRange(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
}

/** Chuỗi số nguyên thập phân thuần (không dấu, không mũ, không thập phân). */
export function parseIntStrict(s: string): number | null {
  return /^\d{1,10}$/.test(s) ? Number(s) : null;
}

/**
 * Lớp đích hợp lệ theo mức người xem: `class` cần một lớp của chính giáo viên; mức khác không được kèm lớp.
 * Trả `undefined` khi không hợp lệ.
 */
export async function resolveClassId(
  db: Db,
  teacherId: string,
  visibility: DocVisibility,
  classId: unknown,
): Promise<string | null | undefined> {
  if (visibility !== "class") return classId === undefined || classId === null ? null : undefined;
  if (typeof classId !== "string" || !isUuid(classId)) return undefined;
  return (await ownsClass(db, teacherId, classId)) ? classId : undefined;
}

/** Metadata upload PDF lấy từ query string. `null` = 400 `invalid_query`. */
export async function parseUploadQuery(
  db: Db,
  teacherId: string,
  q: Record<string, string>,
): Promise<(DocMeta & { pageCount: number | null }) | null> {
  const title = cleanTitle(q.title);
  if (!title || !isCategory(q.category) || !isVisibility(q.visibility)) return null;
  const pageCount = parsePageCount(q.pageCount);
  if (pageCount === undefined) return null;
  const classId = await resolveClassId(db, teacherId, q.visibility, q.classId === "" ? undefined : q.classId);
  if (classId === undefined) return null;
  return { title, category: q.category, visibility: q.visibility, classId, pageCount };
}

/** `pageCount` trong query: không có -> null; sai -> undefined. */
export function parsePageCount(v: string | undefined): number | null | undefined {
  if (v === undefined || v === "") return null;
  const n = parseIntStrict(v);
  return n !== null && n >= 1 && n <= PAGE_COUNT_MAX ? n : undefined;
}

// ---------------------------------------------------------------- nhận PDF

/** Tổng dung lượng R2 đang dùng (documents + assets), một truy vấn gộp. */
export async function usedBytes(db: Db): Promise<number> {
  const res = await db.execute(
    sql`select ((select coalesce(sum(${documents.bytes}), 0) from ${documents}) + (select coalesce(sum(${assets.bytes}), 0) from ${assets}))::text as total`,
  );
  return Number((res as unknown as { rows: { total: string }[] }).rows[0]!.total);
}

export type ReceivedPdf = { ok: true; key: string; bytes: number } | { ok: false; res: Response };

/**
 * Chuỗi kiểm tra upload PDF (sau khi metadata đã hợp lệ), theo thứ tự:
 * 415 `unsupported_type` → 411 `length_required` → 413 `too_large` (chưa đọc body) → 507 `storage_full`
 * → 415 `not_pdf` (5 byte đầu) → 400 `length_mismatch` (lúc stream vào R2).
 * Body đọc dạng stream (`c.req.raw.body`), không bao giờ `arrayBuffer()`/`formData()`.
 * Lỗi ở bất kỳ bước nào cũng không để lại blob (store tự dọn khi `putStream` lỗi).
 */
export async function receivePdf(c: Context<AppEnv>): Promise<ReceivedPdf> {
  const fail = (error: string, status: 400 | 411 | 413 | 415 | 507): ReceivedPdf => ({
    ok: false,
    res: c.json({ error }, status),
  });
  const mime = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (mime !== "application/pdf") return fail("unsupported_type", 415);
  const rawLen = (c.req.header("content-length") ?? "").trim();
  const length = /^[1-9]\d{0,15}$/.test(rawLen) ? Number(rawLen) : NaN;
  if (!Number.isSafeInteger(length)) return fail("length_required", 411);
  if (length > MAX_DOC_BYTES) return fail("too_large", 413);
  const db = c.get("db");
  // Số nguyên: (used + length) / quota > 95%  <=>  (used + length) * 100 > quota * 95.
  if (((await usedBytes(db)) + length) * 100 > STORAGE_QUOTA_BYTES * 95) return fail("storage_full", 507);

  const body = c.req.raw.body;
  if (!body) return fail("length_mismatch", 400);
  const { prefix, stream } = await peekPrefix(body, PDF_MAGIC.length);
  if (prefix.length < PDF_MAGIC.length || PDF_MAGIC.some((b, i) => prefix[i] !== b)) {
    await stream.cancel().catch(() => {});
    return fail("not_pdf", 415);
  }
  const key = `documents/${crypto.randomUUID()}.pdf`;
  try {
    await c.get("blobs").putStream(key, stream, length, "application/pdf");
  } catch (e) {
    if (e instanceof Error && e.message === LENGTH_MISMATCH) return fail("length_mismatch", 400);
    throw e;
  }
  return { ok: true, key, bytes: length };
}
