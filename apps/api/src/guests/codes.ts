const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const LOWER_ALNUM = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Một byte ngẫu nhiên từ `rand` (lấy 8 bit cao của số trong [0, 1)). */
const byteOf = (rand: () => number): number => Math.min(255, Math.floor(rand() * 256));

/** Chọn n ký tự không lệch (rejection sampling trên byte ngẫu nhiên). */
function pick(alphabet: string, n: number, rand: () => number): string {
  const limit = 256 - (256 % alphabet.length);
  let s = "";
  while (s.length < n) {
    const b = byteOf(rand);
    if (b < limit) s += alphabet[b % alphabet.length];
  }
  return s;
}

/** Bỏ dấu tiếng Việt, chữ thường, ký tự khác [a-z0-9] thành "-", gộp và cắt "-" ở hai đầu. */
export function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Mã link mời: `m-` + 8 ký tự [A-Za-z0-9]. */
export function inviteCode(rand: () => number): string {
  return `m-${pick(ALNUM, 8, rand)}`;
}

/** Mã link công khai: slug (tối đa 24 ký tự, rỗng thì `de`) + `-` + 4 ký tự [a-z0-9]. */
export function publicCode(name: string, rand: () => number): string {
  const slug = slugify(name).slice(0, 24).replace(/-+$/, "") || "de";
  return `${slug}-${pick(LOWER_ALNUM, 4, rand)}`;
}
