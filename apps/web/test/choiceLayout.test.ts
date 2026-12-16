import { describe, expect, it } from "vitest";
import { choiceLayout } from "../src/components/QuestionView";

const t = (s: string) => [{ type: "text" as const, text: s }];

describe("choiceLayout", () => {
  it("uses four columns for short numeric choices", () => {
    expect(choiceLayout([t("14."), t("15."), t("16."), t("17.")])).toBe("four");
  });
  it("uses two columns for medium choices", () => {
    expect(choiceLayout([t("$(-4;-2)$ và $(1;3)$"), t("a"), t("b"), t("c")])).toBe("two");
  });
  it("uses one column for long formulas (regression: overlapping choices)", () => {
    const long = "$\\dfrac{(3x^2+2^x\\ln 2+6x)}{|x^3+2^x+3x^2|}$";
    expect(choiceLayout([t(long), t(long), t(long), t(long)])).toBe("one");
  });
  it("uses one column when any choice has an image or table", () => {
    expect(choiceLayout([t("a"), [{ type: "image", src: "asset:1" }], t("c"), t("d")])).toBe("one");
  });
});
