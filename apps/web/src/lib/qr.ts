/**
 * Mã QR dạng path SVG. Bộ mã hoá `qrcode-generator` chỉ tải khi gọi hàm này
 * (giáo viên bấm "Mã QR"), nên không nằm trong chunk chính.
 * Mức sửa lỗi M, typeNumber 0 = tự chọn cỡ nhỏ nhất đủ chứa.
 */
export async function qrSvg(text: string): Promise<{ size: number; path: string }> {
  const mod = await import("qrcode-generator");
  const qr = mod.default(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
    }
  }
  return { size, path };
}
