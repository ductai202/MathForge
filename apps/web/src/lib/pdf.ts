import { MAX_DOC_BYTES } from "@ttc/core";

const MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/** 5 byte đầu là `%PDF-`. */
export function isPdfHeader(b: Uint8Array): boolean {
  return b.length >= MAGIC.length && MAGIC.every((x, i) => b[i] === x);
}

/** Đếm `/Type /Page` (không tính `/Pages`) trên bản giải mã latin1; không thấy thì null. */
export function countPdfPages(b: Uint8Array): number | null {
  const text = new TextDecoder("latin1").decode(b);
  const n = text.match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
  return n > 0 ? n : null;
}

/** Đọc Blob thành byte (FileReader, chạy được cả trong jsdom). */
export function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

export type PdfCheck = { ok: true; pageCount: number | null } | { ok: false; error: string };

/** Kiểm file ở máy người dùng (cùng luật với máy chủ): đuôi .pdf, ≤ 50 MB, 5 byte đầu `%PDF-`. */
export async function checkPdfFile(file: File): Promise<PdfCheck> {
  if (!/\.pdf$/i.test(file.name)) return { ok: false, error: "Chỉ nhận file PDF" };
  if (file.size > MAX_DOC_BYTES) return { ok: false, error: "File lớn hơn 50 MB" };
  try {
    if (!isPdfHeader(await readBytes(file.slice(0, MAGIC.length)))) return { ok: false, error: "Chỉ nhận file PDF" };
    return { ok: true, pageCount: countPdfPages(await readBytes(file)) };
  } catch {
    return { ok: false, error: "Không đọc được file. Thử chọn lại." };
  }
}
