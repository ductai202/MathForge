import { describe, expect, it } from "vitest";
import { formatBytes } from "../src/lib/format";
import { checkPdfFile, countPdfPages, countPdfPagesInFile, isPdfHeader } from "../src/lib/pdf";

const enc = (s: string) => new TextEncoder().encode(s);

describe("pdf helpers", () => {
  it("isPdfHeader accepts %PDF- and rejects PNG", () => {
    expect(isPdfHeader(enc("%PDF-1.7\n"))).toBe(true);
    expect(isPdfHeader(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(false);
    expect(isPdfHeader(enc("%PDF"))).toBe(false);
  });

  it("countPdfPages counts /Type /Page but not /Pages", () => {
    const body = "%PDF-1.4 /Type /Pages /Count 3 /Type /Page /Type/Page /Type  /Page ";
    expect(countPdfPages(enc(body))).toBe(3);
    expect(countPdfPages(enc("%PDF-1.4 /Type /Pages"))).toBeNull();
  });

  it("formatBytes uses a decimal comma and binary units", () => {
    expect(formatBytes(1_258_291)).toBe("1,2 MB");
    expect(formatBytes(327_155_712)).toBe("312 MB");
    expect(formatBytes(10 * 1024 ** 3)).toBe("10 GB");
    expect(formatBytes(512)).toBe("512 B");
  });

  it("checkPdfFile mirrors the server checks", async () => {
    const pdf = new File(["%PDF-1.4 /Type /Page"], "a.pdf", { type: "application/pdf" });
    expect(await checkPdfFile(pdf)).toEqual({ ok: true, pageCount: 1 });
    expect(await checkPdfFile(new File(["x"], "a.png"))).toEqual({ ok: false, error: "Chỉ nhận file PDF" });
    expect(await checkPdfFile(new File(["PNGDATA"], "a.pdf"))).toEqual({ ok: false, error: "Chỉ nhận file PDF" });
    const big = new File(["%PDF-1"], "big.pdf");
    Object.defineProperty(big, "size", { value: 52_428_801 });
    expect(await checkPdfFile(big)).toEqual({ ok: false, error: "File lớn hơn 50 MB" });
  });

  it("countPdfPagesInFile counts a match straddling a slice boundary once", async () => {
    const body = "%PDF-1.4 " + "x".repeat(20) + "/Type  /Page" + " y".repeat(10) + " /Type /Page /Type /Pages";
    const expected = countPdfPages(enc(body));
    expect(expected).toBe(2);
    const blob = new Blob([body]);
    // quét mọi kích thước mẩu nhỏ: ranh giới rơi vào giữa chuỗi khớp ở ít nhất một giá trị
    for (let slice = 3; slice < 60; slice++) expect(await countPdfPagesInFile(blob, slice, 64)).toBe(2);
    expect(await countPdfPagesInFile(new Blob(["%PDF-1.4 /Type /Pages"]), 5)).toBeNull();
  });

  it("checkPdfFile skips page counting above 30 MB but still validates the header", async () => {
    const f = new File(["%PDF-1.4 /Type /Page"], "big.pdf");
    Object.defineProperty(f, "size", { value: 31 * 1024 * 1024 });
    expect(await checkPdfFile(f)).toEqual({ ok: true, pageCount: null });
  });
});
