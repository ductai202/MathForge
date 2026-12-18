import type { Block } from "./content";
import type { QuestionInput } from "./format";

/** Nhãn đánh dấu "cần kiểm tra"; không bao giờ là chuyên đề. */
export const FLAG_TAG = "can-kiem-tra";

/** Khoá gộp chuyên đề: NFC, bỏ khoảng trắng thừa, chữ thường. */
export function tagKey(t: string): string {
  return t.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function isTopicTag(t: string): boolean {
  const k = tagKey(t);
  return k !== "" && k !== FLAG_TAG;
}

/** Bỏ dấu tiếng Việt, đ → d, chữ thường, gộp khoảng trắng (dùng cho tìm kiếm). */
export function foldVi(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function blocksText(blocks: Block[] | undefined): string[] {
  const out: string[] = [];
  for (const b of blocks ?? []) {
    if (b.type === "text") out.push(b.text);
    else if (b.type === "table") for (const row of b.rows) for (const cell of row) out.push(cell.text);
  }
  return out;
}

/** Chữ tìm kiếm của một câu: nội dung, phương án, ý; bỏ dấu `\` của lệnh LaTeX và các ký tự `$ { }`. */
export function questionSearchText(q: QuestionInput): string {
  const parts = blocksText(q.content);
  if (q.type === "mcq") for (const c of q.choices) parts.push(...blocksText(c));
  if (q.type === "true_false") for (const s of q.statements) parts.push(...blocksText(s));
  return foldVi(parts.join(" ").replace(/\\([a-zA-Z]+)/g, "$1").replace(/[${}]/g, " "));
}
