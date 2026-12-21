import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import type { ClassSummary, EssayQueueRow } from "@ttc/core";
import { TableScroll } from "../../components/TableScroll";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { AI_BADGE, formatPoints, useEssayQueue, type QueueStatus } from "../../lib/essays";
import { formatDayMonthHm } from "../../lib/format";
import { teacherError } from "../../lib/teacher-errors";

const TH = "px-3.5 py-[11px] border-b border-line font-semibold text-left";
const TD = "px-3.5 py-[11px] border-b border-line-soft";
const CHIP = "text-[11px] font-bold rounded-md px-2 py-[3px] whitespace-nowrap";

function StatusCell({ r }: { r: EssayQueueRow }) {
  if (r.status === "confirmed") return <span className={`${CHIP} text-ok bg-ok-bg`}>{`ĐÃ CHỐT · ${formatPoints(r.points ?? 0)}`}</span>;
  const ai = AI_BADGE[r.ai];
  if (ai) return <span className={`${CHIP} ${ai.cls}`}>{ai.label}</span>;
  return <span className={`${CHIP} text-warn-ink bg-warn-bg`}>CHỜ CHẤM</span>;
}

/** Chấm tự luận: hàng chờ (GvHangChoCham). */
export default function EssayQueue() {
  const [status, setStatus] = useState<QueueStatus>("pending");
  const [classId, setClassId] = useState("");
  const classes = useQuery({ queryKey: ["classes"], queryFn: () => api<ClassSummary[]>("/classes") });
  const q = useEssayQueue(status, classId);
  const confirmed = (useLocation().state as { confirmedPoints?: number } | null)?.confirmedPoints;
  const rows = q.data?.pages.flatMap((p) => p.rows) ?? [];
  const pendingTotal = q.data?.pages[0]?.pendingTotal ?? null;

  const tab = (value: QueueStatus, label: string) => (
    <button
      type="button"
      aria-pressed={status === value}
      onClick={() => setStatus(value)}
      className={`min-h-11 px-4 rounded-full text-sm border ${
        status === value ? "bg-navy text-white font-semibold border-navy" : "bg-white text-ink border-border"
      }`}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Chấm tự luận</h1>
        <span className="text-sm text-muted">{pendingTotal == null ? " " : `${pendingTotal} bài chờ chấm`}</span>
      </div>
      {confirmed != null && (
        <p role="status" className="m-0 bg-ok-bg text-ok rounded-lg px-3 py-2.5 text-sm font-semibold">
          Đã chốt {formatPoints(confirmed)} điểm.
        </p>
      )}
      <div className="flex gap-2 flex-wrap items-center">
        {tab("pending", "Chờ chấm")}
        {tab("confirmed", "Đã chốt")}
        <select
          aria-label="Lọc theo lớp"
          value={classId}
          onChange={(e) => setClassId(e.target.value)}
          className="h-11 min-w-0 max-w-full border border-border rounded-[10px] px-2.5 text-sm bg-white"
        >
          <option value="">Tất cả lớp</option>
          {(classes.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {q.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {q.isError && (
        <>
          <ErrorBox>{`Không tải được hàng chờ. ${teacherError(q.error)}`}</ErrorBox>
          <div>
            <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
              Thử lại
            </button>
          </div>
        </>
      )}
      {q.data && rows.length === 0 && (
        <div className="bg-white rounded-xl p-6 text-sm text-muted">{status === "pending" ? "Không có bài nào chờ chấm." : "Chưa có bài nào được chốt."}</div>
      )}
      {rows.length > 0 && (
        <TableScroll className="bg-white rounded-xl" label="Hàng chờ chấm">
          <table className="w-full min-w-[640px] text-sm text-left border-separate border-spacing-0">
            <thead>
              <tr className="text-xs text-muted">
                <th scope="col" className={TH}>Học sinh</th>
                <th scope="col" className={TH}>Lớp</th>
                <th scope="col" className={TH}>Bài</th>
                <th scope="col" className={TH}>Nộp lúc</th>
                <th scope="col" className={TH}>Trạng thái</th>
                <th scope="col" className={TH}><span className="sr-only">Hành động</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.attemptId}/${r.number}`}>
                  <th scope="row" className={`${TD} font-semibold text-left`}>{r.studentName}</th>
                  <td className={TD}>{r.className ?? "—"}</td>
                  <td className={TD}>{`${r.examTitle} · câu ${r.number}`}</td>
                  <td className={`${TD} text-muted`}>{formatDayMonthHm(r.submittedAt)}</td>
                  <td className={TD}><StatusCell r={r} /></td>
                  <td className={`${TD} text-right`}>
                    <Link
                      to={`/teacher/grading/${r.attemptId}/${r.number}`}
                      className="font-semibold whitespace-nowrap"
                    >
                      {r.status === "pending" ? "Chấm ›" : "Xem ›"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {q.hasNextPage && (
        <div>
          <button
            type="button"
            disabled={q.isFetchingNextPage}
            onClick={() => q.fetchNextPage()}
            className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-navy text-sm font-semibold disabled:opacity-60"
          >
            {q.isFetchingNextPage ? "Đang tải…" : "Xem thêm"}
          </button>
        </div>
      )}
      {rows.length > 0 && <p className="md:hidden m-0 text-xs text-muted">Vuốt ngang trong bảng để xem thêm cột.</p>}
    </>
  );
}
