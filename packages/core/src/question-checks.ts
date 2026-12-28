import type { Block } from "./content";
import type { Issue, QuestionInput } from "./format";
import { hasVariationArrows } from "./variation";

function checkBlocks(blocks: readonly Block[] | undefined, base: string, out: Issue[]) {
  if (!blocks) return;
  blocks.forEach((b, j) => {
    if (b.type === "table" && hasVariationArrows(b)) {
      out.push({
        path: `${base}[${j}]`,
        message: "Bảng có mũi tên nhưng là bảng lưới: nên đổi sang bảng biến thiên hoặc ảnh.",
      });
    } else if (b.type === "image" && !b.alt?.trim()) {
      out.push({
        path: `${base}[${j}]`,
        message: "Hình chưa có mô tả.",
      });
    }
  });
}

export function contentWarnings(q: QuestionInput): Issue[] {
  const out: Issue[] = [];
  checkBlocks(q.content, "content", out);
  if (q.type === "mcq") q.choices.forEach((c, i) => checkBlocks(c, `choices[${i}]`, out));
  if (q.type === "true_false") q.statements.forEach((s, i) => checkBlocks(s, `statements[${i}]`, out));
  checkBlocks(q.solution, "solution", out);
  return out;
}
