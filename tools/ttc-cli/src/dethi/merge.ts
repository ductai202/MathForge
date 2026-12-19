import { FLAG_TAG, shortAnswerMatches, type QuestionInput } from "@ttc/core";
import { answerCellToValue } from "./parse-dapan";
import type { ParsedQuestion } from "./parse-exam";

/** Câu có đáp án lấy tự động nhưng chưa đáng tin, giáo viên lọc theo nhãn này khi xem trước. */
export const REVIEW_TAG = FLAG_TAG;

function withTag(q: ParsedQuestion): string[] {
  return [...new Set([...(q.tags ?? []), REVIEW_TAG])];
}

/**
 * Ghép đáp án vào câu. Mọi chỗ lệch (sai kiểu, thiếu, thừa) đều sinh cảnh báo; câu lệch vẫn được tạo hợp lệ
 * với đáp án giữ chỗ và nhãn `can-kiem-tra`.
 */
export function attachAnswers(
  qs: ParsedQuestion[],
  answers: Map<number, string> | undefined,
  warn: (m: string) => void,
): QuestionInput[] {
  if (!answers && !qs.every((q) => q.dapso !== undefined)) warn("không có bảng đáp án cho đề này: mọi câu dùng đáp án giữ chỗ và được gắn nhãn can-kiem-tra");
  const out = qs.map((q): QuestionInput => {
    const base = {
      number: q.number,
      groupId: q.groupId ?? null,
      content: q.content,
      ...(q.solution ? { solution: q.solution } : {}),
    };
    let ok = answers !== undefined;
    const raw = answers?.get(q.number);
    let cell = raw === undefined ? undefined : answerCellToValue(raw);
    if (answers && raw === undefined && q.dapso === undefined) {
      warn(`thiếu đáp án câu ${q.number}`);
      ok = false;
    } else if (cell && cell.kind === "value" && cell.value === "") {
      if (q.dapso === undefined) warn(`câu ${q.number}: ô đáp án trống`);
      cell = undefined;
      ok = false;
    }
    if (q.dapso !== undefined) {
      if (cell === undefined) {
        // bảng đáp án không có câu này: dùng `\dapso` ghi trong đề
        cell = { kind: "value", value: q.dapso };
        ok = true;
      } else if (cell.kind !== "value" || !shortAnswerMatches(q.dapso, cell.value)) {
        warn(`câu ${q.number}: \\dapso "${q.dapso}" khác bảng đáp án "${(raw ?? "").trim()}", giữ theo bảng`);
        ok = false;
      }
    }
    const shown = (raw ?? "").trim();
    let tags = q.tags;
    const flag = () => {
      tags = withTag(q);
    };
    if (q.type === "mcq") {
      let answer: "A" | "B" | "C" | "D" = "A";
      if (cell?.kind === "letter") answer = cell.letter;
      else if (cell) {
        warn(`câu ${q.number}: đề là mcq (có \\begin{chon}) nhưng đáp án là "${shown}"; đặt tạm A`);
        ok = false;
      }
      if (!ok) flag();
      return { ...base, ...(tags ? { tags } : {}), type: "mcq", choices: q.choices ?? [], answer } as QuestionInput;
    }
    if (q.type === "true_false") {
      let answer = [false, false, false, false];
      if (cell?.kind === "tf") answer = cell.values;
      else if (cell) {
        warn(`câu ${q.number}: đề là true_false (có \\begin{ds}) nhưng đáp án là "${shown}"; đặt tạm S,S,S,S`);
        ok = false;
      }
      if (!ok) flag();
      return { ...base, ...(tags ? { tags } : {}), type: "true_false", statements: q.statements ?? [], answer } as QuestionInput;
    }
    let answer = "?";
    if (cell?.kind === "value") answer = cell.value;
    else if (cell?.kind === "letter") {
      warn(`câu ${q.number}: đề là short_answer (không có \\begin{chon}) nhưng đáp án là chữ cái "${cell.letter}"; kiểm tra xem có thiếu phương án không`);
      answer = cell.letter;
      ok = false;
    } else if (cell?.kind === "tf") {
      warn(`câu ${q.number}: đề là short_answer nhưng đáp án là dạng Đ/S "${shown}"`);
      answer = shown;
      ok = false;
    }
    if (!ok) flag();
    return { ...base, ...(tags ? { tags } : {}), type: "short_answer", answer } as QuestionInput;
  });
  if (answers) {
    const have = new Set(qs.map((q) => q.number));
    for (const n of [...answers.keys()].sort((a, b) => a - b)) {
      if (!have.has(n)) warn(`thừa đáp án câu ${n}: đề không có câu này`);
    }
  }
  return out;
}
