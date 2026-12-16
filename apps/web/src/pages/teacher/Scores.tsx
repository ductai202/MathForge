import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { AssignmentSummary, ScoresView } from "@ttc/core";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { formatDayMonthHm, formatScore } from "../../lib/format";
import { teacherError } from "../../lib/teacher-errors";

const CARD = "bg-white rounded-xl px-4 py-3.5";

function Card({ label, value, tone = "text-navy" }: { label: string; value: string; tone?: string }) {
  return (
    <div className={CARD}>
      <span className="text-[13px] text-muted">{label}</span>
      <div className={`text-2xl font-extrabold ${tone}`}>{value}</div>
    </div>
  );
}

/** Bảng điểm (GvBangDiem.dc.html). Nút Xuất Excel và "Câu sai nhiều nhất" thuộc P4. */
export default function Scores() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const list = useQuery({ queryKey: ["assignments"], queryFn: () => api<AssignmentSummary[]>("/assignments") });
  const items = list.data ?? [];
  const id = params.get("assignment") ?? items[0]?.id ?? "";
  const view = useQuery({ queryKey: ["scores", id], enabled: !!id, queryFn: () => api<ScoresView>(`/assignments/${id}/scores`) });
  const v = view.data;
  const max = v?.assignment.maxScore ?? 0;

  const tone = (score: number) => (max && score / max >= 0.8 ? "text-ok" : max && score / max < 0.5 ? "text-bad" : "");
  const subtitle = v ? `${v.assignment.examTitle} · ${v.assignment.targetsLabel}${v.assignment.dueAt ? ` · hạn ${formatDayMonthHm(v.assignment.dueAt)}` : ""}` : " ";

  return (
    <>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[26px] text-navy">Bảng điểm</h1>
          <span className="text-sm text-muted">{subtitle}</span>
        </div>
        {items.length > 0 && (
          <select
            aria-label="Chọn bài giao"
            value={id}
            onChange={(e) => setParams({ assignment: e.target.value })}
            className="h-[42px] border border-border rounded-[10px] px-2.5 text-sm bg-white"
          >
            {items.map((a) => (
              <option key={a.id} value={a.id}>{`${a.examTitle} — ${a.targetsLabel}`}</option>
            ))}
          </select>
        )}
      </div>

      {list.isError && <ErrorBox>{teacherError(list.error)}</ErrorBox>}
      {list.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {list.data && items.length === 0 && (
        <div className="bg-white rounded-xl p-6 text-sm text-muted flex flex-col gap-2 items-start">
          <span>Chưa có bài giao nào. Giao đề đầu tiên để xem điểm tại đây.</span>
          <Link to="/teacher/assign" className="font-semibold">Đi tới Giao đề ›</Link>
        </div>
      )}
      {view.isError && <ErrorBox>{teacherError(view.error)}</ErrorBox>}

      {v && (
        <>
          <div className="grid grid-cols-4 gap-3.5 max-[720px]:grid-cols-2">
            <Card label="Đã nộp" value={`${v.stats.submitted} / ${v.stats.targeted}`} />
            <Card label="Điểm TB" value={v.stats.avgScore == null ? "—" : `${formatScore(v.stats.avgScore)} / ${formatScore(max)}`} />
            <Card label="Cao nhất" value={v.stats.topScore == null ? "—" : formatScore(v.stats.topScore)} tone="text-ok" />
            <Card label="Thời gian TB" value={v.stats.avgDurationMinutes == null ? "—" : `${formatScore(v.stats.avgDurationMinutes)} phút`} />
          </div>

          <div className="overflow-x-auto bg-white rounded-xl">
            <table className="w-full min-w-[560px] text-sm text-left border-separate border-spacing-0">
              <thead>
                <tr className="text-xs text-muted">
                  <th scope="col" className="w-[8%] text-right px-3.5 py-[11px] border-b border-line font-semibold">#</th>
                  <th scope="col" className="w-[36%] px-3.5 py-[11px] border-b border-line font-semibold">Học sinh</th>
                  <th scope="col" className="w-[16%] text-right px-3.5 py-[11px] border-b border-line font-semibold">Điểm</th>
                  <th scope="col" className="w-[16%] text-right px-3.5 py-[11px] border-b border-line font-semibold">Thời gian</th>
                  <th scope="col" className="w-[24%] px-3.5 py-[11px] border-b border-line font-semibold">Nộp lúc</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  let rank = 0;
                  return v.rows.map((r) => {
                    const done = r.attemptId != null && r.score != null;
                    if (done) rank++;
                    const td = "px-3.5 py-[11px] border-b border-line-soft";
                    if (!done)
                      return (
                        <tr key={r.studentId}>
                          <td className={`${td} text-right text-muted`}>—</td>
                          <th scope="row" className={`${td} font-semibold text-muted text-left`}>{r.name}</th>
                          <td className={`${td} text-right text-muted`}>—</td>
                          <td className={`${td} text-right text-muted`}>—</td>
                          <td className={`${td} text-warn-ink`}>Chưa làm</td>
                        </tr>
                      );
                    return (
                      <tr key={r.studentId} onClick={() => nav(`/teacher/attempts/${r.attemptId}`)} className="cursor-pointer hover:bg-bg">
                        <td className={`${td} text-right text-muted`}>{rank}</td>
                        <th scope="row" className={`${td} font-semibold text-left`}>
                          <Link to={`/teacher/attempts/${r.attemptId}`} onClick={(e) => e.stopPropagation()}>{r.name}</Link>
                        </th>
                        <td className={`${td} text-right font-bold ${tone(r.score!)}`}>{formatScore(r.score!)}</td>
                        <td className={`${td} text-right`}>{r.durationMinutes == null ? "—" : `${formatScore(r.durationMinutes)}′`}</td>
                        <td className={`${td} text-muted`}>{`${formatDayMonthHm(r.submittedAt)}${r.autoSubmitted ? " · tự nộp" : ""}`}</td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
