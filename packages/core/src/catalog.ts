import { foldVi } from "./tags";

/** Khối nội dung của thư viện. */
export const TRACKS = ["toan10", "toan11", "toan12", "thptqg", "hsa"] as const;
export type Track = (typeof TRACKS)[number];
export const TRACK_LABELS: Record<Track, string> = { toan10: "Toán 10", toan11: "Toán 11", toan12: "Toán 12", thptqg: "THPTQG", hsa: "HSA" };

/** Khối của một lớp. */
export const CLASS_GRADES = ["10", "11", "12", "hsa"] as const;
export type ClassGrade = (typeof CLASS_GRADES)[number];
export const GRADE_LABELS: Record<ClassGrade, string> = { "10": "Khối 10", "11": "Khối 11", "12": "Khối 12", hsa: "Lớp ôn HSA" };

/** Lớp khối nào được xem khối nội dung nào. SQL quyền xem dựng `VALUES` từ chính bảng này. */
export const GRADE_TRACKS: Record<ClassGrade, readonly Track[]> = {
  "10": ["toan10"],
  "11": ["toan10", "toan11"],
  "12": ["toan11", "toan12", "thptqg"],
  hsa: ["hsa"],
};

export function tracksForGrades(grades: (ClassGrade | null)[]): Track[] {
  return TRACKS.filter((t) => grades.some((g) => g !== null && GRADE_TRACKS[g].includes(t)));
}

export function trackFromLabel(s: string): Track | null {
  const k = foldVi(s);
  return TRACKS.find((t) => t === k || foldVi(TRACK_LABELS[t]) === k) ?? null;
}

export const CATALOG_PURPOSES = ["practice", "selftest", "graded"] as const;
export type CatalogPurpose = (typeof CATALOG_PURPOSES)[number];

export const CATALOG_TITLE_MAX = 120;
/** Độ sâu tính từ mục gốc của khối = 1. */
export const CATALOG_MAX_DEPTH = 6;

export const LIBRARY_FILTERS = [
  { key: "all", label: "Tất cả" },
  { key: "ly-thuyet", label: "Sách lý thuyết" },
  { key: "tom-tat", label: "Sách tóm tắt" },
  { key: "chuyen-de", label: "Chuyên đề ôn" },
  { key: "de-thi", label: "Đề thi" },
] as const;
export type LibraryFilter = (typeof LIBRARY_FILTERS)[number]["key"];

export type LibraryEntryRef =
  | { kind: "document"; category: string }
  | { kind: "exam"; purpose: CatalogPurpose; hasEssay?: boolean }
  | { kind: "node" };

type EntryFilter = Exclude<LibraryFilter, "all">;
const DOCUMENT_ENTRY: Record<string, { filter: EntryFilter; badge: string }> = {
  "Sách lý thuyết": { filter: "ly-thuyet", badge: "LÝ THUYẾT" },
  "Sách tóm tắt": { filter: "tom-tat", badge: "TÓM TẮT" },
  "Chuyên đề ôn": { filter: "chuyen-de", badge: "CHUYÊN ĐỀ" },
  "Đề thi": { filter: "de-thi", badge: "ĐỀ THI" },
};
const EXAM_BADGES: Record<CatalogPurpose, string> = { practice: "ÔN TẬP", selftest: "THI THỬ", graded: "KIỂM TRA" };

/** Loại tài liệu lạ được coi là chuyên đề. */
const documentEntry = (category: string) => DOCUMENT_ENTRY[category] ?? DOCUMENT_ENTRY["Chuyên đề ôn"]!;

export function entryFilter(e: LibraryEntryRef): EntryFilter {
  if (e.kind === "document") return documentEntry(e.category).filter;
  if (e.kind === "exam") return e.purpose === "practice" ? "chuyen-de" : "de-thi";
  return "chuyen-de";
}

export function entryBadge(e: LibraryEntryRef): string {
  if (e.kind === "document") return documentEntry(e.category).badge;
  if (e.kind === "exam") return e.hasEssay ? "TỰ LUẬN" : EXAM_BADGES[e.purpose];
  return "CHUYÊN ĐỀ";
}
