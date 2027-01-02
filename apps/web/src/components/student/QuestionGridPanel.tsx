import { Fragment, type ReactNode } from "react";
import { cellLabel, type NavCell } from "./QuestionNavSheet";
import { SectionBreak } from "./SectionBreak";

export type GridTone = "done" | "flagged" | "blank" | "correct" | "partial" | "wrong";
export type GridCell = { position: number; display?: number; tone: GridTone; label: string; section?: string };

const TONE: Record<GridTone, string> = {
  done: "bg-navy text-white",
  flagged: "bg-warn-chip text-warn-ink",
  blank: "bg-white text-ink",
  correct: "bg-ok text-white",
  partial: "bg-warn-bg text-warn-ink",
  wrong: "bg-bad text-white",
};

const BORDER: Record<GridTone, string> = {
  done: "border-none",
  flagged: "border border-warn-border",
  blank: "border border-border",
  correct: "border-none",
  partial: "border border-warn-border",
  wrong: "border-none",
};

export function testCells(cells: NavCell[]): GridCell[] {
  return cells.map((c) => ({
    position: c.position,
    display: c.display,
    tone: c.flagged ? "flagged" : c.answered ? "done" : "blank",
    label: cellLabel(c),
    section: c.section,
  }));
}

/** Question number column beside the question from `lg` (design HsLamBaiMayTinh). */
export function QuestionGridPanel({
  cells,
  current,
  onPick,
  top,
  legend,
  footer,
}: {
  cells: GridCell[];
  current: number;
  onPick(position: number): void;
  top?: ReactNode;
  legend: string;
  footer?: ReactNode;
}) {
  return (
    <aside aria-label="Bảng số câu" className="flex-[1_1_280px] max-w-[320px] sticky top-6 self-start max-h-[calc(100dvh-3rem)] overflow-auto">
      <div className="bg-white rounded-xl p-4 flex flex-col gap-2.5 shadow-[0_1px_2px_rgba(7,59,82,0.08)]">
        {top}
        <div className="grid grid-cols-5 gap-2">
          {cells.map((c, i) => {
            const on = c.position === current;
            return (
              <Fragment key={c.position}>
                <SectionBreak cells={cells} index={i} />
                <button
                  type="button"
                  aria-label={c.label}
                  aria-current={on ? "true" : undefined}
                  onClick={() => onPick(c.position)}
                  className={`h-10 rounded-lg text-[13px] box-border ${TONE[c.tone]} ${on ? "border-2 border-blue font-extrabold" : BORDER[c.tone]}`}
                >
                  {c.display ?? c.position}
                </button>
              </Fragment>
            );
          })}
        </div>
        <span className="text-xs text-muted leading-relaxed">{legend}</span>
        {footer}
      </div>
    </aside>
  );
}
