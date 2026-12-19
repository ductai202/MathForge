import type { QuestionInput } from "@ttc/core";

export const CHOICES = ["A", "B", "C", "D"] as const;
export const STATEMENTS = ["a", "b", "c", "d"] as const;

export type AnswerDraft = { mcq: (typeof CHOICES)[number]; tf: boolean[]; text: string; accept: string };

export function answerDraft(q: QuestionInput): AnswerDraft {
  return {
    mcq: q.type === "mcq" ? q.answer : "A",
    tf: q.type === "true_false" ? q.answer : [false, false, false, false],
    text: q.type === "short_answer" ? q.answer : "",
    accept: q.type === "short_answer" ? (q.accept ?? []).join("; ") : "",
  };
}

/** Tách ô nhập "a; b; c". */
export const splitList = (s: string) => s.split(";").map((x) => x.trim()).filter(Boolean);

/** Phần `answer`/`accept` của body PATCH theo loại câu. */
export function answerPatch(type: QuestionInput["type"], d: AnswerDraft): { answer: unknown; accept?: string[] } {
  if (type === "mcq") return { answer: d.mcq };
  if (type === "true_false") return { answer: d.tf };
  return { answer: d.text.trim(), accept: splitList(d.accept) };
}

export function AnswerFields({
  id,
  type,
  value,
  onChange,
}: {
  /** Tiền tố id, khác nhau giữa các form cùng hiện trên trang. */
  id: string;
  type: QuestionInput["type"];
  value: AnswerDraft;
  onChange: (v: AnswerDraft) => void;
}) {
  if (type === "mcq") {
    return (
      <fieldset className="border-none p-0 m-0 flex flex-col gap-1">
        <legend className="text-xs font-semibold p-0 mb-1">Đáp án</legend>
        <div className="flex gap-2">
          {CHOICES.map((c) => (
            <label
              key={c}
              className={`min-w-11 min-h-11 flex items-center justify-center rounded-lg border text-sm font-semibold cursor-pointer ${
                value.mcq === c ? "border-2 border-blue bg-white text-navy" : "border-border bg-white"
              }`}
            >
              <input type="radio" name={`${id}-mcq`} value={c} checked={value.mcq === c} onChange={() => onChange({ ...value, mcq: c })} className="sr-only" />
              {c}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (type === "true_false") {
    return (
      <fieldset className="border-none p-0 m-0 flex flex-col gap-1">
        <legend className="text-xs font-semibold p-0 mb-1">Đáp án từng ý (chọn = Đúng)</legend>
        <div className="flex gap-2 flex-wrap">
          {STATEMENTS.map((s, i) => (
            <label
              key={s}
              className={`min-h-11 px-3 flex items-center gap-2 rounded-lg border text-sm cursor-pointer ${
                value.tf[i] ? "border-2 border-ok bg-ok-soft" : "border-border bg-white"
              }`}
            >
              <input
                type="checkbox"
                checked={value.tf[i]}
                onChange={(e) => onChange({ ...value, tf: value.tf.map((v, k) => (k === i ? e.target.checked : v)) })}
                className="w-[18px] h-[18px]"
              />
              {`Ý ${s} đúng`}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-ans`} className="text-xs font-semibold">Đáp án</label>
        <input
          id={`${id}-ans`}
          value={value.text}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
          className="h-11 w-[160px] border-2 border-blue rounded-lg px-2.5 text-sm box-border"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-acc`} className="text-xs font-semibold">Chấp nhận thêm (cách nhau bằng dấu ;)</label>
        <input
          id={`${id}-acc`}
          value={value.accept}
          onChange={(e) => onChange({ ...value, accept: e.target.value })}
          className="h-11 w-[200px] border border-border rounded-lg px-2.5 text-sm box-border"
        />
      </div>
    </>
  );
}
