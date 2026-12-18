/** Chuẩn hoá SĐT Việt Nam về `0` + 9 chữ số; trả null nếu không hợp lệ. */
export function normalizePhone(s: string): string | null {
  let d = s.replace(/[\s.\-()]/g, "");
  if (d.startsWith("+84")) d = "0" + d.slice(3);
  else if (d.startsWith("84") && d.length === 11) d = "0" + d.slice(2);
  return /^0\d{9}$/.test(d) ? d : null;
}

/** "0912345678" -> "0912 345 678". */
export function formatPhone(p: string): string {
  return /^0\d{9}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p;
}

/** 0903123118 -> "0903 xxx 118" (4 số đầu, 3 số cuối); chuỗi lạ giữ nguyên. */
export function maskPhone(p: string): string {
  return /^0\d{9}$/.test(p) ? `${p.slice(0, 4)} xxx ${p.slice(7)}` : p;
}
