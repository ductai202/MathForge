import type { Context } from "hono";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string): boolean => UUID_RE.test(s);

/** Có ký tự NUL ở đâu đó trong giá trị JSON (chuỗi hoặc tên khoá)? Postgres không lưu được NUL (SQLSTATE 22021). */
function hasNul(v: unknown, depth = 0): boolean {
  if (typeof v === "string") return v.includes("\u0000");
  if (depth > 64 || typeof v !== "object" || v === null) return false;
  if (Array.isArray(v)) return v.some((x) => hasNul(x, depth + 1));
  for (const [k, x] of Object.entries(v)) if (k.includes("\u0000") || hasNul(x, depth + 1)) return true;
  return false;
}

/** Đọc JSON body; trả `undefined` nếu không phải JSON hợp lệ hoặc có ký tự NUL trong chuỗi. */
export async function readJson(c: Context): Promise<unknown> {
  try {
    const v: unknown = await c.req.json();
    return hasNul(v) ? undefined : v;
  } catch {
    return undefined;
  }
}

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Lỗi unique (SQLSTATE 23505), kể cả khi driver bọc trong `cause`. */
export function isUniqueViolation(e: unknown): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur; i++) {
    if (isObject(cur) && cur.code === "23505") return true;
    cur = isObject(cur) ? cur.cause : undefined;
  }
  return false;
}

/** Nhóm SQLSTATE "data exception" do dữ liệu người dùng gửi lên (NUL, sai kiểu, tràn số, ngày không hợp lệ, quá dài). */
const INVALID_INPUT_CODES = new Set(["22021", "22P02", "22003", "22007", "22008", "22001"]);

/** Lỗi Postgres do đầu vào không hợp lệ (nên trả 400 chứ không phải 500), kể cả khi driver bọc trong `cause`. */
export function isInvalidInputError(e: unknown): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur; i++) {
    if (isObject(cur) && typeof cur.code === "string" && INVALID_INPUT_CODES.has(cur.code)) return true;
    cur = isObject(cur) ? cur.cause : undefined;
  }
  return false;
}

/** Ký tự điều khiển C0 + DEL. */
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;
/** C1, zero-width, bidi override/isolate, BOM, ký tự phân tách dòng: vô hình, dùng để giả mạo tên trong danh sách. */
export const INVISIBLE_RE = /[\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u2028\u2029\u00ad\u2060\u180e]/g;

/** Làm sạch một dòng văn bản người nhập (tên, tiêu đề): NFC, bỏ ký tự vô hình và điều khiển, cắt khoảng trắng hai đầu. */
export function stripInvisible(s: string): string {
  return s.normalize("NFC").replace(INVISIBLE_RE, "").replace(CONTROL_RE, "").trim();
}

/** Ngày hợp lệ cho lịch giao bài: năm 2000..2100 (ngoài khoảng này Postgres có thể từ chối hoặc vô nghĩa). */
export const DATE_MIN = Date.UTC(2000, 0, 1);
export const DATE_MAX = Date.UTC(2101, 0, 1);
export const inDateRange = (d: Date): boolean => d.getTime() >= DATE_MIN && d.getTime() < DATE_MAX;

/** So sánh sâu hai giá trị JSON: không phụ thuộc thứ tự khoá, coi `null` bằng `undefined`. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (typeof a !== "object" || typeof b !== "object") return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!sameJson(ao[k], bo[k])) return false;
  return true;
}
