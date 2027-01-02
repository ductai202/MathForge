import { describe, expect, it } from "vitest";
import {
  DOC_CATEGORIES, GRADE_TRACKS, LEGACY_DOC_CATEGORIES, TRACKS, catalogExamOrderKey, entryBadge, entryFilter, sortCatalogEntries, tracksForGrades, trackFromLabel, validateBundle,
} from "../src";

describe("grade → tracks", () => {
  it("matches the spec table", () => {
    expect(GRADE_TRACKS).toEqual({ "10": ["toan10"], "11": ["toan10", "toan11"], "12": ["toan11", "toan12", "thptqg"], hsa: ["hsa"] });
  });
  it("unions grades in TRACKS order and ignores null", () => {
    expect(tracksForGrades(["hsa", null, "10"])).toEqual(["toan10", "hsa"]);
    expect(tracksForGrades([null])).toEqual([]);
    expect(tracksForGrades(["12", "11"])).toEqual(["toan10", "toan11", "toan12", "thptqg"]);
  });
  it("reads track labels with or without diacritics", () => {
    expect(trackFromLabel("Toán 10")).toBe("toan10");
    expect(trackFromLabel(" toan 12 ")).toBe("toan12");
    expect(trackFromLabel("thptqg")).toBe("thptqg");
    expect(trackFromLabel("HSA")).toBe("hsa");
    expect(trackFromLabel("Toán 9")).toBeNull();
    expect(TRACKS).toHaveLength(5);
  });
});

describe("library filters and badges", () => {
  it("maps every document category and exam purpose", () => {
    expect(DOC_CATEGORIES.map((category) => entryFilter({ kind: "document", category }))).toEqual(["ly-thuyet", "tom-tat", "chuyen-de", "de-thi"]);
    expect(DOC_CATEGORIES.map((category) => entryBadge({ kind: "document", category }))).toEqual(["LÝ THUYẾT", "TÓM TẮT", "CHUYÊN ĐỀ", "ĐỀ THI"]);
    expect(entryFilter({ kind: "exam", purpose: "practice" })).toBe("chuyen-de");
    expect(entryFilter({ kind: "exam", purpose: "selftest" })).toBe("de-thi");
    expect(entryBadge({ kind: "exam", purpose: "practice" })).toBe("ÔN TẬP");
    expect(entryBadge({ kind: "exam", purpose: "selftest" })).toBe("THI THỬ");
    expect(entryBadge({ kind: "exam", purpose: "graded" })).toBe("KIỂM TRA");
    expect(entryBadge({ kind: "node" })).toBe("CHUYÊN ĐỀ");
  });
  it("maps every legacy category onto a current one", () => {
    expect(Object.keys(LEGACY_DOC_CATEGORIES).sort()).toEqual(["Công thức", "Khác", "Lý thuyết", "Đề + đáp án"].sort());
    for (const v of Object.values(LEGACY_DOC_CATEGORIES)) expect(DOC_CATEGORIES).toContain(v);
  });
});

describe("ttc-exam/v1 exam.catalog", () => {
  const bundle = (catalog: unknown) => ({
    format: "ttc-exam/v1",
    exam: { title: "Đề", code: "de-01", catalog },
    groups: [],
    questions: [{ number: 1, type: "short_answer", content: [{ type: "text", text: "x" }], answer: "1" }],
  });
  it("accepts a track label followed by node titles", () => {
    const v = validateBundle(bundle(["Toán 10", "Ôn tập", "Chương 4. Vectơ"]));
    expect(v.ok && v.bundle.exam.catalog).toEqual(["Toán 10", "Ôn tập", "Chương 4. Vectơ"]);
  });
  it("stays optional", () => expect(validateBundle(bundle(undefined)).ok).toBe(true));
  it("rejects an unknown track and a track-only path", () => {
    const bad = validateBundle(bundle(["Toán 9", "Chương 1"]));
    expect(!bad.ok && bad.issues.map((i) => i.path)).toContain("exam.catalog[0]");
    expect(validateBundle(bundle(["Toán 10"])).ok).toBe(false);
  });
});

describe("catalog exam ordering (A01 → B01 → C01 → A02 → B02 → C02)", () => {
  it("extracts [number, levelRank] from title or code", () => {
    expect(catalogExamOrderKey("Đề A01 – Cơ bản")).toEqual([1, 0]);
    expect(catalogExamOrderKey("Đề B01 – Vận dụng")).toEqual([1, 1]);
    expect(catalogExamOrderKey("Đề C01 – Nâng cao")).toEqual([1, 2]);
    expect(catalogExamOrderKey("Luyện tập", "thptqg-II.4.3-B02")).toEqual([2, 1]);
    expect(catalogExamOrderKey("Sách tóm tắt 95 trang", null)).toBeNull();
  });

  it("sorts II.4.3 style exams by number then A/B/C while keeping non-keyed entries in place", () => {
    const input = [
      { title: "Sách lý thuyết", kind: "document" as const },
      { title: "Đề B01", kind: "exam" as const },
      { title: "Đề C01", kind: "exam" as const },
      { title: "Đề A01", kind: "exam" as const },
      { title: "Đề A02", kind: "exam" as const },
      { title: "Đề A03", kind: "exam" as const },
      { title: "Đề B02", kind: "exam" as const },
      { title: "Đề B03", kind: "exam" as const },
      { title: "Đề C02", kind: "exam" as const },
      { title: "Đề C03", kind: "exam" as const },
    ];
    expect(sortCatalogEntries(input).map((x) => x.title)).toEqual([
      "Sách lý thuyết",
      "Đề A01", "Đề B01", "Đề C01",
      "Đề A02", "Đề B02", "Đề C02",
      "Đề A03", "Đề B03", "Đề C03",
    ]);
  });
});
