/** Đọc TeX mức thấp: bỏ chú thích, đọc nhóm `{...}` và `[...]` cân bằng ngoặc. */

export class TexError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TexError";
  }
}

/** Xoá từ `%` chưa escape đến hết dòng (giữ ký tự xuống dòng). `\%` được giữ nguyên. */
export function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") {
      // `\\` hoặc `\%` ... : giữ cả cặp để `\\%` vẫn tính % là chú thích
      out += c + (src[i + 1] ?? "");
      i += 2;
      continue;
    }
    if (c === "%") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** `src[pos]` phải là `{`. Trả về nội dung bên trong và vị trí ngay sau `}` tương ứng. */
export function readGroup(src: string, pos: number): { content: string; end: number } {
  if (src[pos] !== "{") throw new TexError(`mong đợi "{" tại vị trí ${pos}`);
  let depth = 0;
  for (let i = pos; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      i++; // bỏ qua ký tự bị escape: \{ \} \\ \%
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return { content: src.slice(pos + 1, i), end: i + 1 };
    }
  }
  throw new TexError(`ngoặc "{" tại vị trí ${pos} không có "}" tương ứng`);
}

/** Đọc `[...]` tại `pos` (bỏ qua khoảng trắng đứng trước). Không có thì trả về null. */
export function readOptional(src: string, pos: number): { content: string; end: number } | null {
  let i = pos;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== "[") return null;
  let depth = 0;
  let braces = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === "\\") {
      j++;
      continue;
    }
    if (c === "{") braces++;
    else if (c === "}") braces--;
    else if (braces === 0 && c === "[") depth++;
    else if (braces === 0 && c === "]") {
      depth--;
      if (depth === 0) return { content: src.slice(i + 1, j), end: j + 1 };
    }
  }
  throw new TexError(`ngoặc "[" tại vị trí ${i} không có "]" tương ứng`);
}

/** Bỏ qua khoảng trắng từ `pos`, trả về vị trí ký tự khác khoảng trắng đầu tiên. */
export function skipSpaces(src: string, pos: number): number {
  let i = pos;
  while (i < src.length && /\s/.test(src[i])) i++;
  return i;
}

/**
 * Trả về bản sao `src` cùng độ dài, trong đó mọi ký tự nằm trong công thức ($..$, $$..$$, \(..\), \[..\])
 * (kể cả dấu phân cách) bị thay bằng `\u0001`. Dùng để tìm lệnh ngoài công thức mà vẫn giữ nguyên chỉ số.
 */
export function maskMath(src: string): string {
  const out = src.split("");
  let i = 0;
  const fill = (a: number, b: number) => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = "\u0001";
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") {
      const n = src[i + 1];
      if (n === "(" || n === "[") {
        const close = n === "(" ? "\\)" : "\\]";
        const j = src.indexOf(close, i + 2);
        const end = j < 0 ? src.length : j + 2;
        fill(i, end);
        i = end;
        continue;
      }
      i += 2;
      continue;
    }
    if (c === "$") {
      const dbl = src[i + 1] === "$";
      const open = dbl ? 2 : 1;
      let j = i + open;
      let end = src.length;
      while (j < src.length) {
        if (src[j] === "\\") {
          j += 2;
          continue;
        }
        if (src[j] === "$" && (!dbl || src[j + 1] === "$")) {
          end = j + open;
          break;
        }
        j++;
      }
      fill(i, end);
      i = end;
      continue;
    }
    i++;
  }
  return out.join("");
}
