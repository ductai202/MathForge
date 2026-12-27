import { shortAnswerMatches } from "./answer";
import { DEFAULT_TF_SCALE, type QuestionInput } from "./format";

export type Response =
  | { choice: "A" | "B" | "C" | "D" }
  | { tf: (boolean | null)[] }
  | { text: string }
  | { essay: string };
/** Alias để tránh đụng kiểu `Response` của DOM. */
export type AnswerResponse = Response;

export type GradeResult = { correct: boolean; points: number };

const WRONG: GradeResult = { correct: false, points: 0 };

/** Câu máy chấm được: mọi loại trừ tự luận. */
export function isAutoGraded(type: string): boolean {
  return type !== "essay";
}

/** Số ý (0..4) trả lời đúng của một cụm đúng/sai; sai dạng hoặc bỏ trống là 0. */
export function tfCorrectCount(answer: unknown, r: Response | null): number {
  const tf = r != null && typeof r === "object" ? (r as { tf?: unknown }).tf : undefined;
  if (!Array.isArray(tf) || tf.length !== 4 || !Array.isArray(answer)) return 0;
  return answer.filter((a, i) => tf[i] === a).length;
}

export function gradeQuestion(
  q: QuestionInput,
  r: Response | null,
  tfScale: [number, number, number, number] = DEFAULT_TF_SCALE,
): GradeResult {
  if (r == null || typeof r !== "object") return WRONG;
  const pts = q.points ?? 1;
  switch (q.type) {
    case "mcq": {
      const choice = (r as { choice?: unknown }).choice;
      return choice === q.answer ? { correct: true, points: pts } : WRONG;
    }
    case "true_false": {
      const k = tfCorrectCount(q.answer, r);
      if (k === 0) return WRONG;
      return { correct: k === 4, points: tfScale[k - 1]! * pts };
    }
    case "short_answer": {
      const text = (r as { text?: unknown }).text;
      if (typeof text !== "string") return WRONG;
      return shortAnswerMatches(text, q.answer, q.accept) ? { correct: true, points: pts } : WRONG;
    }
    case "essay":
      return WRONG;
  }
}

/** Câu chưa trả lời: null, mọi ý đúng/sai đều null, hoặc chuỗi rỗng sau trim. */
export function isBlank(r: Response | null): boolean {
  if (r == null || typeof r !== "object") return true;
  if ("choice" in r) return !r.choice;
  if ("tf" in r) return !Array.isArray(r.tf) || r.tf.every((v) => v == null);
  if ("text" in r) return typeof r.text !== "string" || r.text.trim() === "";
  if ("essay" in r) return typeof r.essay !== "string" || r.essay.trim() === "";
  return true;
}
