import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TableScroll } from "../src/components/TableScroll";

const sources = import.meta.glob("../src/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("tables", () => {
  it("every <table> sits directly inside <TableScroll>", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const offenders: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      if (file.endsWith("/TableScroll.tsx")) continue;
      const lines = src.split("\n");
      lines.forEach((line, i) => {
        if (!/<table(?=[\s>]|$)/.test(line.trimEnd())) return;
        let j = i - 1;
        while (j >= 0 && lines[j]!.trim() === "") j--;
        if (!/^\s*<TableScroll[\s>]/.test(lines[j] ?? "")) offenders.push(`${file}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("scrolls horizontally inside its own box and can be a labelled region", () => {
    render(
      <TableScroll label="Bảng điểm" className="bg-white">
        <table><tbody><tr><td>x</td></tr></tbody></table>
      </TableScroll>,
    );
    const box = screen.getByRole("region", { name: "Bảng điểm" });
    expect(box).toHaveClass("overflow-x-auto", "max-w-full", "bg-white");
    expect(box).toHaveAttribute("tabindex", "0");
  });
});
