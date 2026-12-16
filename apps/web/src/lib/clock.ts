/**
 * Đồng hồ làm bài. Máy chủ quyết định giờ: lấy độ lệch so với `serverNow` một lần lúc tải,
 * sau đó mọi lần hiển thị đều tính `deadline - (giờ máy + độ lệch)`. Máy học sinh nhanh hay chậm
 * bao nhiêu cũng không ảnh hưởng.
 */

/** Độ lệch (ms) cần cộng vào giờ máy để ra giờ máy chủ. */
export function serverOffsetMs(serverNowIso: string, clientNowMs: number): number {
  const s = Date.parse(serverNowIso);
  return Number.isFinite(s) ? s - clientNowMs : 0;
}

/** Thời gian còn lại tới `deadlineIso` theo giờ máy chủ. Không bao giờ âm. */
export function remainingMs(deadlineIso: string, offsetMs: number, clientNowMs: number): number {
  const d = Date.parse(deadlineIso);
  if (!Number.isFinite(d)) return 0;
  return Math.max(0, d - (clientNowMs + offsetMs));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `"52:14"`, `"03:42"`; từ 1 giờ trở lên `"1:05:09"`. Làm tròn lên giây để chỉ hiện `00:00` khi thật sự hết giờ. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** `"Còn 3 phút 42 giây"` cho bảng danh sách câu. */
export function formatRemainingLong(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `Còn ${h} giờ ${m} phút`;
  if (m > 0) return `Còn ${m} phút ${s} giây`;
  return `Còn ${s} giây`;
}
