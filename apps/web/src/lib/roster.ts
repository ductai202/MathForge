import { foldVi, parseCsv, ROSTER_MAX_ROWS, type RosterRow } from "@ttc/core";
import { readXlsxRows } from "./xlsx-read";

/** File danh sách tối đa 2 MB. */
export const ROSTER_MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Cùng giới hạn với `POST /classes/:id/students` (trường 100 ký tự, lớp 20 ký tự); dài hơn thì cắt bớt và báo ở bước xem trước. */
const SCHOOL_MAX = 100;
const GRADE_MAX = 20;

const NAME_HEADERS = new Set(["ho ten", "ho va ten", "ten", "hoc sinh"]);
const PHONE_HEADERS = new Set(["sdt", "so dien thoai", "dien thoai"]);

function readBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

/** CSV thường là UTF-8; Excel cũ lưu "CSV" theo bảng mã Windows tiếng Việt thì đọc lại bằng windows-1258. */
function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("windows-1258").decode(bytes);
    } catch {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }
}

/** Đọc file danh sách (.xlsx hoặc .csv) thành các dòng chữ. Đuôi khác hoặc file quá 2 MB thì ném lỗi tiếng Việt. */
export async function readRosterFile(f: File): Promise<string[][]> {
  const ext = /\.([^.]+)$/.exec(f.name)?.[1]?.toLowerCase() ?? "";
  if (ext !== "xlsx" && ext !== "csv") throw new Error("Hãy lưu file dưới dạng .xlsx hoặc .csv");
  if (f.size > ROSTER_MAX_FILE_BYTES) throw new Error("File quá lớn (tối đa 2 MB)");
  const bytes = await readBytes(f);
  return ext === "xlsx" ? readXlsxRows(bytes) : parseCsv(decodeCsv(bytes));
}

const clean = (s: string | undefined) => (s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

/**
 * Tìm dòng tiêu đề (dòng đầu tiên có ô "Họ tên"/"Họ và tên"/"Tên"/"Học sinh", không phân biệt dấu, hoa thường),
 * rồi đọc các dòng sau thành `RosterRow`. Bỏ dòng trống. SĐT 9 chữ số (Excel làm mất số 0 đầu) được thêm "0".
 */
/** Ô bị cắt bớt cho vừa giới hạn của máy chủ (theo chỉ số dòng trong `rows`). */
export type RosterCut = { school?: true; grade?: true };

export function mapRosterRows(rows: string[][]): { rows: RosterRow[]; cut?: Record<number, RosterCut> } | { error: string } {
  const headerAt = rows.findIndex((r) => r.some((c) => NAME_HEADERS.has(foldVi(c ?? ""))));
  if (headerAt < 0) return { error: "Không thấy cột Họ tên" };
  const header = rows[headerAt]!.map((c) => foldVi(c ?? ""));
  const nameCol = header.findIndex((h) => NAME_HEADERS.has(h));
  const phoneCol = header.findIndex((h) => PHONE_HEADERS.has(h));
  const schoolCol = header.indexOf("truong");
  const gradeCol = header.indexOf("lop");
  const at = (r: string[], i: number) => (i >= 0 ? clean(r[i]) : "");

  const out: RosterRow[] = [];
  const cut: Record<number, RosterCut> = {};
  for (const r of rows.slice(headerAt + 1)) {
    const name = at(r, nameCol);
    let phone = at(r, phoneCol);
    const rawSchool = at(r, schoolCol);
    const rawGrade = at(r, gradeCol);
    if (!name && !phone && !rawSchool && !rawGrade) continue;
    const school = rawSchool.slice(0, SCHOOL_MAX).trim();
    const grade = rawGrade.slice(0, GRADE_MAX).trim();
    const digits = phone.replace(/[\s.\-()]/g, "");
    if (/^\d{9}$/.test(digits)) phone = `0${digits}`;
    const row: RosterRow = { name };
    if (phone) row.phone = phone;
    if (school) row.school = school;
    if (grade) row.grade = grade;
    if (school !== rawSchool || grade !== rawGrade) {
      cut[out.length] = { ...(school !== rawSchool ? { school: true } : {}), ...(grade !== rawGrade ? { grade: true } : {}) };
    }
    out.push(row);
    if (out.length > ROSTER_MAX_ROWS) return { error: `Tối đa ${ROSTER_MAX_ROWS} học sinh mỗi lần` };
  }
  if (out.length === 0) return { error: "File chưa có học sinh nào dưới dòng tiêu đề" };
  return Object.keys(cut).length ? { rows: out, cut } : { rows: out };
}
