export const MAX_DOC_BYTES = 52_428_800;
// R2 miễn phí 10 GB (10^10 byte). Chặn ở 95% của 9 GiB ≈ 9,2 GB để không bao giờ bị tính tiền lưu trữ.
export const STORAGE_QUOTA_BYTES = 9 * 1024 ** 3;
export const ROSTER_MAX_ROWS = 300;
export const DOC_CATEGORIES = ["Lý thuyết", "Đề + đáp án", "Công thức", "Khác"] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number];

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);

/** Chỉ `https://` tới đúng host YouTube, không kèm user/mật khẩu, không đổi cổng. Cùng luật với máy chủ. */
export function isYoutubeUrl(u: string): boolean {
  if (typeof u !== "string" || u.length > 2000) return false;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  return url.protocol === "https:" && YOUTUBE_HOSTS.has(url.hostname) && !url.username && !url.password && url.port === "";
}

/** "Lớp 12A1"; tên lớp đã bắt đầu bằng "Lớp" thì giữ nguyên (tránh "Lớp Lớp …"). */
export function classLabel(name: string): string {
  return /^lớp(\s|$)/i.test(name.normalize("NFC")) ? name : `Lớp ${name}`;
}
