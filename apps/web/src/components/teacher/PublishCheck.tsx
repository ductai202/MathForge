import { useEffect, useRef, useState, type JSX } from "react";
import type { Block, QuestionEditResult, QuestionInput } from "@ttc/core";
import { QuestionView } from "../QuestionView";

/** Đếm công thức lỗi trong bản xem trước KaTeX (cả lỗi cú pháp `.katex-error` lẫn lệnh không tồn tại màu `#cc0000`). */
export function countKatexErrors(root: HTMLElement | null): number {
  return root ? root.querySelectorAll('.katex-error, mstyle[mathcolor="#cc0000"]').length : 0;
}

/** Câu tóm tắt kết quả chấm lại sau khi xuất bản bản sửa có đổi đáp án. */
export function formatRegradeSummary(regraded: number, skipped: number): string | null {
  if (regraded > 0 && skipped > 0) {
    return `Đã chấm lại ${regraded} bài. ${skipped} bài thuộc phiên bản có phương án khác nên giữ nguyên.`;
  }
  if (regraded > 0) return `Đã chấm lại ${regraded} bài.`;
  if (skipped > 0) return `Không có bài nào được chấm lại. ${skipped} bài thuộc phiên bản có phương án khác nên giữ nguyên.`;
  return null;
}

/** Chọn cách áp dụng khi đổi đáp án trên đề đã có bài làm. */
export function RegradeChoice({
  attempts,
  value,
  onChange,
  disabled,
  name,
}: {
  attempts: number;
  value: boolean | null;
  onChange: (regrade: boolean) => void;
  disabled?: boolean;
  name: string;
}): JSX.Element {
  return (
    <fieldset className="m-0 border border-warn-line bg-warn-bg rounded-[10px] p-3 flex flex-col gap-1.5 text-sm text-warn-text">
      <legend className="px-1 text-[13px] font-semibold text-warn-ink">
        {`Đề đã có ${attempts} bài làm. Chọn cách áp dụng đáp án mới:`}
      </legend>
      <label className="min-h-11 flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name={name}
          checked={value === false}
          disabled={disabled}
          onChange={() => onChange(false)}
          className="w-[18px] h-[18px]"
        />
        <span>Chỉ áp dụng cho bài làm mới</span>
      </label>
      <label className="min-h-11 flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name={name}
          checked={value === true}
          disabled={disabled}
          onChange={() => onChange(true)}
          className="w-[18px] h-[18px]"
        />
        <span>Chấm lại bài cũ</span>
      </label>
    </fieldset>
  );
}

export function PublishCheck({
  before,
  group,
  result,
  keyChanged,
  pending,
  error,
  onBack,
  onPublish,
}: {
  before: QuestionInput;
  group?: Block[];
  result: QuestionEditResult;
  keyChanged: boolean;
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onPublish: (regrade?: boolean) => void;
}): JSX.Element {
  const [regrade, setRegrade] = useState<boolean | null>(null);
  const [katexErrors, setKatexErrors] = useState(0);
  const afterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setKatexErrors(countKatexErrors(afterRef.current));
  }, [result.question]);

  const attempts = result.impact.attempts;
  const needsRegradeChoice = keyChanged && attempts > 0;
  const hasWarnings = katexErrors > 0 || result.warnings.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section aria-label="Đang dùng" className="bg-bg rounded-xl p-3 flex flex-col gap-2 min-w-0">
          <h3 className="m-0 text-sm text-navy">Đang dùng</h3>
          <QuestionView q={before} group={group} showAnswer preview />
        </section>
        <section aria-label="Bản sửa" className="bg-bg rounded-xl p-3 flex flex-col gap-2 min-w-0">
          <h3 className="m-0 text-sm text-navy">Bản sửa</h3>
          <div ref={afterRef}>
            <QuestionView q={result.question} group={group} showAnswer preview />
          </div>
        </section>
      </div>

      {hasWarnings && (
        <div role="status" className="bg-warn-bg border border-warn-line text-warn-text rounded-[10px] px-3.5 py-2.5 text-[13px] flex flex-col gap-1">
          <b className="text-warn-ink">Cảnh báo nội dung</b>
          <ul className="m-0 pl-5 flex flex-col gap-0.5">
            {katexErrors > 0 && <li>{`Có công thức không hiển thị được (${katexErrors} chỗ).`}</li>}
            {result.warnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}

      {attempts > 0 && !needsRegradeChoice && (
        <div className="bg-bg rounded-[10px] px-3.5 py-2.5 text-[13px] text-navy">
          {`${attempts} bài đã làm hoặc đang làm giữ nguyên câu và đáp án cũ.`}
        </div>
      )}

      {needsRegradeChoice && (
        <RegradeChoice
          attempts={attempts}
          value={regrade}
          onChange={setRegrade}
          disabled={pending}
          name={`publish-regrade-${before.number}`}
        />
      )}

      {error && (
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onBack}
          disabled={pending}
          className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-sm font-semibold text-navy disabled:opacity-45"
        >
          Quay lại sửa
        </button>
        <button
          type="button"
          disabled={pending || (needsRegradeChoice && regrade === null)}
          onClick={() => onPublish(needsRegradeChoice ? regrade! : undefined)}
          className="min-h-11 px-4 rounded-[10px] border-none bg-blue text-white text-sm font-semibold disabled:opacity-45"
        >
          {pending ? "Đang xuất bản…" : "Xuất bản bản sửa"}
        </button>
      </div>
    </div>
  );
}
