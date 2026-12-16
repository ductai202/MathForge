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

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return `Lỗi ${e.status}: ${e.code}`;
  if (e instanceof Error) return e.message;
  return "Có lỗi xảy ra";
}
