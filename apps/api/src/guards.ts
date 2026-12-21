/**
 * Lớp bảo vệ chung cho mọi request `/api/v1/*`: header an toàn, chống CSRF (Origin / Sec-Fetch-Site / Content-Type),
 * giới hạn kích thước body và chặn NUL trong đường dẫn/query.
 */
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "./auth/middleware";

export const DEFAULT_BODY_MAX = 256 * 1024;
export const IMPORT_BODY_MAX = 10 * 1024 * 1024;

/** Header an toàn cho mọi response của API (SPA có `apps/web/public/_headers`). Không đặt CSP script/style. */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  c.res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  c.res.headers.set("X-Frame-Options", "DENY");
  // Tài liệu PDF/ảnh đã tự đặt `sandbox`; chỉ bổ sung frame-ancestors khi chưa có CSP.
  if (!c.res.headers.has("Content-Security-Policy")) c.res.headers.set("Content-Security-Policy", "frame-ancestors 'none'");
};

/** Route nhận byte thô (PDF, ảnh): tự kiểm MIME và dung lượng, đọc dạng stream nên không áp giới hạn JSON. */
const isBinaryUpload = (method: string, path: string): boolean =>
  (method === "PUT" && path === "/api/v1/assets") ||
  (method === "POST" && path === "/api/v1/documents/pdf") ||
  (method === "PUT" && /^\/api\/v1\/documents\/[^/]+\/file$/.test(path)) ||
  (method === "PUT" && /^\/api\/v1\/attempts\/[^/]+\/essay-images$/.test(path));

const isImport = (method: string, path: string): boolean => method === "POST" && path === "/api/v1/exams/import";

const jsonType = (v: string | undefined): boolean => (v ?? "").split(";")[0]!.trim().toLowerCase() === "application/json";

/** Đường dẫn hoặc query chứa NUL (`%00`) -> 400, không để xuống Postgres. */
export const rejectNul: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (/%00/i.test(c.req.url) || c.req.url.includes("\u0000")) return c.json({ error: "invalid_input" }, 400);
  await next();
};

/**
 * Với method ghi (khác GET/HEAD/OPTIONS):
 *  - `Sec-Fetch-Site: cross-site` -> 403 `forbidden_origin`;
 *  - có `Origin` mà host khác host của request -> 403 `forbidden_origin` (không có `Origin` thì cho qua: client không phải trình duyệt);
 *  - body không phải `application/json` (trừ upload nhị phân) -> 415 `unsupported_media_type`, nên form/text-plain từ trang khác
 *    không dựng được body JSON hợp lệ và mọi POST JSON cross-origin buộc phải qua CORS preflight.
 * Sau đó áp giới hạn kích thước body (256 KB; import đề 10 MB; upload nhị phân tự giới hạn).
 */
export const requestGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const method = c.req.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return next();

  const site = c.req.header("sec-fetch-site");
  if (site === "cross-site") return c.json({ error: "forbidden_origin" }, 403);
  const origin = c.req.header("origin");
  if (origin !== undefined) {
    const host = c.req.header("host") ?? new URL(c.req.url).host;
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = null;
    }
    if (originHost === null || originHost.toLowerCase() !== host.toLowerCase()) return c.json({ error: "forbidden_origin" }, 403);
  }

  const path = c.req.path;
  if (isBinaryUpload(method, path)) return next();
  // Trình duyệt gửi POST không body kèm `Content-Length: 0` (workerd vẫn cho `body` khác null): coi là không có body.
  const hasBody = c.req.raw.body !== null && c.req.header("content-length") !== "0";
  if (hasBody && !jsonType(c.req.header("content-type"))) {
    return c.json({ error: "unsupported_media_type" }, 415);
  }
  return bodyLimit({
    maxSize: isImport(method, path) ? IMPORT_BODY_MAX : DEFAULT_BODY_MAX,
    onError: (ctx) => ctx.json({ error: "payload_too_large" }, 413),
  })(c, next);
};
