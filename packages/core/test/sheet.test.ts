import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { crc32, csvSafe, parseCsv, toCsv, toXlsx, zipStore, type SheetCell } from "../src/index";

const BOM = "﻿";

describe("csvSafe", () => {
  it("prefixes formula-leading characters only", () => {
    for (const s of ["=1+1", "+1", "-1", "@x", "\tx", "\rx"]) expect(csvSafe(s)).toBe(`'${s}`);
    for (const s of ["An", "", "1=1", " =x"]) expect(csvSafe(s)).toBe(s);
  });
});

describe("toCsv / parseCsv", () => {
  const rows: SheetCell[][] = [["Họ tên", "Điểm"], ['Nguyễn, "Bé"\nAn', 7.5], ["=1+1", -3], ["@x", null]];

  it("BOM, CRLF, RFC 4180 quoting, formula prefix on strings only", () => {
    const csv = toCsv(rows);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv).toBe(`${BOM}Họ tên,Điểm\r\n"Nguyễn, ""Bé""\nAn",7.5\r\n'=1+1,-3\r\n'@x,\r\n`);
    expect(csv).not.toMatch(/sep=/);
  });

  it("round-trips through parseCsv (prefix kept)", () => {
    expect(parseCsv(toCsv(rows))).toEqual([
      ["Họ tên", "Điểm"],
      ['Nguyễn, "Bé"\nAn', "7.5"],
      ["'=1+1", "-3"],
      ["'@x", ""],
    ]);
  });

  it("detects ; delimiter and strips BOM", () => {
    expect(parseCsv(`${BOM}Họ tên;SĐT\r\nAn;0912\r\n`)).toEqual([
      ["Họ tên", "SĐT"],
      ["An", "0912"],
    ]);
  });

  it("handles LF-only files and quoted ; cells", () => {
    expect(parseCsv('a;b\n"x;y";2')).toEqual([
      ["a", "b"],
      ["x;y", "2"],
    ]);
  });

  it("skips rows that are entirely empty (blank lines, ',,' rows) but keeps partly empty rows", () => {
    expect(parseCsv("a,b\r\n\r\n,,\r\n,x\r\n\r\n")).toEqual([
      ["a", "b"],
      ["", "x"],
    ]);
    expect(parseCsv("\n\n")).toEqual([]);
  });

  it("quotes cells with CR, and numbers use a dot", () => {
    expect(toCsv([["a\rb", 1.25]])).toBe(`${BOM}"a\rb",1.25\r\n`);
  });
});

describe("crc32 / zipStore", () => {
  it("standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("produces a zip that fflate can read, byte-stable", () => {
    const files = [
      { name: "a.txt", data: new TextEncoder().encode("xin chào") },
      { name: "dir/b.bin", data: new Uint8Array([0, 1, 2, 255]) },
    ];
    const z = zipStore(files);
    const out = unzipSync(z);
    expect(strFromU8(out["a.txt"]!)).toBe("xin chào");
    expect([...out["dir/b.bin"]!]).toEqual([0, 1, 2, 255]);
    expect([...zipStore(files)]).toEqual([...z]);
  });
});

describe("toXlsx", () => {
  const xlsx = toXlsx([
    {
      name: "Bảng điểm: [K25]",
      widths: [24, 8],
      rows: [
        ["Họ tên", "Điểm"],
        ["Nguyễn Minh Anh", 7.5],
        ["=1+1", -3],
        ["bad\u0001char", null],
        ["a&b<c>", 0],
      ],
    },
    { name: "Thống kê câu", rows: [["Câu"], ["Câu 1"]] },
  ]);
  const files = unzipSync(xlsx);
  const sheet1 = strFromU8(files["xl/worksheets/sheet1.xml"]!);
  const workbook = strFromU8(files["xl/workbook.xml"]!);

  it("has all required entries", () => {
    for (const n of [
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
    ]) {
      expect(files[n], n).toBeDefined();
    }
    expect(strFromU8(files["[Content_Types].xml"]!)).toContain("/xl/worksheets/sheet2.xml");
  });

  it("writes strings as inlineStr and numbers as numbers; header bold", () => {
    expect(sheet1).toContain('<c r="A2" t="inlineStr"><is><t>Nguyễn Minh Anh</t></is></c>');
    expect(sheet1).toContain('<c r="B2"><v>7.5</v></c>');
    expect(sheet1).toMatch(/<c r="A1" s="1" t="inlineStr">/);
    expect(sheet1).toContain('<c r="B3"><v>-3</v></c>');
  });

  it("never writes formulas", () => {
    expect(sheet1).toContain("<t>=1+1</t>");
    for (const f of Object.values(files)) expect(strFromU8(f)).not.toMatch(/<f[\s>]/);
  });

  it("drops XML-invalid control characters and escapes markup", () => {
    expect(sheet1).toContain("<t>badchar</t>");
    expect(sheet1).not.toContain("\u0001");
    expect(sheet1).toContain("<t>a&amp;b&lt;c&gt;</t>");
  });

  it("sanitises the sheet name", () => {
    const m = workbook.match(/<sheet name="([^"]*)"/);
    expect(m).not.toBeNull();
    const name = m![1]!;
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[[\]:*?/\\]/);
    expect(name).toContain("Bảng điểm");
  });

  it("truncates long names and de-duplicates", () => {
    const wb = strFromU8(
      unzipSync(toXlsx([{ name: "x".repeat(40), rows: [] }, { name: "x".repeat(40), rows: [] }, { name: "", rows: [] }]))[
        "xl/workbook.xml"
      ]!,
    );
    const names = [...wb.matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]!);
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
    for (const n of names) {
      expect(n.length).toBeGreaterThan(0);
      expect(n.length).toBeLessThanOrEqual(31);
    }
  });

  it("omits empty-string cells like null cells", () => {
    const s = strFromU8(unzipSync(toXlsx([{ name: "S", rows: [["a", "", null, "b"]] }]))["xl/worksheets/sheet1.xml"]!);
    expect(s).toContain('r="A1"');
    expect(s).toContain('r="D1"');
    expect(s).not.toContain('r="B1"');
    expect(s).not.toContain('r="C1"');
  });

  it("column letters past Z", () => {
    const row: SheetCell[] = Array.from({ length: 28 }, (_, i) => i);
    const s = strFromU8(unzipSync(toXlsx([{ name: "S", rows: [row] }]))["xl/worksheets/sheet1.xml"]!);
    expect(s).toContain('<c r="AB1" s="1"><v>27</v></c>');
  });
});
