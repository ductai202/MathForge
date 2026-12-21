import { ApiError } from "./api";
import { teacherError } from "./teacher-errors";

const LETTERS = ["A", "B", "C", "D"];
const STATEMENTS = ["a", "b", "c", "d"];
const NAMES: Record<string, string> = {
  content: "đề bài",
  choices: "phương án",
  statements: "các ý",
  solution: "lời giải",
  answer: "đáp án",
  rubric: "thang chấm",
  accept: "đáp án chấp nhận thêm",
  tags: "nhãn",
  level: "mức độ",
  videoUrl: "link video",
};

/** `choices[1][0].src` -> "phương án B". */
function fieldName(path: string): string | null {
  const m = /^(\w+)(?:\[(\d+)\])?/.exec(path);
  if (!m) return null;
  const [, field, i] = m;
  if (i !== undefined && field === "choices") return `phương án ${LETTERS[Number(i)] ?? ""}`;
  if (i !== undefined && field === "statements") return `ý ${STATEMENTS[Number(i)] ?? ""}`;
  return NAMES[field!] ?? null;
}

/** Thông báo tiếng Việt khi lưu một câu hỏi thất bại. */
export function questionSaveError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 413) return "Nội dung câu quá dài. Hãy rút gọn rồi lưu lại.";
    const issues = (e.body as { issues?: { path?: unknown }[] } | null)?.issues ?? [];
    const names = [...new Set(issues.map((i) => fieldName(String(i.path ?? ""))).filter(Boolean))];
    if (names.length) return `Kiểm tra lại: ${names.join(", ")}.`;
  }
  return teacherError(e);
}
