/**
 * Dấu "trình duyệt này đã bắt đầu link này" (spec §8, link công khai): chỉ lưu thời điểm, không bao giờ lưu tên hay SĐT.
 * Dùng để cảnh báo trước khi bắt đầu lần nữa; không chặn.
 */
export const guestStartedKey = (code: string) => `ttc:guest-started:${code}`;

export function markGuestStarted(code: string, now: Date = new Date()): void {
  try {
    localStorage.setItem(guestStartedKey(code), JSON.stringify({ startedAt: now.toISOString() }));
  } catch {
    /* bỏ qua: chế độ riêng tư hoặc hết chỗ */
  }
}

export function hasGuestStarted(code: string): boolean {
  try {
    return localStorage.getItem(guestStartedKey(code)) !== null;
  } catch {
    return false;
  }
}
