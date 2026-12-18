import type { GuestLevel, GuestStatus, GuestTagVerdict, ResultView } from "./api-types";

export function guestLevel(score: number, maxScore: number): GuestLevel {
  if (!(maxScore > 0)) return "Cần cố gắng";
  const s100 = score * 100; // so sánh tích, tránh sai số của phép chia
  if (s100 >= 80 * maxScore) return "Giỏi";
  if (s100 >= 60 * maxScore) return "Khá";
  if (s100 >= 40 * maxScore) return "Trung bình";
  return "Cần cố gắng";
}

/** Tối đa 2 tag "Tốt" (tỉ lệ cao nhất) rồi 2 tag "Cần cải thiện" (thấp nhất); chỉ xét total >= 2. */
export function tagVerdicts(byTag: ResultView["byTag"]): GuestTagVerdict[] {
  const rows = byTag
    .filter((t) => t.total >= 2)
    .map((t, i) => ({ ...t, i, ratio: t.correct / t.total }));
  const good = rows.filter((t) => t.ratio >= 0.6).sort((a, b) => b.ratio - a.ratio || a.i - b.i).slice(0, 2);
  const improve = rows.filter((t) => t.ratio < 0.6).sort((a, b) => a.ratio - b.ratio || a.i - b.i).slice(0, 2);
  const out = (t: (typeof rows)[number], verdict: GuestTagVerdict["verdict"]): GuestTagVerdict =>
    ({ tag: t.tag, verdict, correct: t.correct, total: t.total });
  return [...good.map((t) => out(t, "good")), ...improve.map((t) => out(t, "improve"))];
}

export function teacherRef(displayName: string): string {
  return displayName.charAt(0).toLowerCase() + displayName.slice(1);
}

export function consentText(teacherName: string): string {
  return `Thông tin chỉ dùng để ${teacherRef(teacherName)} liên hệ tư vấn.`;
}

export const GUEST_STATUS_LABEL: Record<GuestStatus, string> = {
  new: "Chưa liên hệ",
  wants_callback: "Muốn tư vấn",
  called_enrolled: "Đã gọi · đăng ký lớp",
  called_pending: "Đã gọi · chưa chốt",
};

export const DEFAULT_CTA: { title: string; body: string } = {
  title: "Muốn tăng điểm nhanh hơn?",
  body: "Thầy sẽ gọi tư vấn lộ trình riêng dựa trên bài làm này — miễn phí, không ràng buộc.",
};
