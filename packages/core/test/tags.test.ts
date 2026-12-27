import { describe, expect, it } from "vitest";
import {
  DOC_CATEGORIES,
  FLAG_TAG,
  MAX_DOC_BYTES,
  ROSTER_MAX_ROWS,
  STORAGE_QUOTA_BYTES,
  foldVi,
  isTopicTag,
  questionSearchText,
  tagKey,
  type QuestionInput,
} from "../src/index";

const text = (t: string) => [{ type: "text" as const, text: t }];

describe("tagKey", () => {
  it("merges case, spacing and NFD variants", () => {
    const a = tagKey("Hàm số");
    expect(tagKey(" hàm  số ")).toBe(a);
    expect(tagKey("Hàm số".normalize("NFD"))).toBe(a);
    expect(a).toBe("hàm số");
  });
});

describe("isTopicTag", () => {
  it("rejects the flag tag and blank strings", () => {
    expect(FLAG_TAG).toBe("can-kiem-tra");
    expect(isTopicTag("can-kiem-tra")).toBe(false);
    expect(isTopicTag("  ")).toBe(false);
    expect(isTopicTag("")).toBe(false);
    expect(isTopicTag("Hàm số")).toBe(true);
  });
});

describe("foldVi", () => {
  it("strips diacritics, maps đ and lowercases", () => {
    expect(foldVi("Mũ – Lôgarit  ĐẠO HÀM")).toBe("mu – logarit dao ham");
    expect(foldVi("đường Đức")).toBe("duong duc");
  });
});

describe("questionSearchText", () => {
  it("folds text, drops latex commands and the word text", () => {
    const q: QuestionInput = {
      number: 1,
      type: "mcq",
      content: text("Đạo hàm của $y=\\ln(3^x+2)$"),
      choices: [text("$\\frac{1}{x}$ Một"), text("b"), text("c"), text("d")],
      answer: "A",
    };
    const s = questionSearchText(q);
    expect(s).toContain("dao ham cua");
    expect(s).toContain("ln(3^x+2)");
    expect(s).not.toContain("\\ln");
    expect(s).not.toContain("text");
    expect(s).toContain("mot");
  });

  it("drops structural latex commands but keeps function names", () => {
    const q: QuestionInput = {
      number: 3,
      type: "short_answer",
      content: text("$\\dfrac{\\sin x}{\\sqrt{2}} \\left( \\cos x \\right) \\cdot \\lim_{x\\to 0} \\log x \\text{ab}$"),
      answer: "1",
    } as QuestionInput;
    const words = questionSearchText(q).split(/[^a-z]+/);
    for (const w of ["dfrac", "left", "right", "cdot", "sqrt"]) expect(words).not.toContain(w);
    for (const w of ["sin", "cos", "lim", "log", "ab"]) expect(words).toContain(w);
  });

  it("includes statements and table cells", () => {
    const q: QuestionInput = {
      number: 2,
      type: "true_false",
      content: [{ type: "table", rows: [[{ text: "Bảng Số" }]] }],
      statements: [text("Ý một"), text("b"), text("c"), text("d")],
      answer: [true, false, true, true],
    };
    const s = questionSearchText(q);
    expect(s).toContain("bang so");
    expect(s).toContain("y mot");
  });

  it("includes variation block points and values", () => {
    const q: QuestionInput = {
      number: 4,
      type: "short_answer",
      content: [
        {
          type: "variation",
          points: [
            { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } },
            { x: "$0$", d: "0", f: { text: "$0$", at: "high" } },
            { x: "$2$", d: "0", f: { text: "$-4$", at: "low" } },
            { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } },
          ],
          signs: ["+", "-", "+"],
        },
      ],
      answer: "1",
    };
    expect(questionSearchText(q)).toContain("-4");
  });
});

describe("limits", () => {
  it("exposes the P4 constants", () => {
    expect(MAX_DOC_BYTES).toBe(52_428_800);
    expect(STORAGE_QUOTA_BYTES).toBe(9 * 1024 ** 3);
    // mức chặn (95%) phải nằm dưới 10 GB (10^10 byte) miễn phí của R2
    expect(STORAGE_QUOTA_BYTES * 0.95).toBeLessThan(10_000_000_000);
    expect(ROSTER_MAX_ROWS).toBe(300);
    expect(DOC_CATEGORIES).toEqual(["Sách lý thuyết", "Sách tóm tắt", "Chuyên đề ôn", "Đề thi"]);
  });
});
