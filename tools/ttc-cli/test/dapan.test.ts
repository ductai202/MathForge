import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { attachAnswers } from "../src/dethi/merge";
import { answerCellToValue, parseDapan } from "../src/dethi/parse-dapan";
import type { ParsedQuestion } from "../src/dethi/parse-exam";

const fixture = readFileSync(new URL("./fixtures/mini-project/chapters/dapan.tex", import.meta.url), "utf8");
const t = (s: string): ParsedQuestion["content"] => [{ type: "text", text: s }];
const four = [t("a"), t("b"), t("c"), t("d")];

function qs(): ParsedQuestion[] {
  return [
    { number: 1, type: "short_answer", content: t("q1") },
    { number: 2, type: "mcq", content: t("q2"), choices: four },
    { number: 3, type: "true_false", content: t("q3"), statements: four },
  ];
}

describe("answerCellToValue", () => {
  it("phân số", () => {
    expect(answerCellToValue("$\\dfrac{4}{3}$")).toEqual({ kind: "value", value: "4/3" });
    expect(answerCellToValue("$-\\dfrac{1}{2}$")).toEqual({ kind: "value", value: "-1/2" });
    expect(answerCellToValue("$\\dfrac{-1}{2}$")).toEqual({ kind: "value", value: "-1/2" });
    expect(answerCellToValue("$\\frac{ 4 }{ 3 }$")).toEqual({ kind: "value", value: "4/3" });
    expect(answerCellToValue("4/3")).toEqual({ kind: "value", value: "4/3" });
  });
  it("số âm, dấu trừ Unicode, khoảng trắng", () => {
    expect(answerCellToValue("$-120$")).toEqual({ kind: "value", value: "-120" });
    expect(answerCellToValue("−3")).toEqual({ kind: "value", value: "-3" });
    expect(answerCellToValue("- 3")).toEqual({ kind: "value", value: "-3" });
    expect(answerCellToValue("$-3$")).toEqual({ kind: "value", value: "-3" });
  });
  it("số thập phân kiểu Việt Nam", () => {
    expect(answerCellToValue("1,5")).toEqual({ kind: "value", value: "1,5" });
    expect(answerCellToValue("$1{,}5$")).toEqual({ kind: "value", value: "1,5" });
    expect(answerCellToValue("0.25")).toEqual({ kind: "value", value: "0.25" });
    expect(answerCellToValue("5 575")).toEqual({ kind: "value", value: "5575" });
  });
  it("chữ cái", () => {
    expect(answerCellToValue("C")).toEqual({ kind: "letter", letter: "C" });
    expect(answerCellToValue(" b ")).toEqual({ kind: "letter", letter: "B" });
    expect(answerCellToValue("\\textbf{D}")).toEqual({ kind: "letter", letter: "D" });
  });
  it("đúng/sai", () => {
    expect(answerCellToValue("ĐSĐĐ")).toEqual({ kind: "tf", values: [true, false, true, true] });
    expect(answerCellToValue("Đ S S Đ")).toEqual({ kind: "tf", values: [true, false, false, true] });
    expect(answerCellToValue("ĐS,ĐĐ")).toEqual({ kind: "tf", values: [true, false, true, true] });
    expect(answerCellToValue("SSSS")).toEqual({ kind: "tf", values: [false, false, false, false] });
  });
  it("giá trị không phải số giữ nguyên chuỗi; phân số không số giữ nguyên", () => {
    expect(answerCellToValue("$\\dfrac{\\sqrt{3}}{2}$")).toEqual({ kind: "value", value: "\\dfrac{\\sqrt{3}}{2}" });
    expect(answerCellToValue("$x=2$")).toEqual({ kind: "value", value: "x=2" });
  });
});

describe("parseDapan", () => {
  const m = parseDapan(fixture);
  it("khoá và giá trị", () => {
    expect([...m.keys()]).toEqual(["demh", "01"]);
    expect(m.get("01")?.get(1)).toBe("25");
    expect(m.get("01")?.get(2)).toBe("B");
    expect(m.get("01")?.get(4)).toBe("ĐSĐĐ");
    expect(m.get("demh")?.get(1)).toBe("$-\\dfrac{1}{2}$");
  });
  it("bảng 50 ô nhiều dòng", () => {
    const rows = Array.from({ length: 10 }, (_, r) => Array.from({ length: 5 }, (_, c) => `Câu ${String(c * 10 + r + 1).padStart(2, "0")} & X${c * 10 + r + 1}`).join(" & ")).join(" \\\\\n\\hline\n");
    const mm = parseDapan(`\\dapansub{Đáp án Đề số 7}\n\\begin{tabular}{|c|}\n${rows}\\\\\n\\end{tabular}`);
    expect(mm.get("07")?.size).toBe(50);
    expect(mm.get("07")?.get(50)).toBe("X50");
    expect(mm.get("07")?.get(11)).toBe("X11");
  });
  it("tiêu đề lạ cảnh báo, bảng trùng cảnh báo", () => {
    const w: string[] = [];
    const mm = parseDapan(
      "\\dapansub{Phụ lục}\\begin{tabular}{c}Câu 1 & A\\end{tabular}\n\\dapansub{Đáp án Đề số 01}\\begin{tabular}{cc}Câu 1 & A & Câu 1 & B\\end{tabular}\n\\dapansub{Đáp án Đề số 02}",
      (x) => w.push(x),
    );
    expect(mm.get("01")?.get(1)).toBe("A");
    expect(w.some((x) => x.includes("Phụ lục"))).toBe(true);
    expect(w.some((x) => x.includes("nhiều lần"))).toBe(true);
    expect(w.some((x) => x.includes('"02"') && x.includes("không tìm thấy"))).toBe(true);
  });
});

describe("attachAnswers", () => {
  it("ghép đúng khi khớp kiểu", () => {
    const w: string[] = [];
    const r = attachAnswers(qs(), new Map([[1, "$\\dfrac{4}{3}$"], [2, "C"], [3, "ĐSSĐ"]]), (m) => w.push(m));
    expect(w).toEqual([]);
    expect(r[0]).toMatchObject({ type: "short_answer", answer: "4/3", groupId: null });
    expect(r[1]).toMatchObject({ type: "mcq", answer: "C" });
    expect(r[2]).toMatchObject({ type: "true_false", answer: [true, false, false, true] });
    expect(r[0].tags).toBeUndefined();
  });
  it("mcq nhận ô số: cảnh báo, A và gắn nhãn", () => {
    const w: string[] = [];
    const r = attachAnswers(qs(), new Map([[1, "5"], [2, "7"], [3, "ĐĐĐĐ"]]), (m) => w.push(m));
    const warn2 = w.filter((m) => m.includes("câu 2"));
    expect(warn2).toHaveLength(1);
    expect(warn2[0]).toContain("mcq");
    expect(r[1]).toMatchObject({ type: "mcq", answer: "A", tags: ["can-kiem-tra"] });
  });
  it("thiếu câu và thừa câu", () => {
    const w: string[] = [];
    const four4 = [...qs(), { number: 4, type: "short_answer", content: t("q4") } as ParsedQuestion];
    const r = attachAnswers(four4, new Map([[1, "1"], [2, "A"], [3, "ĐĐĐĐ"], [9, "C"]]), (m) => w.push(m));
    expect(w.some((m) => m.includes("thiếu đáp án câu 4"))).toBe(true);
    expect(w.some((m) => m.includes("thừa") && m.includes("9"))).toBe(true);
    expect(r[3]).toMatchObject({ answer: "?", tags: ["can-kiem-tra"] });
  });
  it("tf nhận chữ cái; short nhận chữ cái và Đ/S", () => {
    const w: string[] = [];
    const base: ParsedQuestion[] = [
      { number: 1, type: "true_false", content: t("a"), statements: four },
      { number: 2, type: "short_answer", content: t("b") },
      { number: 3, type: "short_answer", content: t("c") },
    ];
    const r = attachAnswers(base, new Map([[1, "B"], [2, "C"], [3, "ĐSĐĐ"]]), (m) => w.push(m));
    expect(w).toHaveLength(3);
    expect(r[0]).toMatchObject({ answer: [false, false, false, false], tags: ["can-kiem-tra"] });
    expect(r[1]).toMatchObject({ answer: "C", tags: ["can-kiem-tra"] });
    expect(r[2]).toMatchObject({ answer: "ĐSĐĐ", tags: ["can-kiem-tra"] });
  });
  it("không có bảng đáp án: cảnh báo, mọi câu gắn nhãn, không báo thiếu từng câu", () => {
    const w: string[] = [];
    const r = attachAnswers(qs(), undefined, (m) => w.push(m));
    expect(w).toHaveLength(1);
    expect(r.every((q) => q.tags?.includes("can-kiem-tra"))).toBe(true);
  });
  it("ô trống cảnh báo; tag cũ được giữ", () => {
    const w: string[] = [];
    const input = qs();
    input[1].tags = ["hinh"];
    const r = attachAnswers(input, new Map([[1, "1"], [2, "  "], [3, "ĐĐĐĐ"]]), (m) => w.push(m));
    expect(w.some((m) => m.includes("câu 2") && m.includes("trống"))).toBe(true);
    expect(r[1].tags).toEqual(["hinh", "can-kiem-tra"]);
  });
  it("kết quả luôn qua validateBundle", async () => {
    const { validateBundle } = await import("@ttc/core");
    const r = attachAnswers(qs(), new Map([[1, "x"], [2, "7"]]), () => {});
    const res = validateBundle({ format: "ttc-exam/v1", exam: { title: "t", code: "ab-de01" }, groups: [], questions: r });
    expect(res.ok).toBe(true);
  });
});
