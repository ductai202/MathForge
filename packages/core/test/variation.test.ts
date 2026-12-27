import { describe, expect, it } from "vitest";
import { BlockSchema, examBundleJsonSchema, hasVariationArrows, variationArrows, variationFromTable, variationLabels, variationText, type TableBlock, type VariationBlock } from "../src";

/** y = x³ − 3x² */
const cubic: VariationBlock = {
  type: "variation",
  points: [
    { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } },
    { x: "$0$", d: "0", f: { text: "$0$", at: "high" } },
    { x: "$2$", d: "0", f: { text: "$-4$", at: "low" } },
    { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } },
  ],
  signs: ["+", "-", "+"],
};
/** y = (x+1)/(x−1) */
const hyperbola: VariationBlock = {
  type: "variation",
  points: [
    { x: "$-\\infty$", f: { text: "$1$", at: "high" } },
    { x: "$1$", d: "||", left: { text: "$-\\infty$", at: "low" }, right: { text: "$+\\infty$", at: "high" } },
    { x: "$+\\infty$", f: { text: "$1$", at: "low" } },
  ],
  signs: ["-", "-"],
};
const issues = (b: unknown) => BlockSchema.safeParse(b).error?.issues.map((i) => i.path.join(".")) ?? [];

describe("variation block", () => {
  it("accepts valid tables and derives arrows from levels", () => {
    expect(BlockSchema.parse(cubic)).toEqual(cubic);
    expect(BlockSchema.parse(hyperbola)).toEqual(hyperbola);
    expect(variationArrows(cubic).map((a) => a.dir)).toEqual(["up", "down", "up"]);
    expect(variationArrows(hyperbola)).toEqual([{ from: 0, to: 1, dir: "down" }, { from: 1, to: 2, dir: "down" }]);
  });
  it("one arrow spans a critical point that has no value (inflection)", () => {
    const b: VariationBlock = { type: "variation", signs: ["+", "+"], points: [
      { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } }, { x: "$0$", d: "0" }, { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } }] };
    expect(BlockSchema.safeParse(b).success).toBe(true);
    expect(variationArrows(b)).toEqual([{ from: 0, to: 2, dir: "up" }]);
  });
  it("rejects contradictions with the exact path", () => {
    expect(issues({ ...cubic, signs: ["-", "-", "+"] })).toEqual(["signs.0"]);           // dấu − nhưng giá trị đi lên
    expect(issues({ ...cubic, signs: ["+", "-"] })).toEqual(["signs"]);
    expect(issues({ ...cubic, points: cubic.points.map((p, i) => (i === 1 ? { x: p.x, d: p.d } : p)) })).toEqual(["signs.0"]); // đổi dấu mà thiếu cực trị: low→low, dấu + sai trước
    expect(issues({ ...cubic, points: [{ x: "a" }, ...cubic.points.slice(1)] })).toEqual(["points.0"]);
    expect(issues({ ...hyperbola, points: hyperbola.points.map((p, i) => (i === 1 ? { ...p, f: { text: "0", at: "mid" } } : p)) })).toEqual(["points.1"]);
    expect(issues({ ...hyperbola, points: hyperbola.points.map((p, i) => (i === 1 ? { ...p, right: undefined } : p)) })).toEqual(["points.1"]);
  });
  it("reads as text with minus signs, bars and arrows", () => {
    expect(variationText(cubic)).toBe("Bảng biến thiên. $x$: $-\\infty$ | $0$ | $2$ | $+\\infty$. $f'(x)$: + 0 - 0 +. $f(x)$: $-\\infty$ ↗ $0$ ↘ $-4$ ↗ $+\\infty$");
    expect(variationText(hyperbola)).toContain("$f'(x)$: - ‖ -. $f(x)$: $1$ ↘ $-\\infty$ ‖ $+\\infty$ ↘ $1$");
  });
  it("is in the public JSON schema", () => {
    expect(JSON.stringify(examBundleJsonSchema())).toContain('"variation"');
  });
});

describe("variationFromTable", () => {
  const c = (...xs: string[]) => xs.map((text) => ({ text }));
  const flat: TableBlock = { type: "table", rows: [
    c("$x$", "$-\\infty$", "", "$0$", "", "$2$", "", "$+\\infty$"),
    c("$y'$", "", "$+$", "$0$", "$-$", "$0$", "+", ""),
    c("$y$", "$-\\infty$", "$\\nearrow$", "$0$", "$\\searrow$", "$-4$", "$\\nearrow$", "$+\\infty$")] };
  it("rebuilds high/low positions from the arrows, even when the grid put all values on one row", () => {
    expect(variationFromTable(flat)).toEqual({ ...cubic, labels: { x: "$x$", d: "$y'$", f: "$y$" } });
  });
  it("same result when values sit on three rows", () => {
    const rows = [...flat.rows.slice(0, 2),
      c("", "", "", "$0$", "", "", "", "$+\\infty$"),
      c("$y$", "", "$\\nearrow$", "", "$\\searrow$", "", "$\\nearrow$", ""),
      c("", "$-\\infty$", "", "", "", "$-4$", "", "")];
    expect(variationFromTable({ type: "table", rows })).toEqual({ ...cubic, labels: { x: "$x$", d: "$y'$", f: "$y$" } });
  });
  it("leaves statistics tables alone and gives up instead of guessing", () => {
    const stats: TableBlock = { type: "table", headerRows: 1, rows: [c("Nhóm", "[0;5)", "[5;10)"), c("Tần số", "3", "7")] };
    expect(hasVariationArrows(stats)).toBe(false);
    expect(variationFromTable(stats)).toBeNull();
    const broken = { ...flat, rows: [flat.rows[0]!, c("$y'$", "", "$-$", "$0$", "$-$", "$0$", "+", ""), flat.rows[2]!] }; // dấu trái mũi tên
    expect(hasVariationArrows(broken)).toBe(true);
    expect(variationFromTable(broken)).toBeNull();
  });
  it("handles rowSpan, variable t, unicode minus, double-bar, blank signs, and custom labels", () => {
    expect(variationLabels(cubic)).toEqual({ x: "$x$", d: "$f'(x)$", f: "$f(x)$" });
    expect(variationLabels({ ...cubic, labels: { x: "$t$", d: "$g'(t)$" } })).toEqual({ x: "$t$", d: "$g'(t)$", f: "$f(x)$" });
    const blankSign: VariationBlock = {
      type: "variation",
      points: [
        { x: "$0$", d: "||", right: { text: "$-\\infty$", at: "low" } },
        { x: "$1$", f: { text: "$0$", at: "high" } },
        { x: "$2$", f: { text: "$0$", at: "high" } },
      ],
      signs: ["+", ""],
    };
    expect(BlockSchema.safeParse(blankSign).success).toBe(true);
    expect(variationArrows(blankSign)).toEqual([{ from: 0, to: 1, dir: "up" }, { from: 1, to: 2, dir: "flat" }]);
    const spanned: TableBlock = {
      type: "table",
      rows: [
        c("$t$", "$-\\infty$", "", "$0$", "", "$+\\infty$"),
        c("$y'$", "", "−", "\\|", "+", ""),
        [{ text: "$y$", rowSpan: 2 }, { text: "$+\\infty$" }, { text: "↘" }, { text: "" }, { text: "↗" }, { text: "$+\\infty$" }],
        [{ text: "" }, { text: "" }, { text: "$0$" }, { text: "" }, { text: "" }],
      ],
    };
    expect(variationFromTable(spanned)).toEqual({
      type: "variation",
      labels: { x: "$t$", d: "$y'$", f: "$y$" },
      points: [
        { x: "$-\\infty$", f: { text: "$+\\infty$", at: "high" } },
        { x: "$0$", d: "||", f: { text: "$0$", at: "low" } },
        { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } },
      ],
      signs: ["-", "+"],
    });
  });
});
