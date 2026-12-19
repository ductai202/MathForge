import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { toXlsx } from "@ttc/core";
import { readXlsxRows } from "../src/lib/xlsx-read";

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const RNS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const PKG = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';

/** Giống file Excel thật: deflate, sharedStrings, sheet đầu tên "Danh sach" nằm ở sheet2.xml. */
function excelLike(sheetXml: string, shared: string[], extra: Record<string, Uint8Array> = {}) {
  const sst = `<?xml version="1.0"?><sst ${NS} count="${shared.length}" uniqueCount="${shared.length}">${shared
    .map((s) => `<si><t>${s}</t></si>`)
    .join("")}</sst>`;
  return zipSync(
    {
      "[Content_Types].xml": strToU8("<Types/>"),
      "xl/workbook.xml": strToU8(
        `<?xml version="1.0"?><workbook ${NS} ${RNS}><sheets><sheet name="Danh sach" sheetId="1" r:id="rId7"/><sheet name="Khac" sheetId="2" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<?xml version="1.0"?><Relationships ${PKG}><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Type="x/worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
      ),
      "xl/sharedStrings.xml": strToU8(sst),
      "xl/worksheets/sheet1.xml": strToU8(`<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>SAI SHEET</t></is></c></row></sheetData></worksheet>`),
      "xl/worksheets/sheet2.xml": strToU8(sheetXml),
      ...extra,
    },
    { level: 6 },
  );
}

describe("readXlsxRows", () => {
  it("round-trips a workbook written by core toXlsx", () => {
    const rows = [
      ["Họ tên", "SĐT", "Trường", "Lớp"],
      ["Nguyễn Văn A", "0912345678", "THPT <Chu> & \"An\"", "12A1"],
      ["=HYPERLINK(\"x\")", "", "  có khoảng trắng ", "12"],
    ];
    const back = readXlsxRows(toXlsx([{ name: "DS", rows }]));
    expect(back[0]).toEqual(rows[0]);
    expect(back[1]).toEqual(rows[1]);
    // Ô rỗng ("") vẫn được ghi; nội dung công thức chỉ là chữ.
    expect(back[2]).toEqual(rows[2]);
  });

  it("reads numbers from a core workbook as text", () => {
    expect(readXlsxRows(toXlsx([{ name: "S", rows: [["a", 7.5, 912345678]] }]))).toEqual([["a", "7.5", "912345678"]]);
  });

  it("reads an Excel-like deflated file with shared strings, an empty B2 and a numeric phone", () => {
    const sheet = `<?xml version="1.0"?><worksheet ${NS}><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
      <row r="2"><c r="A2" t="s"><v>3</v></c><c r="C2"><v>912345678</v></c></row>
      <row r="3"><c r="A3" t="str"><v>Trần B</v></c><c r="B3" t="inlineStr"><is><r><t>Ghi</t></r><r><t xml:space="preserve"> chú</t></r></is></c><c r="C3"><v>9.12345679E8</v></c></row>
    </sheetData></worksheet>`;
    const rows = readXlsxRows(excelLike(sheet, ["Họ và tên", "Ghi chú", "Số điện thoại", "Nguyễn Văn A"]));
    expect(rows).toEqual([
      ["Họ và tên", "Ghi chú", "Số điện thoại"],
      ["Nguyễn Văn A", "", "912345678"],
      ["Trần B", "Ghi chú", "912345679"],
    ]);
  });

  it("reads an empty shared-string <v> as an empty cell, not the first string", () => {
    const sheet = `<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="s"><v></v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"/></row></sheetData></worksheet>`;
    expect(readXlsxRows(excelLike(sheet, ["Đầu tiên", "Hai"]))).toEqual([["", "Hai", ""]]);
  });

  it("handles prefixed namespaces and cells without r", () => {
    const sheet = `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>A</x:t></x:is></x:c><x:c><x:v>1</x:v></x:c></x:row></x:sheetData></x:worksheet>`;
    expect(readXlsxRows(excelLike(sheet, []))).toEqual([["A", "1"]]);
  });

  it("rejects non-zip input and oversized parts", () => {
    expect(() => readXlsxRows(new Uint8Array([1, 2, 3, 4]))).toThrow("Không đọc được file Excel");
    const bomb = excelLike(`<worksheet ${NS}><sheetData/></worksheet>`, [], {});
    // Một sheet khai báo 17 MB sau giải nén (nén deflate rất nhỏ) bị từ chối trước khi giải nén.
    const big = zipSync(
      {
        "xl/workbook.xml": strToU8(`<workbook ${NS} ${RNS}><sheets><sheet name="a" sheetId="1" r:id="rId1"/></sheets></workbook>`),
        "xl/_rels/workbook.xml.rels": strToU8(`<Relationships ${PKG}><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`),
        "xl/worksheets/sheet1.xml": new Uint8Array(17 * 1024 * 1024),
      },
      { level: 9 },
    );
    expect(big.length).toBeLessThan(200_000);
    expect(() => readXlsxRows(big)).toThrow("Không đọc được file Excel");
    expect(readXlsxRows(bomb)).toEqual([]);
  });
});
