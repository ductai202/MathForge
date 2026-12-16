import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Block } from "@ttc/core";
import { RichContent } from "../src/components/RichContent";

const base = "/api/v1/assets/";

describe("RichContent", () => {
  it("renders text blocks with KaTeX", () => {
    const blocks: Block[] = [{ type: "text", text: "Tính $\\dfrac{1}{2}$" }];
    const { container } = render(<RichContent blocks={blocks} assetBase={base} />);
    expect(container.querySelector(".katex")).not.toBeNull();
  });

  it("renders $30\\degree$ without katex-error", () => {
    const { container } = render(<RichContent blocks={[{ type: "text", text: "$30\\degree$" }]} assetBase={base} />);
    expect(container.querySelector(".katex-error")).toBeNull();
  });

  it("maps asset:<id> to the asset URL and lazy-loads it", () => {
    const { container } = render(
      <RichContent blocks={[{ type: "image", src: "asset:abc", alt: "Hình 1" }]} assetBase={base} />,
    );
    const img = container.querySelector("img");
    expect(img).toHaveAttribute("src", "/api/v1/assets/abc");
    expect(img).toHaveAttribute("loading", "lazy");
    expect(screen.getByAltText("Hình 1")).toBe(img);
  });

  it("applies widthPct to images", () => {
    const { container } = render(
      <RichContent blocks={[{ type: "image", src: "asset:a", widthPct: 40 }]} assetBase={base} />,
    );
    expect(container.querySelector("img")).toHaveStyle({ width: "40%" });
  });

  it("keeps non-asset image src as is", () => {
    const { container } = render(<RichContent blocks={[{ type: "image", src: "images/a.webp" }]} assetBase={base} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "images/a.webp");
  });

  it("renders tables with colSpan and rowSpan", () => {
    const blocks: Block[] = [
      {
        type: "table",
        headerRows: 1,
        rows: [
          [{ text: "Nhóm", colSpan: 2 }, { text: "Tần số", rowSpan: 2 }],
          [{ text: "a" }, { text: "$x$" }],
        ],
      },
    ];
    const { container } = render(<RichContent blocks={blocks} assetBase={base} />);
    expect(container.querySelector("th[colspan='2']")).not.toBeNull();
    expect(container.querySelector("th[rowspan='2']")).not.toBeNull();
    expect(container.querySelectorAll("tbody td")).toHaveLength(2);
    expect(container.querySelector("th")).toHaveAttribute("scope", "col");
    expect(container.querySelector("td .katex")).not.toBeNull();
  });

  it("renders td colspan when no header", () => {
    const blocks: Block[] = [{ type: "table", rows: [[{ text: "x", colSpan: 2 }]] }];
    const { container } = render(<RichContent blocks={blocks} assetBase={base} />);
    expect(container.querySelector("td[colspan='2']")).not.toBeNull();
    expect(container.querySelector("th")).toBeNull();
  });

  it("renders blocks in order", () => {
    const blocks: Block[] = [
      { type: "text", text: "Trước" },
      { type: "image", src: "asset:z" },
      { type: "text", text: "Sau" },
    ];
    const { container } = render(<RichContent blocks={blocks} assetBase={base} />);
    expect(container.textContent).toBe("TrướcSau");
    const kids = Array.from(container.firstElementChild!.children);
    expect(kids.map((k) => k.tagName)).toEqual(["DIV", "FIGURE", "DIV"]);
  });

  it("renders nothing for empty blocks", () => {
    const { container } = render(<RichContent blocks={[]} assetBase={base} />);
    expect(container.textContent).toBe("");
  });
});
