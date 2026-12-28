import { describe, expect, it } from "vitest";
import { contentWarnings, type QuestionInput } from "../src";

describe("contentWarnings", () => {
  it("warns about an arrow table and a figure without alt text", () => {
    const q = {
      number: 1,
      type: "short_answer",
      answer: "1",
      content: [
        { type: "table", rows: [[{ text: "$y$" }, { text: "$\\nearrow$" }]] },
        { type: "image", src: "asset:x" },
      ],
    } as QuestionInput;
    expect(contentWarnings(q)).toEqual([
      { path: "content[0]", message: "Bảng có mũi tên nhưng là bảng lưới: nên đổi sang bảng biến thiên hoặc ảnh." },
      { path: "content[1]", message: "Hình chưa có mô tả." },
    ]);
  });

  it("checks choices, statements and solution, and ignores clean blocks", () => {
    const mcq = {
      number: 1,
      type: "mcq",
      answer: "A",
      content: [
        { type: "text", text: "Câu hỏi" },
        { type: "table", rows: [[{ text: "$x$" }, { text: "1" }]] },
        { type: "image", src: "asset:x", alt: "Đồ thị" },
      ],
      choices: [
        [{ type: "image", src: "asset:a", alt: "   " }],
        [{ type: "text", text: "B" }],
        [{ type: "text", text: "C" }],
        [{ type: "text", text: "D" }],
      ],
      solution: [{ type: "table", rows: [[{ text: "↘" }]] }],
    } as QuestionInput;
    expect(contentWarnings(mcq)).toEqual([
      { path: "choices[0][0]", message: "Hình chưa có mô tả." },
      { path: "solution[0]", message: "Bảng có mũi tên nhưng là bảng lưới: nên đổi sang bảng biến thiên hoặc ảnh." },
    ]);

    const tf = {
      number: 2,
      type: "true_false",
      answer: [true, false, true, false],
      content: [{ type: "text", text: "Đúng sai" }],
      statements: [
        [{ type: "text", text: "a" }],
        [{ type: "image", src: "asset:b" }],
        [{ type: "text", text: "c" }],
        [{ type: "text", text: "d" }],
      ],
    } as QuestionInput;
    expect(contentWarnings(tf)).toEqual([{ path: "statements[1][0]", message: "Hình chưa có mô tả." }]);
  });
});
