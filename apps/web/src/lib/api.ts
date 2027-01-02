export const API_BASE = "/api/v1";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: unknown;

  constructor(status: number, code: string, body: unknown = null) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export type ApiInit = Omit<RequestInit, "body"> & {
  /** Gửi JSON: tự đặt Content-Type và stringify. */
  json?: unknown;
  body?: BodyInit | null;
};

/**
 * Gọi API của TTC. Luôn gửi cookie phiên. Lỗi (không phải 2xx) thì throw `ApiError`.
 * `path` bắt đầu bằng `/`, ví dụ `/auth/me` (tự thêm tiền tố `/api/v1`).
 */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const h = new Headers(headers);
  let body = rest.body;
  if (json !== undefined) {
    h.set("Content-Type", "application/json");
    body = JSON.stringify(json);
  }
  const res = await fetch(`${API_BASE}${path}`, { ...rest, body, headers: h, credentials: "include" });
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const code =
      parsed && typeof parsed === "object" && typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : "http_error";
    throw new ApiError(res.status, code, parsed);
  }
  return parsed as T;
}

/** Thông báo tiếng Việt khi máy chủ trả 429 `too_many_attempts` (làm tròn lên phút, tối thiểu 1); lỗi khác thì null. */
export function tooManyMessage(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.code !== "too_many_attempts") return null;
  const raw = (e.body as { retryAfterSec?: unknown } | null)?.retryAfterSec;
  const sec = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  const min = Math.max(1, Math.ceil(sec / 60));
  return `Bạn thử quá nhiều lần. Vui lòng đợi ${min} phút rồi thử lại.`;
}

/** Câu tiếng Việt cho lỗi bất kỳ; không lộ mã HTTP hay mã lỗi thô. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status >= 500) return "Máy chủ đang gặp sự cố. Thử lại sau ít phút.";
    if (e.status === 400) return "Thông tin chưa hợp lệ. Kiểm tra lại các ô đã nhập.";
    if (e.status === 401) return "Phiên đăng nhập đã hết. Hãy đăng nhập lại.";
    if (e.status === 403) return "Phiên đăng nhập đã đổi sang tài khoản khác hoặc bạn không có quyền xem trang này. Hãy tải lại trang hoặc đăng nhập lại.";
    return "Thử lại sau ít phút.";
  }
  if (e instanceof TypeError) return "Không kết nối được mạng. Kiểm tra mạng rồi thử lại.";
  return "Có lỗi xảy ra. Thử lại sau.";
}
