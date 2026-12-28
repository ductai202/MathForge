import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { variationText, type TableBlock, type VariationBlock } from "@ttc/core";
import { RichContent } from "../src/components/RichContent";
import { layoutVariation } from "../src/lib/variation-layout";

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

describe("layoutVariation", () => {
  it("places values high/low and draws arrows in the right direction", () => {
    const l = layoutVariation(cubic);
    expect(l.values.map((v) => v.y)).toEqual([172, 92, 172, 92]);
    expect(l.arrows).toEqual([
      { x1: 92, y1: 172, x2: 128, y2: 92 },
      { x1: 168, y1: 92, x2: 204, y2: 172 },
      { x1: 244, y1: 172, x2: 280, y2: 92 },
    ]);
  });

  it("a four-point table is 320 px wide, so it fits a 360 px phone without shrinking", () => {
    expect(layoutVariation(cubic)).toMatchObject({ width: 320, height: 192 });
  });

  it("draws double bars and both one-sided limits at a discontinuity", () => {
    const l = layoutVariation(hyperbola);
    expect(l.bars.map((b) => b.row)).toEqual(["d", "f"]);
    expect(l.values).toHaveLength(4);
  });
});

describe("VariationTable in RichContent", () => {
  it("renders math, keeps minus signs and has a text alternative", () => {
    const { container } = render(<RichContent blocks={[cubic]} />);
    expect(screen.getByRole("img", { name: variationText(cubic) })).toBeInTheDocument();
    expect(container.querySelectorAll("line[data-arrow]")).toHaveLength(3);
    expect(container.querySelector(".katex-error")).toBeNull();
    expect(container.querySelector("table")).toBeNull();
    expect(container.textContent).toContain("−4");
  });

  it("ordinary tables render exactly as before", () => {
    const stats: TableBlock = {
      type: "table",
      headerRows: 1,
      rows: [
        [{ text: "Nhóm" }, { text: "$[0;5)$" }, { text: "$[5;10)$" }],
        [{ text: "Tần số" }, { text: "3" }, { text: "7" }],
      ],
    };
    const { container } = render(<RichContent blocks={[stats]} />);
    expect(container.querySelector("table")).not.toBeNull();
    expect(container.querySelectorAll("line[data-arrow]")).toHaveLength(0);
    expect(screen.queryByRole("img")).toBeNull();
  });
});
