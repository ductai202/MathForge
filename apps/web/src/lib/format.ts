import { sectionLabel, type CommonWrong, type StudentItem } from "@ttc/core";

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

const PARTS = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function parts(d: Date) {
  const p = Object.fromEntries(PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return { dm: `${p.day}/${p.month}`, hm: `${p.hour}:${p.minute}` };
}
const dm = (d: Date) => parts(d).dm;
const hm = (d: Date) => parts(d).hm;

/** 20/12 */
export function formatDayMonth(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? dm(d) : "—";
}

/** 20/12, 22:00 */
export function formatDayMonthTime(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${dm(d)}, ${hm(d)}` : "—";
}

/** Số có dấu phẩy thập phân, tối đa 2 chữ số: 7.5 -> "7,5", 38 -> "38". */
export function formatScore(n: number): string {
  return n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

/** "Đúng một phần – 3/4 ý – 0,50 điểm": cụm đúng/sai đúng 1–3 ý. */
export function tfPartialLabel(count: number, points: number): string {
  const p = points.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `Đúng một phần – ${count}/4 ý – ${p} điểm`;
}

/** "Thứ Tư, 16/12/2026" (giờ Việt Nam). */
export function formatLongDate(d: Date = new Date()): string {
  const wd = d.toLocaleDateString("vi-VN", { timeZone: TZ, weekday: "long" });
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)}, ${formatDate(d.toISOString())}`;
}

/** 21:05, 14/12 (giờ Việt Nam) */
export function formatHmDayMonth(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : `${hm(d)}, ${dm(d)}`;
}

/** 20/12 22:00 */
export function formatDayMonthHm(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${dm(d)} ${hm(d)}` : "—";
}

/** Chỉ cho http(s) làm href (phòng thủ nhiều lớp; máy chủ đã kiểm). Khác thì null. */
export function safeHttpUrl(u: string | null | undefined): string | null {
  return u && /^https?:\/\/\S+$/i.test(u) ? u : null;
}

/** 1_258_291 -> "1,2 MB"; 327_155_712 -> "312 MB"; 10 GiB -> "10 GB". */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 1024) return `${Math.max(0, Math.round(n || 0))} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("vi-VN", { maximumFractionDigits: v >= 100 ? 0 : 1 })} ${units[i]}`;
}

/** Làm tròn 1 chữ số thập phân. */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Chênh lệch có dấu: 0.8 -> "+0,8", -0.3 -> "−0,3" (U+2212), 0 -> "0", null/không hữu hạn -> "—". */
export function formatSigned(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const r = round1(n);
  if (r === 0) return "0";
  const body = Math.abs(r).toLocaleString("vi-VN", { maximumFractionDigits: 1 });
  return `${r > 0 ? "+" : "−"}${body}`;
}

/** Điểm một dòng lịch sử: có `scale` thì quy về thang đó ("7,2"), không thì "38/50". */
export function formatHistoryScore(score: number, maxScore: number, scale: number | null): string {
  if (scale != null && maxScore > 0) return formatScore(round1((score / maxScore) * scale));
  return `${formatScore(score)}/${formatScore(maxScore)}`;
}

/** Câu chữ "sai nhiều" của thống kê từng câu (CommonWrong). Chữ cái của ý là "abcd"[index]. */
export function commonWrongText(c: CommonWrong): string {
  if (c.kind === "choice") return `${c.majority ? "đa số chọn" : "nhiều em chọn"} ${c.letter}`;
  if (c.kind === "statement") return `ý ${"abcd"[c.index] ?? c.index + 1} sai nhiều`;
  return `nhiều em ghi ${c.text}`;
}
export { classLabel } from "@ttc/core";

export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  if (!w.length) return "?";
  return (w.length === 1 ? w[0]!.slice(0, 2) : w[0]![0]! + w[w.length - 1]![0]!).toUpperCase();
}

const ITEM_TYPE_LABEL = { mcq: "Trắc nghiệm", true_false: "Đúng / Sai", short_answer: "Trả lời ngắn", essay: "Tự luận" } as const;

/** "Phần I · Trắc nghiệm", hoặc undefined khi đề không chia phần. */
export function itemSection(item: Pick<StudentItem, "section" | "type">): string | undefined {
  return item.section ? sectionLabel(item.section, item.type) : undefined;
}

/** Nhãn loại câu của học sinh: tự luận kèm điểm tối đa ("Tự luận · 2 điểm"). */
export function itemTypeLabel(item: Pick<StudentItem, "type" | "maxPoints">): string {
  const base = ITEM_TYPE_LABEL[item.type];
  return item.type === "essay" && item.maxPoints != null ? `${base} · ${formatScore(item.maxPoints)} điểm` : base;
}
