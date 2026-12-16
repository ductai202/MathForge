import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { HistoryItem } from "@ttc/core";
import { api } from "../../lib/api";
import { formatDayMonthTime, formatScore } from "../../lib/format";
import { studentError } from "../../lib/student-errors";

export default function History() {
  const q = useQuery({ queryKey: ["me", "attempts"], queryFn: () => api<HistoryItem[]>("/me/attempts") });
  return (
    <>
      <header className="bg-white px-4 py-3.5 border-b border-line">
        <h1 className="m-0 text-[17px] font-bold text-navy">Kết quả</h1>
      </header>
      <div className="flex-1 overflow-auto p-4 bg-bg">
        {q.isPending ? (
          <p className="text-sm text-muted text-center m-0">Đang tải…</p>
        ) : q.error ? (
          <div role="alert" className="text-sm text-bad text-center flex flex-col gap-2 items-center">
            {studentError(q.error)}
            <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">Thử lại</button>
          </div>
        ) : q.data.length === 0 ? (
          <p className="text-sm text-muted text-center m-0">Bạn chưa nộp bài nào.</p>
        ) : (
          <ul aria-label="Lịch sử làm bài" className="m-0 p-0 flex flex-col gap-2.5">
            {q.data.map((h) => (
              <li key={h.attemptId} className="list-none">
                <Link to={`/attempts/${h.attemptId}/result`} className="bg-white rounded-xl p-3.5 flex items-center justify-between gap-3 text-ink no-underline shadow-[0_1px_2px_rgba(7,59,82,0.08)]">
                  <span className="flex flex-col gap-1">
                    <span className="text-[15px] font-semibold">{h.examTitle}</span>
                    <span className="text-xs text-muted">
                      {h.mode === "test" ? "Kiểm tra" : "Ôn tập"} · {formatDayMonthTime(h.submittedAt)}
                    </span>
                  </span>
                  <span className="text-[15px] font-bold text-ok whitespace-nowrap">{formatScore(h.score)}/{formatScore(h.maxScore)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
