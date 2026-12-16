import { describe, expect, it } from "vitest";
import { KATEX_MACROS, parseInlineMarkup } from "../src/index";

const t = (v: string) => ({ t: "text", v });
const m = (v: string, display = false) => ({ t: "math", v, display });

describe("parseInlineMarkup", () => {
  it("parses bold, math and paragraphs", () => {
    const r = parseInlineMarkup("a **b** $x$\n\nc");
    expect(r).toHaveLength(2);
    expect(r[0]).toEqual([t("a "), { t: "b", children: [t("b")] }, t(" "), m("x")]);
    expect(r[1]).toEqual([t("c")]);
  });
  it("parses italic", () => {
    expect(parseInlineMarkup("*nghiêng* thường")).toEqual([[{ t: "i", children: [t("nghiêng")] }, t(" thường")]]);
  });
  it("parses display math", () => {
    expect(parseInlineMarkup("$$x^2$$")).toEqual([[m("x^2", true)]]);
    expect(parseInlineMarkup("a $$\\frac{1}{2}$$ b")).toEqual([[t("a "), m("\\frac{1}{2}", true), t(" b")]]);
  });
  it("keeps escaped * and $ as literal text", () => {
    expect(parseInlineMarkup("giá \\$5 và 2 \\* 3")).toEqual([[t("giá $5 và 2 * 3")]]);
  });
  it("does not treat escaped $ inside math as a terminator", () => {
    expect(parseInlineMarkup("$a\\$b$")).toEqual([[m("a\\$b")]]);
  });
  it("keeps unclosed delimiters literal and never throws", () => {
    expect(parseInlineMarkup("giá $5 hết")).toEqual([[t("giá $5 hết")]]);
    expect(parseInlineMarkup("a **b c")).toEqual([[t("a **b c")]]);
    expect(parseInlineMarkup("a *b c")).toEqual([[t("a *b c")]]);
    expect(parseInlineMarkup("$$x")).toEqual([[t("$$x")]]);
    expect(() => parseInlineMarkup("**$*\\")).not.toThrow();
  });
  it("nests bold in italic", () => {
    expect(parseInlineMarkup("*a **b** c*")).toEqual([
      [{ t: "i", children: [t("a "), { t: "b", children: [t("b")] }, t(" c")] }],
    ]);
  });
  it("nests italic in bold and math inside bold", () => {
    expect(parseInlineMarkup("**a *b* $x$**")).toEqual([
      [{ t: "b", children: [t("a "), { t: "i", children: [t("b")] }, t(" "), m("x")] }],
    ]);
  });
  it("returns [] for empty input", () => {
    expect(parseInlineMarkup("")).toEqual([]);
    expect(parseInlineMarkup("  \n\n ")).toEqual([]);
  });
  it("handles Vietnamese text", () => {
    expect(parseInlineMarkup("Tính **giá trị** của $x$ khi x = 2.")).toEqual([
      [t("Tính "), { t: "b", children: [t("giá trị")] }, t(" của "), m("x"), t(" khi x = 2.")],
    ]);
  });
  it("splits paragraphs on multiple blank lines and keeps single newlines", () => {
    expect(parseInlineMarkup("a\nb\n\n\n\nc\n \nd")).toEqual([[t("a\nb")], [t("c")], [t("d")]]);
  });
  it("does not treat * inside math as italic", () => {
    expect(parseInlineMarkup("$a*b$ và $c*d$")).toEqual([[m("a*b"), t(" và "), m("c*d")]]);
  });
});

describe("KATEX_MACROS", () => {
  it("defines \\degree", () => {
    expect(KATEX_MACROS["\\degree"]).toBe("^\\circ");
  });
});
