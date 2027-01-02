import { Fragment, useEffect, useRef } from "react";
import { formatRemainingLong } from "../../lib/clock";
import { SectionBreak } from "./SectionBreak";

export type NavCell = {
  position: number;
  /** Số hiển thị trong phần (1..12, 1..4, 1..6); thiếu thì dùng `position`. */
  display?: number;
  answered: boolean;
  flagged: boolean;
  /** Tên phần của đề, nếu có. */
  section?: string;
};

type Props = {
  title: string;
  cells: NavCell[];
  current: number;
  /** null: bài không giới hạn giờ. */
  remainingMs: number | null;
  clock: string | null;
  /** Đề có câu tự luận: nộp xong ở trạng thái chờ thầy chấm. */
  essay?: boolean;
  submitting: boolean;
  error: string | null;
  onPick: (position: number) => void;
  onClose: () => void;
  onSubmit: () => void;
};

function sectionShort(c: { section?: string }): string | null {
  if (!c.section) return null;
  const m = /^Phần\s+([IVX]+|\d+)/.exec(c.section);
  return m ? m[1]! : null;
}

export function cellLabel(c: NavCell): string {
  const num = c.display ?? c.position;
  const sec = sectionShort(c);
  const head = sec ? `Phần ${sec} · Câu ${num}` : `Câu ${num}`;
  return `${head}${c.flagged ? `, đã đánh dấu${c.answered ? "" : ", chưa làm"}` : ""}`;
}

/** Warning shown before submitting, with the unanswered question numbers. */
export function SubmitWarning({ blank }: { blank: (number | string)[] }) {
  return (
    <div className="bg-warn-bg rounded-[10px] px-3 py-2.5 text-[13px] text-warn-text leading-normal">
      {blank.length > 0 ? (
        <>
          Bạn còn <b>{blank.length} câu chưa làm</b> (câu {blank.join(", ")}). Sau khi nộp sẽ không sửa được.
        </>
      ) : (
        <>Bạn đã làm hết các câu. Sau khi nộp sẽ không sửa được.</>
      )}
    </div>
  );
}

export const ESSAY_SUBMIT_NOTE = "Nộp xong bài ở trạng thái chờ thầy chấm. Điểm chính thức hiện khi thầy đã xác nhận.";

export function EssaySubmitNote() {
  return <p className="m-0 text-xs text-muted leading-normal">{ESSAY_SUBMIT_NOTE}</p>;
}

/** Bottom sheet danh sách câu và nộp bài (design HsNopBai). */
export function QuestionNavSheet({ title, cells, current, remainingMs, clock, essay = false, submitting, error, onPick, onClose, onSubmit }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const blank = cells.filter((c) => !c.answered);
  // Đánh dấu độc lập với đã làm/chưa làm: câu chưa chọn đáp án mà đã đánh dấu vẫn tô vàng và được đếm.
  const flagged = cells.filter((c) => c.flagged);
  const done = cells.filter((c) => c.answered && !c.flagged).length;
  const low = remainingMs !== null && remainingMs <= 5 * 60_000;

  return (
    <div className="fixed inset-0 z-30 flex justify-center">
      <div className="w-full sm:max-w-[390px] flex flex-col bg-[#3A4F5A]/90">
        <div className="bg-navy text-white px-4 py-3.5 flex justify-between items-center gap-3 opacity-55" aria-hidden="true">
          <span className="text-[15px] font-semibold truncate">{title}</span>
          {clock && <span className="text-base font-bold tabular-nums">{clock}</span>}
        </div>
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} className="flex-1 bg-transparent border-none" />
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Danh sách câu"
          className="bg-white rounded-t-[20px] px-[18px] pt-2.5 pb-5 flex flex-col gap-3.5 max-h-[85dvh] overflow-auto box-border"
        >
          <span className="self-center w-10 h-1 rounded-sm bg-border" aria-hidden="true" />
          <div className="flex justify-between items-baseline gap-3">
            <h1 className="m-0 text-lg font-extrabold text-navy">Danh sách câu</h1>
            {remainingMs !== null && (
              <span className={`text-[13px] font-bold ${low ? "text-bad" : "text-muted"}`}>{formatRemainingLong(remainingMs)}</span>
            )}
          </div>
          <div className="flex gap-3.5 text-xs text-ink-2 flex-wrap">
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded bg-blue" />
              Đã làm {done}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded bg-warn-chip border border-warn-border box-border" />
              Đánh dấu {flagged.length}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 rounded border-[1.5px] border-border box-border" />
              Chưa làm {blank.length}
            </span>
          </div>
          <div className="grid grid-cols-8 gap-1.5">
            {cells.map((c, i) => {
              const cls = c.flagged
                ? "bg-warn-chip text-warn-ink border border-warn-border"
                : c.answered
                  ? "bg-blue text-white border-none"
                  : "bg-white text-muted border-[1.5px] border-border";
              return (
                <Fragment key={c.position}>
                  <SectionBreak cells={cells} index={i} />
                  <button
                    type="button"
                    aria-label={cellLabel(c)}
                    aria-current={c.position === current ? "true" : undefined}
                    onClick={() => onPick(c.position)}
                    className={`h-[38px] rounded-lg text-[13px] font-semibold box-border ${cls} ${
                      c.position === current ? "outline-2 outline-offset-1 outline-navy" : ""
                    }`}
                  >
                    {c.display ?? c.position}
                  </button>
                </Fragment>
              );
            })}
          </div>
          <SubmitWarning
            blank={blank.map((c) => {
              const sec = sectionShort(c);
              const num = c.display ?? c.position;
              return sec ? `${sec}.${num}` : num;
            })}
          />
          {essay && <EssaySubmitNote />}
          {error && (
            <p role="alert" className="m-0 text-[13px] text-bad text-center">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="flex items-center justify-center min-h-[50px] rounded-xl border border-border bg-white text-navy text-[15px] font-bold"
            >
              Làm tiếp
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onSubmit}
              className="flex items-center justify-center min-h-[50px] rounded-xl bg-[#C0392B] text-white text-[15px] font-bold border-none disabled:opacity-60"
            >
              {submitting ? "Đang nộp…" : essay ? "Nộp cho thầy chấm" : "Nộp bài"}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
