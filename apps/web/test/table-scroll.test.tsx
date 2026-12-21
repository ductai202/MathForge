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

describe("selects", () => {
  it("every <select> is capped to its container so a long option cannot widen the page", () => {
    const offenders: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      for (const m of src.matchAll(/<select\b[\s\S]*?<\/select>/g)) {
        const tag = m[0].split("<option")[0]!;
        if (!/className=[^\n]*max-w-full/.test(tag)) offenders.push(`${file}:${src.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
