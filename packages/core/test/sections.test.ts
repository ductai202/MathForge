import { describe, expect, it } from "vitest";
import { examSections, sectionDisplayNumbers, sectionLabel, stripLeadingQuestionLabel, type SectionQuestion } from "../src/index";

const run = (type: string, from: number, to: number, groupKey: string | null = null): SectionQuestion[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ number: from + i, type, groupKey }));

describe("examSections", () => {
  it("THPTQG 12/4/6 gives sections 1, 2, 3 whatever the input order", () => {
    const s = examSections([...run("short_answer", 17, 22), ...run("mcq", 1, 12), ...run("true_false", 13, 16)])!;
    expect([s.get(1), s.get(12), s.get(13), s.get(16), s.get(17), s.get(22)]).toEqual([1, 1, 2, 2, 3, 3]);
    expect(s.size).toBe(22);
  });

  it("no sections: one type, interleaved types, mixed-type group, empty", () => {
    expect(examSections(run("mcq", 1, 5))).toBeNull();
    expect(examSections([...run("mcq", 1, 2), ...run("short_answer", 3, 3), ...run("mcq", 4, 5)])).toBeNull();
    expect(examSections([...run("mcq", 1, 2, "g"), ...run("short_answer", 3, 4, "g")])).toBeNull();
    expect(examSections([])).toBeNull();
  });

  it("labels use Roman numerals", () => {
    expect(sectionLabel(1, "mcq")).toBe("Phần I · Trắc nghiệm");
    expect(sectionLabel(2, "true_false")).toBe("Phần II · Đúng / Sai");
    expect(sectionLabel(3, "short_answer")).toBe("Phần III · Trả lời ngắn");
  });

  it("numbers questions 1..n within each section and falls back to position otherwise", () => {
    const items = [
      { position: 1, section: 1 }, { position: 2, section: 1 },
      { position: 3, section: 2 }, { position: 4, section: 2 },
      { position: 5, section: 3 },
    ];
    expect(sectionDisplayNumbers(items)).toEqual([1, 2, 1, 2, 1]);
    expect(sectionDisplayNumbers([{ position: 1 }, { position: 2 }, { position: 3 }])).toEqual([1, 2, 3]);
  });

  it("strips conflicting leading question prefixes without mutating source blocks", () => {
    const src = [{ type: "text" as const, text: "Phần I · Câu 10. Cho hàm số $f(x)$." }];
    expect(stripLeadingQuestionLabel(src)).toEqual([{ type: "text", text: "Cho hàm số $f(x)$." }]);
    expect(src[0]!.text).toBe("Phần I · Câu 10. Cho hàm số $f(x)$.");
    expect(stripLeadingQuestionLabel([{ type: "text", text: "Câu 4: Tính tổng" }])).toEqual([{ type: "text", text: "Tính tổng" }]);
    // Không xoá hết nếu block chỉ có đúng nhãn đó
    expect(stripLeadingQuestionLabel([{ type: "text", text: "Câu 4." }])).toEqual([{ type: "text", text: "Câu 4." }]);
  });
});
