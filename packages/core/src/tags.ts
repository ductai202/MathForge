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
    else if (b.type === "variation") {
      for (const p of b.points) {
        out.push(p.x);
        if (p.f) out.push(p.f.text);
        if (p.left) out.push(p.left.text);
        if (p.right) out.push(p.right.text);
      }
    }
  }
  return out;
}

/** Lệnh LaTeX chỉ định dạng/cấu trúc: bỏ hẳn tên lệnh khỏi chữ tìm kiếm (tên hàm như ln, sin, log... được giữ). */
const LATEX_STOPLIST = new Set([
  "frac", "dfrac", "tfrac", "left", "right", "cdot", "text", "mathrm", "mathbf", "sqrt",
  "begin", "end", "quad", "qquad", "displaystyle",
]);

/**
 * Chữ tìm kiếm của một câu: nội dung, phương án, ý; bỏ dấu `\` của lệnh LaTeX (tên lệnh cấu trúc như frac, left, text
 * bị bỏ hẳn, tên hàm như ln, sin được giữ) và các ký tự `$ { }`.
 */
export function questionSearchText(q: QuestionInput): string {
  const parts = blocksText(q.content);
  if (q.type === "mcq") for (const c of q.choices) parts.push(...blocksText(c));
  if (q.type === "true_false") for (const s of q.statements) parts.push(...blocksText(s));
  return foldVi(parts.join(" ").replace(/\\([a-zA-Z]+)/g, (_m, name: string) => (LATEX_STOPLIST.has(name) ? " " : name)).replace(/[${}]/g, " "));
}
