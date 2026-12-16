import { describe, expect, it } from "vitest";
import { TexError, maskMath, readGroup, readOptional, stripComments } from "../src/tex/reader";

describe("readGroup", () => {
  it("đếm ngoặc cân bằng, bỏ qua \\{ và \\}", () => {
    const r = readGroup("\\cau{a $\\{x\\}$ {b} c} tail", 4);
    expect(r.content).toBe("a $\\{x\\}$ {b} c");
    expect(r.end).toBe("\\cau{a $\\{x\\}$ {b} c}".length);
  });
  it("throw TexError khi không cân bằng", () => {
    expect(() => readGroup("{a", 0)).toThrow(TexError);
    expect(() => readGroup("{a {b}", 0)).toThrow(TexError);
  });
  it("throw khi không bắt đầu bằng {", () => {
    expect(() => readGroup("a", 0)).toThrow(TexError);
  });
  it("công thức chứa } cân bằng bên trong \\cau không cắt sai", () => {
    const src = "\\cau{Tính $\\dfrac{1}{2}$ và $\\sqrt{x^{2}}$ ra $\\left\\{ a \\right\\}$.} sau";
    expect(readGroup(src, 4).content).toBe("Tính $\\dfrac{1}{2}$ và $\\sqrt{x^{2}}$ ra $\\left\\{ a \\right\\}$.");
  });
  it("\\\\ đứng trước { vẫn đếm { (không bị coi là escape)", () => {
    expect(readGroup("{a\\\\{b}c}", 0).content).toBe("a\\\\{b}c");
  });
});

describe("readOptional", () => {
  it("đọc [..]", () => {
    expect(readOptional("[0.85\\linewidth]{x}", 0)).toEqual({ content: "0.85\\linewidth", end: 16 });
  });
  it("trả về null khi không có", () => {
    expect(readOptional("{x}", 0)).toBeNull();
  });
  it("bỏ qua khoảng trắng đứng trước", () => {
    expect(readOptional("  [4]x", 0)).toEqual({ content: "4", end: 5 });
  });
  it("[ lồng nhau, ] trong {} không kết thúc", () => {
    expect(readOptional("[a{]}b[c]]x", 0)?.content).toBe("a{]}b[c]");
  });
});

describe("stripComments", () => {
  it("xoá chú thích, giữ \\%", () => {
    expect(stripComments("a % c\nb \\% d")).toBe("a \nb \\% d");
  });
  it("\\\\% là xuống dòng rồi đến chú thích", () => {
    expect(stripComments("a\\\\% c\nb")).toBe("a\\\\\nb");
  });
  it("dòng chỉ có chú thích để lại dòng trống", () => {
    expect(stripComments("% \\input{x}\n\\input{y}")).toBe("\n\\input{y}");
  });
  it("chú thích ở cuối file không có newline", () => {
    expect(stripComments("a%b")).toBe("a");
  });
});

describe("maskMath", () => {
  it("che công thức, giữ độ dài", () => {
    const s = "a $x$ b $$y$$ c \\(z\\) d \\[w\\] e";
    const m = maskMath(s);
    expect(m.length).toBe(s.length);
    expect(m.replace(/\u0001/g, "#")).toBe("a ### b ##### c ##### d ##### e");
  });
  it("\\$ không mở công thức", () => {
    expect(maskMath("a \\$ b $x$")).toBe("a \\$ b \u0001\u0001\u0001");
  });
});
