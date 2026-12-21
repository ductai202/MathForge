import { useRef } from "react";
import { formatRemainingLong } from "../../lib/clock";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { EssaySubmitNote, SubmitWarning } from "./QuestionNavSheet";

/** Submit confirmation used where the question grid is always visible (no bottom sheet). */
export function SubmitConfirm({
  blank,
  remainingMs,
  essay = false,
  submitting,
  error,
  onClose,
  onSubmit,
}: {
  blank: number[];
  /** The dialog covers the timer; null when there is no time limit. */
  remainingMs: number | null;
  /** Đề có câu tự luận: nộp xong ở trạng thái chờ thầy chấm. */
  essay?: boolean;
  submitting: boolean;
  error: string | null;
  onClose(): void;
  onSubmit(): void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const ref = useDialogFocus<HTMLElement>(onClose, keepRef);
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-6 bg-[#3A4F5A]/90">
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Nộp bài"
        className="w-full max-w-[420px] bg-white rounded-2xl p-5 flex flex-col gap-3.5 box-border"
      >
        <div className="flex justify-between items-baseline gap-3">
          <h1 className="m-0 text-lg font-extrabold text-navy">Nộp bài</h1>
          {remainingMs !== null && (
            <span className={`text-[13px] font-bold ${remainingMs <= 5 * 60_000 ? "text-bad" : "text-muted"}`}>{formatRemainingLong(remainingMs)}</span>
          )}
        </div>
        <SubmitWarning blank={blank} />
        {essay && <EssaySubmitNote />}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-bad text-center">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <button ref={keepRef} type="button" onClick={onClose} className="min-h-[50px] rounded-xl border border-border bg-white text-navy text-[15px] font-bold">
            Làm tiếp
          </button>
          <button type="button" disabled={submitting} onClick={onSubmit} className="min-h-[50px] rounded-xl bg-[#C0392B] text-white text-[15px] font-bold border-none disabled:opacity-60">
            {submitting ? "Đang nộp…" : essay ? "Nộp cho thầy chấm" : "Nộp bài"}
          </button>
        </div>
      </section>
    </div>
  );
}
