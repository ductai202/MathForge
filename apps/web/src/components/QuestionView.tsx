import type { ReactNode } from "react";
import type { Block, QuestionInput } from "@ttc/core";
import { FLAG_TAG, formatScore } from "../lib/format";
import { ASSET_BASE, RichContent } from "./RichContent";
import { RichText } from "./RichText";

const TYPE_LABEL: Record<QuestionInput["type"], string> = {
  mcq: "Trắc nghiệm",
  true_false: "Đúng / Sai",
  short_answer: "Trả lời ngắn",
  essay: "Tự luận",
};
const CHOICE = ["A", "B", "C", "D"] as const;
const STATEMENT = ["a", "b", "c", "d"] as const;

export type ChoiceLayout = "four" | "two" | "one";

const CHOICE_GRID: Record<ChoiceLayout, string> = {
  four: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
  two: "grid-cols-1 sm:grid-cols-2",
  one: "grid-cols-1",
};

/** Chọn số cột theo độ dài phương án: ngắn -> 4 cột, vừa -> 2 cột, dài hoặc có ảnh/bảng -> 1 cột. */
export function choiceLayout(choices: Block[][]): ChoiceLayout {
  let longest = 0;
  for (const c of choices) {
    let len = 0;
    for (const b of c) {
      if (b.type !== "text") return "one";
      len += b.text.length;
    }
    longest = Math.max(longest, len);
  }
  if (longest > 40) return "one";
  if (longest > 18) return "two";
  return "four";
}

export function isFlagged(q: Pick<QuestionInput, "tags">): boolean {
  return !!q.tags?.includes(FLAG_TAG);
}

function AnswerText({ value }: { value: string }) {
  return value.includes("\\") ? <RichText inline text={`$${value}$`} /> : <span>{value}</span>;
}

export function QuestionView({
  q,
  group,
  showAnswer,
  footer,
  assetBase = ASSET_BASE,
  preview = false,
}: {
  q: QuestionInput;
  group?: Block[];
  showAnswer: boolean;
  footer?: ReactNode;
  assetBase?: string;
  /** Bản xem trước khi đang sửa: không đặt `id` (tránh trùng) và mở sẵn lời giải. */
  preview?: boolean;
}) {
  const flagged = isFlagged(q);
  const meta = [...(q.tags ?? []).filter((x) => x !== FLAG_TAG), ...(q.level ? [q.level] : [])].join(" · ");

  return (
    <article
      id={preview ? undefined : `q-${q.number}`}
      data-flagged={flagged ? "true" : undefined}
      className={`bg-white rounded-xl px-5 py-[18px] flex flex-col gap-3 scroll-mt-4 ${
        flagged ? "border-2 border-warn-border" : "shadow-[0_1px_2px_rgba(7,59,82,0.08)]"
      }`}
    >
      <div className="flex justify-between items-center gap-2">
        <span className="text-[13px] font-bold text-navy">{`Câu ${q.number} · ${TYPE_LABEL[q.type]}`}</span>
        <span className="flex items-center gap-2">
          {meta && <span className="text-xs text-muted">{meta}</span>}
          {flagged && (
            <span className="bg-warn-bg text-warn-ink rounded-md px-2 py-[3px] text-xs font-semibold">Cần kiểm tra</span>
          )}
        </span>
      </div>

      {group && group.length > 0 && (
        <div className="bg-bg rounded-lg p-3 text-[15px]">
          <RichContent blocks={group} assetBase={assetBase} />
        </div>
      )}

      <div className="text-[15px]">
        <RichContent blocks={q.content} assetBase={assetBase} />
      </div>

      {q.type === "mcq" && (
        <div data-layout={choiceLayout(q.choices)} className={`grid gap-2 text-sm ${CHOICE_GRID[choiceLayout(q.choices)]}`}>
          {q.choices.map((c, i) => {
            const correct = q.answer === CHOICE[i];
            const state = showAnswer ? (correct ? "true" : "false") : undefined;
            return (
              <div
                key={i}
                data-correct={state}
                className={`rounded-lg flex gap-1.5 items-baseline ${
                  showAnswer && correct ? "border-2 border-ok bg-ok-soft px-[9px] py-[7px]" : "border border-line px-2.5 py-2"
                }`}
              >
                <b>{CHOICE[i]}.</b>
                <div className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
                  <RichContent blocks={c} assetBase={assetBase} />
                </div>
                {showAnswer && correct && <span aria-label="đáp án đúng">✓</span>}
              </div>
            );
          })}
        </div>
      )}

      {q.type === "true_false" && (
        <div className="flex flex-col gap-1.5 text-sm">
          {q.statements.map((s, i) => {
            const v = q.answer[i];
            return (
              <div
                key={i}
                data-correct={showAnswer ? String(v) : undefined}
                className={`flex justify-between gap-3 py-1.5 ${i < 3 ? "border-b border-line-soft" : ""}`}
              >
                <span className="flex gap-1.5 items-baseline min-w-0">
                  <span>{STATEMENT[i]})</span>
                  <span className="min-w-0">
                    <RichContent blocks={s} assetBase={assetBase} />
                  </span>
                </span>
                {showAnswer && <b className={v ? "text-ok" : "text-bad"}>{v ? "Đúng" : "Sai"}</b>}
              </div>
            );
          })}
        </div>
      )}

      {q.type === "essay" && showAnswer && (
        <section aria-label="Thang chấm" className="flex flex-col gap-1.5 bg-bg rounded-lg px-3 py-2.5 text-sm">
          <span className="font-semibold text-navy">
            Thang chấm · tối đa {formatScore(q.rubric.reduce((s, x) => s + x.points, 0))} điểm
          </span>
          {q.rubric.map((s, i) => (
            <div key={i} className="flex justify-between gap-3 border-t border-line-soft pt-1.5">
              <span className="min-w-0 break-words">
                Bước {i + 1}. <RichText inline text={s.text} />
              </span>
              <b className="whitespace-nowrap">{formatScore(s.points)}</b>
            </div>
          ))}
        </section>
      )}

      {q.type === "short_answer" && showAnswer && (
        <div className="text-sm flex flex-col gap-1 bg-ok-soft rounded-lg px-3 py-2" data-correct="true">
          <span>
            Đáp án: <b className="text-ok"><AnswerText value={q.answer} /></b>
          </span>
          {q.accept && q.accept.length > 0 && (
            <span className="text-xs text-muted">
              Chấp nhận thêm: {q.accept.map((a, i) => (
                <span key={i}>
                  {i > 0 && "; "}
                  <AnswerText value={a} />
                </span>
              ))}
            </span>
          )}
        </div>
      )}

      {showAnswer && q.solution && q.solution.length > 0 && (
        <details className="text-sm" open={preview || undefined}>
          <summary className="cursor-pointer font-semibold text-blue min-h-8 flex items-center">Lời giải</summary>
          <div className="pt-2">
            <RichContent blocks={q.solution} assetBase={assetBase} />
          </div>
        </details>
      )}
      {showAnswer && q.videoUrl && (
        <a href={q.videoUrl} target="_blank" rel="noreferrer" className="text-[13px] font-semibold">
          Xem video lời giải ›
        </a>
      )}

      {footer}
    </article>
  );
}
