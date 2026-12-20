import type { AttemptView, GuestLinkState, GuestResultView, GuestStartBody, GuestStartResult } from "@ttc/core";
import { api, ApiError } from "./api";
import type { AnswerPatch } from "./autosave";

export type GuestSubmitResult = { attemptId: string; status: "submitted"; score: number; maxScore: number; autoSubmitted: boolean };

const base = (code: string) => `/public/k/${encodeURIComponent(code)}`;

/** Khoá TanStack Query của mọi dữ liệu thuộc một link khách. */
export const guestKey = (code: string) => ["guest", code] as const;

/** Các route công khai của khách (cookie `ttc_guest` do trình duyệt tự gửi). Không bao giờ đặt SĐT/tên vào URL. */
export const guestApi = {
  state: (code: string) => api<GuestLinkState>(base(code)),
  start: (code: string, body: GuestStartBody) => api<GuestStartResult>(`${base(code)}/start`, { method: "POST", json: body }),
  attempt: (code: string) => api<AttemptView>(`${base(code)}/attempt`),
  save: (code: string, answers: AnswerPatch[]) =>
    api<{ savedAt: string; serverNow: string }>(`${base(code)}/answers`, { method: "PUT", json: { answers } }),
  submit: (code: string) => api<GuestSubmitResult>(`${base(code)}/submit`, { method: "POST" }),
  result: (code: string) => api<GuestResultView>(`${base(code)}/result`),
  callback: (code: string, phone?: string) =>
    api<void>(`${base(code)}/callback`, { method: "POST", json: phone ? { phone } : {} }),
};

/** "Bạn thao tác quá nhanh, thử lại sau N phút." (N làm tròn lên, tối thiểu 1; thiếu số giây thì "ít phút"). */
export function guestTooMany(e: unknown): string | null {
  if (!(e instanceof ApiError) || (e.status !== 429 && e.code !== "too_many_attempts")) return null;
  const raw = (e.body as { retryAfterSec?: unknown } | null)?.retryAfterSec;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return "Bạn thao tác quá nhanh, thử lại sau ít phút.";
  return `Bạn thao tác quá nhanh, thử lại sau ${Math.max(1, Math.ceil(raw / 60))} phút.`;
}

const MESSAGES: Record<string, string> = {
  captcha_failed: "Chưa xác minh được bạn không phải robot. Hãy thử lại.",
  captcha_unavailable: "Chưa kiểm tra được ô xác minh. Thử lại sau ít phút.",
  link_not_found: "Không tìm thấy link này. Kiểm tra lại đường link thầy gửi.",
  not_found: "Không tìm thấy bài làm này. Mở lại link thầy gửi.",
  link_used: "Link này không còn hiệu lực.",
  link_expired: "Link này không còn hiệu lực.",
  link_locked: "Link này không còn hiệu lực.",
  already_submitted: "Bạn đã làm đề này rồi.",
  invalid_body: "Kiểm tra lại họ tên và số điện thoại.",
  guest_unauthorized: "Phiên làm bài đã hết. Mở lại link để làm tiếp.",
  attempt_closed: "Bài đã được nộp.",
  already_checked: "Câu này đã chốt, không sửa được nữa.",
  not_submitted: "Bài chưa được nộp.",
};

/** Thông báo tiếng Việt cho lỗi API của khách; không bao giờ lộ mã lỗi thô. */
export function guestError(e: unknown): string {
  if (e instanceof ApiError) {
    const m = guestTooMany(e) ?? MESSAGES[e.code];
    if (m) return m;
    return e.status >= 500 ? "Máy chủ đang gặp sự cố. Thử lại sau ít phút." : "Có lỗi xảy ra. Thử lại sau.";
  }
  if (e instanceof TypeError) return "Không kết nối được mạng. Kiểm tra mạng rồi thử lại.";
  return "Có lỗi xảy ra. Thử lại sau.";
}
