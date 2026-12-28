import { useState, type JSX } from "react";
import { useQuery } from "@tanstack/react-query";
import type { QuestionRevision } from "@ttc/core";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { QuestionView } from "../QuestionView";

export function RevisionHistory({
  examId,
  number,
  onClose,
}: {
  examId: string;
  number: number;
  onClose: () => void;
}): JSX.Element {
  const ref = useDialogFocus<HTMLDivElement>(onClose);
  const [selectedRev, setSelectedRev] = useState<number | null>(null);

  const query = useQuery({
    queryKey: ["question-revisions", examId, number],
    queryFn: () => api<{ items: QuestionRevision[] }>(`/exams/${examId}/questions/${number}/revisions`),
  });

  const items = query.data?.items ?? [];
  const selected = items.find((it) => it.lastRevision === selectedRev) ?? null;
  const title = `Lịch sử câu ${number}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white rounded-[14px] p-6 w-full max-w-[900px] max-h-full overflow-auto flex flex-col gap-4 box-border text-ink"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="m-0 text-lg text-navy">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-sm font-semibold text-navy"
          >
            Đóng
          </button>
        </div>

        {query.isPending && <span className="text-sm text-muted">Đang tải…</span>}
        {query.isError && (
          <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
            Không tải được lịch sử câu hỏi.
          </div>
        )}
        {!query.isPending && !query.isError && items.length === 0 && (
          <p className="m-0 text-sm text-muted">Chưa có phiên bản cũ nào.</p>
        )}

        {items.length > 0 && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              {items.map((it) => {
                const active = selected?.lastRevision === it.lastRevision;
                return (
                  <button
                    key={it.lastRevision}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedRev(active ? null : it.lastRevision)}
                    className={`min-h-11 px-3.5 py-2 rounded-[10px] border text-left text-sm flex items-center justify-between gap-2 ${
                      active ? "border-blue bg-[#EEF6FC] text-navy font-semibold" : "border-border bg-white text-ink"
                    }`}
                  >
                    <span>{`Dùng đến ${formatDate(it.replacedAt)} · ${it.attempts} bài`}</span>
                    <span className="text-xs text-muted">{active ? "Đang xem" : "Xem bản này"}</span>
                  </button>
                );
              })}
            </div>

            {selected && (
              <div className="bg-bg rounded-xl p-3 flex flex-col gap-2">
                <span className="text-xs font-semibold text-muted">
                  {`Bản dùng đến ${formatDate(selected.replacedAt)} (chỉ xem)`}
                </span>
                <QuestionView q={selected.question} showAnswer preview />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
