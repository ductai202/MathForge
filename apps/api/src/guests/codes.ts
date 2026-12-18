const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const LOWER_ALNUM = "abcdefghijklmnopqrstuvwxyz0123456789";

function pick(alphabet: string, n: number, rand: () => number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += alphabet[Math.min(alphabet.length - 1, Math.floor(rand() * alphabet.length))];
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
