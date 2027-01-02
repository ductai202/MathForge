import { useRef } from "react";
import { ESSAY_TEXT_MAX, type AnswerResponse, type EssayImage, type StudentItem } from "@ttc/core";
import { RichContent } from "../RichContent";
import { EssayAnswer } from "./EssayAnswer";

const LETTERS = ["A", "B", "C", "D"] as const;
const STATEMENT = ["a", "b", "c", "d"] as const;
const MAX_TEXT = 200;

type Props = {
  item: StudentItem;
  value: AnswerResponse | null;
  onChange: (r: AnswerResponse | null) => void;
  disabled?: boolean;
  /** Multiple choice in two columns (wide test screen, design HsLamBaiMayTinh). */
  twoColumns?: boolean;
  /** Câu tự luận: bài làm, ảnh đã tải và các hàm cập nhật ảnh. Thiếu thì không hiện ô tự luận. */
  essay?: { attemptId: string; images: EssayImage[]; onImagesChange(next: EssayImage[]): void; onClosed?(): void };
};

const KEY_BTN =
  "flex-1 min-h-11 rounded-lg border border-border bg-bg text-lg text-navy disabled:opacity-50";

/**
 * Ô trả lời theo loại câu.
 * - mcq: 4 nút, chữ A–D theo vị trí hiển thị; giá trị gửi đi là chữ cái gốc (`choice.key`).
 * - true_false: 4 hàng, mỗi hàng nút Đ / S; bấm lại để bỏ chọn.
 * - short_answer: ô nhập kèm phím − / , như design HsOnTap.
 */
export function AnswerInput({ item, value, onChange, disabled = false, twoColumns = false, essay }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  if (item.type === "essay") {
    if (!essay) return null;
    return (
      <EssayAnswer
        attemptId={essay.attemptId}
        number={item.number}
        images={essay.images}
        text={value && "essay" in value ? value.essay : ""}
        disabled={disabled}
        onText={(t) => onChange(t.trim() === "" ? null : { essay: t.slice(0, ESSAY_TEXT_MAX) })}
        onImagesChange={essay.onImagesChange}
        onClosed={essay.onClosed}
      />
    );
  }

  if (item.type === "mcq") {
    const picked = value && "choice" in value ? value.choice : null;
    const hasLongChoice = (item.choices ?? []).some((c) =>
      c.content.some((b) =>
        b.type === "text" && (b.text.length > 35 || /\\(?:d?frac|int|sum|lim|begin|sqrt\{[^}]{6,})/.test(b.text)),
      ),
    );
    const useTwoCols = twoColumns && !hasLongChoice;
    return (
      <div role="group" aria-label="Phương án" className={useTwoCols ? "grid grid-cols-1 md:grid-cols-2 gap-2.5" : "flex flex-col gap-2"}>
        {(item.choices ?? []).map((c, i) => {
          const on = picked === c.key;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onChange(on ? null : { choice: c.key })}
              className={`flex items-center gap-3 text-left w-full min-h-13 px-3 py-2.5 rounded-[10px] border-2 text-[15px] text-ink box-border disabled:opacity-70 ${
                on ? "border-blue bg-info-bg" : "border-line bg-white"
              }`}
            >
              <span
                className={`flex-none w-[30px] h-[30px] rounded-full flex items-center justify-center font-bold text-sm ${
                  on ? "bg-blue text-white" : "bg-chip text-navy"
                }`}
              >
                {LETTERS[i]}
              </span>
              {/* overflow-x-auto kéo theo overflow-y auto: chặn trục dọc để \dfrac không hiện thanh cuộn dọc; py/-my chừa chỗ cho phân số */}
              <span className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden py-1 -my-1">
                <RichContent blocks={c.content} />
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (item.type === "true_false") {
    const tf: (boolean | null)[] = value && "tf" in value ? value.tf : [null, null, null, null];
    const setAt = (i: number, v: boolean) => {
      const next = [0, 1, 2, 3].map((k) => (tf[k] ?? null) as boolean | null);
      next[i] = next[i] === v ? null : v;
      onChange(next.every((x) => x === null) ? null : { tf: next });
    };
    return (
      <div className="flex flex-col">
        {(item.statements ?? []).map((s, i) => (
          <div
            key={i}
            role="group"
            aria-label={`Ý ${STATEMENT[i]}`}
            className={`flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 py-2.5 ${i < 3 ? "border-b border-line-soft" : ""}`}
          >
            <span className="flex gap-1.5 items-baseline min-w-0 flex-1 text-[15px]">
              <b className="text-navy">{STATEMENT[i]})</b>
              <span className="min-w-0 overflow-x-auto overflow-y-hidden py-0.5 -my-0.5">
                <RichContent blocks={s} />
              </span>
            </span>
            <div className="flex gap-2 shrink-0 justify-end">
              {([true, false] as const).map((v) => {
                const on = tf[i] === v;
                return (
                  <button
                    key={String(v)}
                    type="button"
                    aria-label={v ? "Đúng" : "Sai"}
                    aria-pressed={on}
                    disabled={disabled}
                    onClick={() => setAt(i, v)}
                    className={`flex-none min-w-14 sm:min-w-11 w-auto sm:w-11 h-11 px-3 sm:px-0 rounded-[10px] border-2 font-bold text-[15px] box-border disabled:opacity-70 ${
                      on ? "border-blue bg-blue text-white" : "border-line bg-white text-navy"
                    }`}
                  >
                    {v ? "Đ" : "S"}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const text = value && "text" in value ? value.text : "";
  const emit = (t: string) => onChange(t.trim() === "" ? null : { text: t.slice(0, MAX_TEXT) });
  const insert = (ch: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + ch + text.slice(end);
    emit(next);
    requestAnimationFrame(() => {
      const e = inputRef.current;
      if (!e) return;
      e.focus();
      e.setSelectionRange(start + ch.length, start + ch.length);
    });
  };
  const id = `ans-${item.number}`;
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={id} className="text-[13px] font-semibold">
        Đáp án của bạn
      </label>
      <input
        ref={inputRef}
        id={id}
        value={text}
        disabled={disabled}
        maxLength={MAX_TEXT}
        inputMode="decimal"
        autoComplete="off"
        onChange={(e) => emit(e.target.value)}
        className="h-13 rounded-[10px] border-2 border-blue px-3.5 text-xl font-bold text-ink bg-white box-border disabled:opacity-70"
      />
      <div className="flex gap-2">
        <button type="button" aria-label="Dấu trừ" disabled={disabled} onClick={() => insert("−")} className={KEY_BTN}>−</button>
        <button type="button" aria-label="Dấu phân số" disabled={disabled} onClick={() => insert("/")} className={KEY_BTN}>/</button>
        <button type="button" aria-label="Dấu thập phân" disabled={disabled} onClick={() => insert(",")} className={KEY_BTN}>,</button>
        <button type="button" aria-label="Dấu chấm thập phân" disabled={disabled} onClick={() => insert(".")} className={KEY_BTN}>.</button>
      </div>
    </div>
  );
}
