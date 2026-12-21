import { AI_ERROR_MESSAGES, aiGradeSchema, type AiErrorCode, type AiGrade, type AiProvider } from "@ttc/core";

/** `text` = đề + thang chấm + lời giải + phần gõ (dựng ở prompt.ts). Ảnh đề đứng trước, ảnh bài làm sau, đúng thứ tự trang. */
export type GradeInput = { system: string; text: string; questionImageUrls: string[]; answerImageUrls: string[]; maxes: number[] };
export type ProviderConfig = { apiKey: string; model: string; fetch: typeof fetch; maxRetries: number; timeoutMs: number };
export type ProviderError = { code: AiErrorCode; message: string; status?: number };
export type ProviderResult = { ok: true; output: AiGrade; model: string } | { ok: false; error: ProviderError };
export type PingResult = { ok: true } | { ok: false; error: ProviderError };

export interface GradingProvider {
  id: AiProvider;
  grade(input: GradeInput, cfg: ProviderConfig): Promise<ProviderResult>;
  ping(cfg: ProviderConfig): Promise<PingResult>;
}

export const TIMEOUT_MS = 90_000;
export const MAX_OUTPUT_TOKENS = 8000;

export function fail(code: AiErrorCode, extra = "", status?: number): { ok: false; error: ProviderError } {
  return { ok: false, error: { code, message: AI_ERROR_MESSAGES[code] + extra, ...(status != null ? { status } : {}) } };
}

/** Che mọi lần xuất hiện của key (nhà cung cấp đôi khi lặp lại key trong thông báo lỗi). */
export function redact(text: string, apiKey: string): string {
  return apiKey ? text.split(apiKey).join("***") : text;
}

export function httpError(status: number, providerMessage: string, apiKey: string): ProviderError {
  const code: AiErrorCode =
    status === 401 || status === 403 ? "auth_failed"
    : status === 429 ? "rate_limited"
    : status === 400 || status === 404 || status === 413 || status === 422 ? "bad_request"
    : "provider_error";
  const msg = redact(providerMessage, apiKey).slice(0, 300);
  return { code, status, message: `${AI_ERROR_MESSAGES[code]} (${status}: ${msg})` };
}

export function parseGrade(raw: string, maxes: number[]): { ok: true; output: AiGrade } | { ok: false; error: ProviderError } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail("bad_output", " (không phải JSON)");
  }
  const r = aiGradeSchema(maxes).safeParse(json);
  if (r.success) return { ok: true, output: r.data };
  const i = r.error.issues[0];
  const detail = i ? ` (${i.path.join(".") || "gốc"}: ${i.message})` : "";
  return { ok: false, error: { code: "bad_output", message: (AI_ERROR_MESSAGES.bad_output + detail).slice(0, 300) } };
}

/** Lỗi ném từ fetch thô (không qua SDK): timeout hoặc mạng. Không bao giờ lộ key. */
export function thrownError(e: unknown): { ok: false; error: ProviderError } {
  const name = (e as { name?: string } | null)?.name;
  if (name === "TimeoutError" || name === "AbortError") return fail("timeout");
  return fail("network");
}

export async function errorMessageOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: unknown } | string };
    const e = body?.error;
    if (typeof e === "string") return e;
    if (e && typeof e.message === "string") return e.message;
  } catch {
    /* body không phải JSON */
  }
  return "";
}
