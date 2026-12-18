/**
 * Bộ ghi bảng tính không dependency: CSV (RFC 4180, BOM, CRLF, chống chèn công thức),
 * đọc CSV, và XLSX tối giản (zip STORE tự viết, chuỗi `inlineStr`, không bao giờ có `<f>`).
 * Dùng chung cho Worker (xuất file) và trình duyệt (file mẫu, file tài khoản).
 */

export type SheetCell = string | number | null;
export type Sheet = { name: string; rows: SheetCell[][]; widths?: number[] };

const BOM = "﻿";

/** Thêm `'` khi chuỗi bắt đầu bằng `= + - @ TAB CR` để bảng tính không hiểu là công thức. */
export function csvSafe(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

const numText = (n: number) => (Number.isFinite(n) ? String(n) : "");

function csvCell(c: SheetCell): string {
  if (c === null || c === undefined) return "";
  if (typeof c === "number") return numText(c);
  const s = csvSafe(c);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV UTF-8 có BOM, dấu phân cách `,`, mỗi dòng kết thúc bằng CRLF. Không có dòng `sep=`. */
export function toCsv(rows: SheetCell[][]): string {
  let out = BOM;
  for (const r of rows) out += r.map(csvCell).join(",") + "\r\n";
  return out;
}

/**
 * Đọc CSV: bỏ BOM; dấu phân cách là `;` nếu dòng đầu có nhiều `;` hơn `,` (Excel locale Việt Nam),
 * ngược lại `,`. Ô bọc `"` có thể chứa dấu phân cách, `""` và xuống dòng. Chấp nhận CRLF, LF, CR.
 * Dòng hoàn toàn trống (dòng trắng, hoặc chỉ toàn dấu phân cách như `,,`) bị bỏ qua, không trả về `[""]`.
 */
export function parseCsv(text: string): string[][] {
  const src = text.startsWith(BOM) ? text.slice(1) : text;
  const first = src.split(/\r\n|\n|\r/, 1)[0] ?? "";
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = count(";") > count(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(cell);
    if (row.some((v) => v !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  while (i < src.length) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        cell += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      endRow();
      if (ch === "\r" && src[i + 1] === "\n") i++;
    } else {
      cell += ch;
    }
    i++;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

// ---------------------------------------------------------------------------
// Zip STORE

let CRC_TABLE: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (CRC_TABLE) return CRC_TABLE;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return (CRC_TABLE = t);
}

/** CRC-32 (IEEE 802.3), như zip dùng. */
export function crc32(b: Uint8Array): number {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const DOS_TIME = 0; // 00:00:00
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01, cố định để kết quả ổn định

/** Zip không nén (method 0). Tên file phải là ASCII. Kết quả xác định theo đầu vào. */
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const entries = files.map((f) => ({ name: enc.encode(f.name), data: f.data, crc: crc32(f.data) }));
  const localSize = entries.reduce((s, e) => s + 30 + e.name.length + e.data.length, 0);
  const centralSize = entries.reduce((s, e) => s + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const v = new DataView(out.buffer);
  let p = 0;
  const offsets: number[] = [];
  for (const e of entries) {
    offsets.push(p);
    v.setUint32(p, 0x04034b50, true);
    v.setUint16(p + 4, 20, true); // version needed
    v.setUint16(p + 6, 0, true); // flags
    v.setUint16(p + 8, 0, true); // method STORE
    v.setUint16(p + 10, DOS_TIME, true);
    v.setUint16(p + 12, DOS_DATE, true);
    v.setUint32(p + 14, e.crc, true);
    v.setUint32(p + 18, e.data.length, true);
    v.setUint32(p + 22, e.data.length, true);
    v.setUint16(p + 26, e.name.length, true);
    v.setUint16(p + 28, 0, true);
    out.set(e.name, p + 30);
    out.set(e.data, p + 30 + e.name.length);
    p += 30 + e.name.length + e.data.length;
  }
  const cdStart = p;
  entries.forEach((e, i) => {
    v.setUint32(p, 0x02014b50, true);
    v.setUint16(p + 4, 20, true); // version made by
    v.setUint16(p + 6, 20, true); // version needed
    v.setUint16(p + 8, 0, true);
    v.setUint16(p + 10, 0, true);
    v.setUint16(p + 12, DOS_TIME, true);
    v.setUint16(p + 14, DOS_DATE, true);
    v.setUint32(p + 16, e.crc, true);
    v.setUint32(p + 20, e.data.length, true);
    v.setUint32(p + 24, e.data.length, true);
    v.setUint16(p + 28, e.name.length, true);
    v.setUint16(p + 30, 0, true); // extra
    v.setUint16(p + 32, 0, true); // comment
    v.setUint16(p + 34, 0, true); // disk
    v.setUint16(p + 36, 0, true); // internal attrs
    v.setUint32(p + 38, 0, true); // external attrs
    v.setUint32(p + 42, offsets[i]!, true);
    out.set(e.name, p + 46);
    p += 46 + e.name.length;
  });
  v.setUint32(p, 0x06054b50, true);
  v.setUint16(p + 4, 0, true);
  v.setUint16(p + 6, 0, true);
  v.setUint16(p + 8, entries.length, true);
  v.setUint16(p + 10, entries.length, true);
  v.setUint32(p + 12, p - cdStart, true);
  v.setUint32(p + 16, cdStart, true);
  v.setUint16(p + 20, 0, true);
  return out;
}

// ---------------------------------------------------------------------------
// XLSX

const MAX_CELL_CHARS = 32767;
// Ký tự không hợp lệ trong XML 1.0 (điều khiển C0 trừ TAB/LF/CR, U+FFFE/U+FFFF, surrogate lẻ).
const XML_INVALID = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;

function xmlText(s: string): string {
  let t = s.replace(XML_INVALID, "");
  if (t.length > MAX_CELL_CHARS) t = t.slice(0, MAX_CELL_CHARS);
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function colName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Tên sheet hợp lệ: bỏ `[]:*?/\` và ký tự điều khiển, không bắt đầu/kết thúc bằng `'`, ≤ 31 ký tự, không trùng. */
function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = raw
      .replace(XML_INVALID, "")
      .replace(/[[\]:*?/\\]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^'+|'+$/g, "")
      .trim();
    if (!base) base = `Sheet${i + 1}`;
    const cut = (s: string, max: number) => {
      const cps = [...s];
      return cps.length > max ? cps.slice(0, max).join("").trimEnd() : s;
    };
    let name = cut(base, 31);
    for (let k = 2; used.has(name.toLowerCase()); k++) {
      const suffix = ` (${k})`;
      name = cut(base, 31 - suffix.length) + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";

function sheetXml(s: Sheet): string {
  let cols = "";
  if (s.widths?.length) {
    cols =
      "<cols>" +
      s.widths
        .map((w, i) =>
          Number.isFinite(w) && w > 0 ? `<col min="${i + 1}" max="${i + 1}" width="${Math.min(w, 255)}" customWidth="1"/>` : "",
        )
        .join("") +
      "</cols>";
    if (cols === "<cols></cols>") cols = "";
  }
  const rows: string[] = [];
  s.rows.forEach((r, ri) => {
    const style = ri === 0 ? ' s="1"' : "";
    let cells = "";
    r.forEach((c, ci) => {
      const ref = `${colName(ci)}${ri + 1}`;
      if (typeof c === "number") {
        if (Number.isFinite(c)) cells += `<c r="${ref}"${style}><v>${String(c)}</v></c>`;
      } else if (typeof c === "string" && c !== "") {
        // Chuỗi rỗng coi như ô trống (không ghi ô), giống null.
        const t = xmlText(c);
        const sp = /^\s|\s$|\n/.test(t) ? ' xml:space="preserve"' : "";
        cells += `<c r="${ref}"${style} t="inlineStr"><is><t${sp}>${t}</t></is></c>`;
      }
    });
    rows.push(`<row r="${ri + 1}">${cells}</row>`);
  });
  const data = rows.length ? `<sheetData>${rows.join("")}</sheetData>` : "<sheetData/>";
  return `${XML_HEAD}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">${cols}${data}</worksheet>`;
}

const STYLES =
  `${XML_HEAD}<styleSheet xmlns="${NS_MAIN}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

/** Workbook XLSX: mỗi `Sheet` một worksheet, dòng 1 in đậm (`s="1"`). Chuỗi luôn `inlineStr`, không có công thức. */
export function toXlsx(sheets: Sheet[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: "Sheet1", rows: [] }];
  const names = sheetNames(list.map((s) => s.name));
  const enc = new TextEncoder();
  const contentTypes =
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    list
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join("") +
    "</Types>";
  const rootRels =
    `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">` +
    `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbook =
    `${XML_HEAD}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>` +
    names.map((n, i) => `<sheet name="${xmlText(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
    "</sheets></workbook>";
  const wbRels =
    `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">` +
    list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
    `<Relationship Id="rId${list.length + 1}" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`;
  return zipStore([
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rootRels) },
    { name: "xl/workbook.xml", data: enc.encode(workbook) },
    { name: "xl/_rels/workbook.xml.rels", data: enc.encode(wbRels) },
    { name: "xl/styles.xml", data: enc.encode(STYLES) },
    ...list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s)) })),
  ]);
}
