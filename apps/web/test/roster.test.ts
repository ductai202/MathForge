import { describe, expect, it } from "vitest";
import { toXlsx } from "@ttc/core";
import { mapRosterRows, readRosterFile } from "../src/lib/roster";

describe("mapRosterRows", () => {
  it("finds a header with Vietnamese variants and maps columns", () => {
    const out = mapRosterRows([
      ["DANH SÁCH LỚP 12A1"],
      [],
      ["STT", "HỌ VÀ TÊN", "Số điện thoại", "Trường", "Lớp"],
      ["1", "  Nguyễn   Văn A ", "912345678", "THPT X", "12A1"],
      ["", "", "", "", ""],
      ["3", "Trần B", "", "", ""],
      ["4", "Lê C", "0987 654 321", "", "12"],
    ]);
    expect(out).toEqual({
      rows: [
        { name: "Nguyễn Văn A", phone: "0912345678", school: "THPT X", grade: "12A1" },
        { name: "Trần B" },
        { name: "Lê C", phone: "0987 654 321", grade: "12" },
      ],
    });
  });

  it("accepts SĐT / Họ tên headers and keeps nameless rows for the server check", () => {
    const out = mapRosterRows([["Họ tên", "SĐT"], ["", "0912000001"]]);
    expect(out).toEqual({ rows: [{ name: "", phone: "0912000001" }] });
  });

  it("restores the leading 0 after stripping spaces, dots and dashes", () => {
    const out = mapRosterRows([["Họ tên", "SĐT"], ["A", "912 345 678"], ["B", "912.345.679"], ["C", "912-345-670"], ["D", "0912 345 671"]]);
    expect(out).toEqual({
      rows: [
        { name: "A", phone: "0912345678" },
        { name: "B", phone: "0912345679" },
        { name: "C", phone: "0912345670" },
        { name: "D", phone: "0912 345 671" },
      ],
    });
  });

  it("normalizes NFD names, schools and classes to NFC (and still finds NFD headers)", () => {
    const nfd = (s: string) => s.normalize("NFD");
    const out = mapRosterRows([[nfd("Họ tên"), nfd("Trường"), nfd("Lớp")], [nfd("Nguyễn Thị Hồng"), nfd("THPT Việt Đức"), nfd("12 Toán")]]);
    expect(out).toEqual({ rows: [{ name: "Nguyễn Thị Hồng", school: "THPT Việt Đức", grade: "12 Toán" }] });
    if ("rows" in out) expect(out.rows[0]!.name).toBe("Nguyễn Thị Hồng".normalize("NFC"));
  });

  it("cuts school and class to the server limits and reports which cells were cut", () => {
    const out = mapRosterRows([["Họ tên", "Trường", "Lớp"], ["A", "T".repeat(120), "12"], ["B", "THPT", "L".repeat(25)]]);
    expect(out).toEqual({
      rows: [
        { name: "A", school: "T".repeat(100), grade: "12" },
        { name: "B", school: "THPT", grade: "L".repeat(20) },
      ],
      cut: { 0: { school: true }, 1: { grade: true } },
    });
  });

  it("errors without a name column", () => {
    expect(mapRosterRows([["Tên trường", "SĐT"], ["A", "0912345678"]])).toEqual({ error: "Không thấy cột Họ tên" });
  });

  it("errors above 300 students", () => {
    const rows = [["Họ tên"], ...Array.from({ length: 301 }, (_, i) => [`HS ${i}`])];
    expect(mapRosterRows(rows)).toEqual({ error: "Tối đa 300 học sinh mỗi lần" });
    expect("rows" in mapRosterRows(rows.slice(0, 301))).toBe(true);
  });

  it("errors when no student is under the header", () => {
    expect(mapRosterRows([["Họ tên"], [""]])).toEqual({ error: "File chưa có học sinh nào dưới dòng tiêu đề" });
  });
});

describe("readRosterFile", () => {
  it("reads a ;-separated CSV with BOM and blank lines", async () => {
    const f = new File(["﻿Họ tên;SĐT;Trường;Lớp\r\nNguyễn Văn A;0912345678;\"THPT A; B\";12\r\n\r\n"], "ds.csv", { type: "text/csv" });
    const rows = await readRosterFile(f);
    expect(mapRosterRows(rows)).toEqual({ rows: [{ name: "Nguyễn Văn A", phone: "0912345678", school: "THPT A; B", grade: "12" }] });
  });

  it("reads an xlsx file", async () => {
    const bytes = toXlsx([{ name: "DS", rows: [["Họ tên", "SĐT"], ["A", 912345678]] }]);
    const rows = await readRosterFile(new File([bytes as BlobPart], "ds.xlsx"));
    expect(mapRosterRows(rows)).toEqual({ rows: [{ name: "A", phone: "0912345678" }] });
  });

  it("rejects .xls and other formats, and files over 2 MB", async () => {
    await expect(readRosterFile(new File(["x"], "ds.xls"))).rejects.toThrow("Hãy lưu file dưới dạng .xlsx hoặc .csv");
    await expect(readRosterFile(new File(["x"], "ds"))).rejects.toThrow("Hãy lưu file dưới dạng .xlsx hoặc .csv");
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "ds.csv");
    await expect(readRosterFile(big)).rejects.toThrow("File quá lớn (tối đa 2 MB)");
  });
});
