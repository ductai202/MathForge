import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { HistoryItem, StudentStats } from "@ttc/core";
import { StudentStatsBlocks } from "../../components/stats/StudentStatsBlocks";
import { ApiError, api } from "../../lib/api";
import { formatDayMonth, formatHistoryScore } from "../../lib/format";
import { studentError } from "../../lib/student-errors";

function Failed({ error, retry, label, message }: { error: unknown; retry: () => void; label: string; message?: string }) {
  return (
    <div role="alert" className="text-sm text-bad text-center flex flex-col gap-2 items-center">
      <span>{message ?? `${label}${studentError(error)}`}</span>
      <button type="button" onClick={retry} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">Thử lại</button>
    </div>
  );
}

function historyModeLabel(h: HistoryItem): string {
  if (h.mode === "practice") return "Ôn tập";
  return h.audience === "library" ? "Thi thử" : "Kiểm tra";
}

/** HsLichSu: thống kê của tôi và lịch sử làm bài. */
export default function History() {
  const q = useQuery({ queryKey: ["me", "attempts"], queryFn: () => api<HistoryItem[]>("/me/attempts") });
  const hasHistory = (q.data?.length ?? 0) > 0;
  const stats = useQuery({ queryKey: ["me", "stats"], enabled: hasHistory, queryFn: () => api<StudentStats>("/me/stats") });
  return (
    <div className="flex-1 flex flex-col min-h-0 lg:w-full lg:mx-auto lg:max-w-[1100px]">
      <header className="bg-white px-4 pt-[18px] pb-3.5 border-b border-line">
        <h1 className="m-0 text-xl font-extrabold text-navy">Kết quả của tôi</h1>
      </header>
      <div className="flex-1 overflow-auto px-4 py-3.5 flex flex-col gap-3 bg-bg">
        {q.isPending ? (
          <p className="text-sm text-muted text-center m-0">Đang tải…</p>
        ) : q.error ? (
          <Failed error={q.error} retry={() => q.refetch()} label="" />
        ) : q.data.length === 0 ? (
          <p className="text-sm text-muted text-center m-0">Bạn chưa nộp bài nào.</p>
        ) : (
          <>
            {stats.isPending ? (
              <p className="text-sm text-muted text-center m-0">Đang tải thống kê…</p>
            ) : stats.error ? (
              <Failed
                error={stats.error}
                retry={() => stats.refetch()}
                label="Không tải được thống kê. "
                message={stats.error instanceof ApiError && stats.error.status === 404 ? "Không tìm thấy dữ liệu thống kê." : undefined}
              />
            ) : (
              <StudentStatsBlocks stats={stats.data} variant="student" />
            )}
            <ul aria-label="Lịch sử làm bài" className="m-0 py-1 px-3.5 bg-white rounded-xl flex flex-col">
              {q.data.map((h) => (
                <li key={h.attemptId} className="list-none border-b border-line-soft last:border-b-0">
                  <Link to={`/attempts/${h.attemptId}/result`} className="py-3 flex items-center justify-between gap-3 text-ink no-underline min-h-11">
                    <span className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-semibold">{h.examTitle}</span>
                      {h.catalogPath && <span className="text-xs text-muted truncate">{h.catalogPath}</span>}
                      <span className="text-xs text-muted">
                        {historyModeLabel(h)} · {formatDayMonth(h.submittedAt)} · {h.durationMinutes} phút
                      </span>
                    </span>
                    {h.status === "awaiting_review" || h.score == null ? (
                      <span className="flex flex-col items-end gap-1 flex-none">
                        {h.hasEssay && <span className="text-[11px] font-bold text-navy-2 bg-tab rounded-md px-2 py-[3px]">TỰ LUẬN</span>}
                        <span className="text-[13px] font-bold text-warn-ink whitespace-nowrap">Chờ thầy chấm</span>
                        <span className="text-xs font-semibold text-blue whitespace-nowrap">Xem bài ›</span>
                      </span>
                    ) : (
                      <span className="text-[15px] font-extrabold text-navy whitespace-nowrap">{formatHistoryScore(h.score, h.maxScore, h.scale)}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
