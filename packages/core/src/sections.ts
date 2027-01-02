import type { QuestionType } from "./api-types";
import type { Block } from "./content";

export type SectionQuestion = { number: number; type: string; groupKey: string | null };

/**
 * Phần (I, II, III...) của đề, suy từ loại câu: đề có từ hai loại trở lên và mỗi loại nằm trong đúng một khối
 * liên tiếp theo `number` (THPTQG: 12 trắc nghiệm, 4 đúng/sai, 6 trả lời ngắn). Trả số câu -> phần (từ 1).
 * `null` khi đề không chia phần: chỉ một loại câu, các loại xen kẽ nhau, hoặc một nhóm chứa nhiều loại câu
 * (không được tách nhóm để chia phần).
 */
export function examSections(qs: readonly SectionQuestion[]): Map<number, number> | null {
  const sorted = [...qs].sort((a, b) => a.number - b.number);
  const groupType = new Map<string, string>();
  for (const q of sorted) {
    if (q.groupKey == null) continue;
    if ((groupType.get(q.groupKey) ?? q.type) !== q.type) return null;
    groupType.set(q.groupKey, q.type);
  }
  const sectionOf = new Map<string, number>();
  const out = new Map<number, number>();
  let last: string | null = null;
  for (const q of sorted) {
    if (q.type !== last) {
      if (sectionOf.has(q.type)) return null;
      sectionOf.set(q.type, sectionOf.size + 1);
      last = q.type;
    }
    out.set(q.number, sectionOf.get(q.type)!);
  }
  return sectionOf.size > 1 ? out : null;
}

const ROMAN = ["I", "II", "III", "IV"];
const SECTION_TYPE: Record<QuestionType, string> = {
  mcq: "Trắc nghiệm",
  true_false: "Đúng / Sai",
  short_answer: "Trả lời ngắn",
  essay: "Tự luận",
};

/** "Phần II · Đúng / Sai". */
export function sectionLabel(section: number, type: QuestionType): string {
  return `Phần ${ROMAN[section - 1] ?? section} · ${SECTION_TYPE[type]}`;
}

/**
 * Số câu hiển thị cho học sinh: nếu đề có chia phần (`section`) thì đánh lại 1..n trong từng phần
 * (THPTQG: Phần I 1–12, Phần II 1–4, Phần III 1–6); ngược lại giữ nguyên `position`.
 */
export function sectionDisplayNumbers(items: readonly { position: number; section?: number }[]): number[] {
  const counts = new Map<number, number>();
  return items.map((it) => {
    if (it.section == null) return it.position;
    const n = (counts.get(it.section) ?? 0) + 1;
    counts.set(it.section, n);
    return n;
  });
}

const LEADING_QUESTION_PREFIX =
  /^\s*(?:Phần\s+[IVX]+\s*[·•–—:-]\s*)?Câu\s+\d+\s*[.:–—-]?\s*/i;

/**
 * Ẩn tiền tố số câu cũ bị ghi sẵn trong nội dung (vd: "Phần I · Câu 10. ...") khi hiển thị cho học sinh,
 * để tránh mâu thuẫn sau khi xáo câu trong phần. Không sửa dữ liệu gốc.
 */
export function stripLeadingQuestionLabel(blocks: Block[]): Block[] {
  const first = blocks[0];
  if (!first || first.type !== "text") return blocks;
  const cleaned = first.text.replace(LEADING_QUESTION_PREFIX, "");
  if (cleaned === first.text || cleaned.trim().length === 0) return blocks;
  return [{ ...first, text: cleaned }, ...blocks.slice(1)];
}
