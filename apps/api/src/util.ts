import type { Context } from "hono";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string): boolean => UUID_RE.test(s);

/** Đọc JSON body; trả `undefined` nếu không phải JSON hợp lệ. */
export async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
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
