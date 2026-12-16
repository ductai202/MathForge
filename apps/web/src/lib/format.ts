const TZ = "Asia/Ho_Chi_Minh";

/** 16/12/2026 */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
}

/** 16/12/2026 09:12 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const t = d.toLocaleTimeString("vi-VN", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  return `${formatDate(iso)} ${t}`;
}

export function formatNumber(n: number): string {
  return n.toLocaleString("vi-VN");
}

export const SOURCE_LABEL: Record<string, string> = { api: "API", cli: "CLI", web: "Web" };
export const STATUS_LABEL: Record<string, string> = {
  draft: "Nháp",
  published: "Đã xuất bản",
  archived: "Lưu trữ",
};
export const FLAG_TAG = "can-kiem-tra";
