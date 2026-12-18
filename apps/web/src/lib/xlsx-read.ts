import { unzipSync, type UnzipFileInfo } from "fflate";

/** Mỗi phần trong zip giải nén tối đa 16 MB; cả file tối đa 32 MB và 2000 mục (chống zip bomb). */
const MAX_PART_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_ENTRIES = 2000;
/** Bỏ các ô ngoài cột thứ 64 (danh sách học sinh chỉ cần vài cột). */
const MAX_COLS = 64;

const BAD_FILE = "Không đọc được file Excel. Hãy mở file và lưu lại dưới dạng .xlsx.";

/** Giải nén đúng các phần cần (`want`), kiểm tra kích thước khai báo trước khi giải nén. */
function extract(b: Uint8Array, want: (name: string) => boolean): Record<string, Uint8Array> {
  let entries = 0;
  let total = 0;
  const filter = (f: UnzipFileInfo) => {
    if (++entries > MAX_ENTRIES) throw new Error(BAD_FILE);
    if (!want(f.name)) return false;
    if (f.originalSize > MAX_PART_BYTES) throw new Error(BAD_FILE);
    total += f.originalSize;
    if (total > MAX_TOTAL_BYTES) throw new Error(BAD_FILE);
    return true;
  };
  try {
    return unzipSync(b, { filter });
  } catch {
    throw new Error(BAD_FILE);
  }
}

function parseXml(bytes: Uint8Array | undefined): Document | null {
  if (!bytes) return null;
  const doc = new DOMParser().parseFromString(new TextDecoder("utf-8").decode(bytes), "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}

/** Phần tử theo tên cục bộ, bỏ qua namespace/tiền tố (`x:c`, Strict OOXML…). */
const byName = (root: Document | Element, name: string): Element[] => [...root.getElementsByTagNameNS("*", name)];
const childrenNamed = (el: Element, name: string): Element[] => [...el.children].filter((c) => c.localName === name);

/** Chữ của một `<si>` hoặc `<is>`: nối mọi `<t>` (kể cả rich text `<r><t>`), bỏ phiên âm `<rPh>`. */
function richText(el: Element): string {
  return byName(el, "t")
    .filter((t) => t.parentElement?.localName !== "rPh")
    .map((t) => t.textContent ?? "")
    .join("");
}

/** "B12" → 1 (chỉ số cột từ 0); không hợp lệ thì -1. */
function colIndex(ref: string | null): number {
  const m = ref ? /^([A-Z]{1,3})\d*$/i.exec(ref) : null;
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]!.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Ô số Excel lưu dạng "9.12345678E8" hoặc "912345678"; trả về chữ số thường. */
function numberText(v: string): string {
  if (!/e/i.test(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : v;
}

/** Đường dẫn trong zip của sheet đầu tiên, theo `xl/workbook.xml` và `xl/_rels/workbook.xml.rels`. */
function firstSheetPath(workbook: Document | null, rels: Document | null): string {
  const fallback = "xl/worksheets/sheet1.xml";
  const sheet = workbook ? byName(workbook, "sheet")[0] : undefined;
  if (!sheet || !rels) return fallback;
  const rid = [...sheet.attributes].find((a) => a.localName === "id" && a.name !== "sheetId")?.value;
  const rel = byName(rels, "Relationship").find((r) => r.getAttribute("Id") === rid);
  const target = rel?.getAttribute("Target");
  if (!target) return fallback;
  const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  // Chuẩn hoá "xl/./worksheets/../worksheets/sheet1.xml".
  const parts: string[] = [];
  for (const p of path.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

/**
 * Đọc sheet đầu tiên của file `.xlsx` thành mảng dòng, mỗi dòng là mảng chuỗi.
 * Đọc ô shared string (`s`), `inlineStr`, `str`, ô số và ô logic. Ô đặt theo tham chiếu `r`
 * nên cột trống giữa chừng vẫn giữ đúng vị trí. Không chạy công thức (đọc giá trị đã lưu).
 */
export function readXlsxRows(b: Uint8Array): string[][] {
  const meta = extract(b, (n) => n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels" || n === "xl/sharedStrings.xml");
  const sheetPath = firstSheetPath(parseXml(meta["xl/workbook.xml"]), parseXml(meta["xl/_rels/workbook.xml.rels"]));
  const sheetBytes = extract(b, (n) => n === sheetPath)[sheetPath];
  const sheet = parseXml(sheetBytes);
  if (!sheet) throw new Error(BAD_FILE);

  const ssDoc = parseXml(meta["xl/sharedStrings.xml"]);
  const shared = ssDoc ? byName(ssDoc, "si").map(richText) : [];

  const out: string[][] = [];
  for (const row of byName(sheet, "row")) {
    const cells: string[] = [];
    let next = 0;
    for (const c of childrenNamed(row, "c")) {
      const ref = colIndex(c.getAttribute("r"));
      const col = ref >= 0 ? ref : next;
      next = col + 1;
      if (col >= MAX_COLS) continue;
      const t = c.getAttribute("t") ?? "n";
      const v = childrenNamed(c, "v")[0]?.textContent ?? "";
      let text: string;
      if (t === "s") text = v.trim() === "" ? "" : (shared[Number(v)] ?? "");
      else if (t === "inlineStr") text = childrenNamed(c, "is")[0] ? richText(childrenNamed(c, "is")[0]!) : "";
      else if (t === "n") text = numberText(v);
      else if (t === "b") text = v === "1" ? "TRUE" : v === "0" ? "FALSE" : v;
      else text = v; // str, e
      while (cells.length < col) cells.push("");
      cells[col] = text;
    }
    out.push(cells);
  }
  return out;
}
