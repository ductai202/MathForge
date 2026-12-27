import type { QuestionType } from "./api-types";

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
