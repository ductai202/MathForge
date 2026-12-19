import { toCsv, toXlsx, type Sheet } from "@ttc/core";

export type SheetFormat = "csv" | "xlsx";

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** `?format=` của route xuất: mặc định xlsx; giá trị khác csv/xlsx trả null (route trả 400 `invalid_query`). */
export function parseSheetFormat(v: string | undefined): SheetFormat | null {
  if (v === undefined || v === "" || v === "xlsx") return "xlsx";
  return v === "csv" ? "csv" : null;
}

/** Tên file chỉ ASCII: chữ, số, `.`, `_`, `-`; ký tự khác thành `-`. */
export function asciiFileName(s: string): string {
  const out = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, (c) => (c === "đ" ? "d" : "D"))
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|-+$/g, "");
  return out || "export";
}

/** File bảng tính để tải về. CSV chỉ lấy `sheets[0]`. */
export function sheetResponse(format: SheetFormat, baseName: string, sheets: Sheet[]): Response {
  const file = `${asciiFileName(baseName)}.${format}`;
  const headers = {
    "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : XLSX_TYPE,
    "Content-Disposition": `attachment; filename="${file}"; filename*=UTF-8''${encodeURIComponent(file)}`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  // toXlsx trả Uint8Array trên ArrayBuffer riêng, vừa khít nội dung: dùng thẳng buffer làm body.
  const body = format === "csv" ? toCsv(sheets[0]?.rows ?? []) : (toXlsx(sheets).buffer as ArrayBuffer);
  return new Response(body, { status: 200, headers });
}
