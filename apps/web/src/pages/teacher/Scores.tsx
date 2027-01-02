import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { AssignmentSummary, QuestionStat, QuestionStatsView, ScoresView } from "@ttc/core";
import { DownloadLink } from "../../components/teacher/DownloadLink";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { commonWrongText, formatDayMonthHm, formatScore } from "../../lib/format";
import { teacherError } from "../../lib/teacher-errors";
import { TableScroll } from "../../components/TableScroll";

const CARD = "bg-white rounded-xl px-4 py-3.5";

function Card({ label, value, tone = "text-navy", note }: { label: string; value: string; tone?: string; note?: string }) {
  return (
    <div className={CARD}>
      <span className="text-[13px] text-muted">{label}</span>
      <div className={`text-2xl font-extrabold ${tone}`}>{value}</div>
      {note && <span className="text-xs text-warn-ink">{note}</span>}
    </div>
  );
}

/** "Chuyên đề đầu tiên · câu chữ sai nhiều"; bỏ phần thiếu và dấu · thừa. */
function missedNote(q: QuestionStat): string {
  return [q.tags[0], q.commonWrong ? commonWrongText(q.commonWrong) : null].filter(Boolean).join(" · ");
}

function MostMissed({ id, examId, stats }: { id: string; examId: string; stats: UseQueryResult<QuestionStatsView> }) {
  const d = stats.data;
  const missed = d ? d.mostMissed.flatMap((n) => d.questions.filter((q) => q.number === n && q.pctCorrect != null)) : [];
  return (
    <section aria-label="Câu sai nhiều nhất" className="flex-[1_1_280px] max-w-[340px] bg-white rounded-xl px-[18px] py-4 flex flex-col gap-3 max-[720px]:max-w-none">
      <h2 className="m-0 text-[15px] text-navy">Câu sai nhiều nhất</h2>
      {stats.isPending && <span className="text-[13px] text-muted">Đang tải…</span>}
      {stats.isError && <span role="alert" className="text-[13px] text-bad">{`Không tải được thống kê câu hỏi. ${teacherError(stats.error)}`}</span>}
      {d && d.counted === 0 && <span className="text-[13px] text-muted">Chưa có bài nộp</span>}
      {d && d.counted > 0 && missed.length === 0 && <span className="text-[13px] text-muted">Chưa có câu nào bị sai</span>}
      {missed.map((q) => {
        const wrong = 100 - q.pctCorrect!;
        const note = missedNote(q);
        return (
          <div key={q.number} className="flex flex-col gap-1">
            <div className="flex justify-between text-sm">
              <b>{`Câu ${q.number}`}</b>
              <span className="text-bad font-bold">{`${wrong}% sai`}</span>
            </div>
            <div className="h-1.5 bg-[#EEF3F6] rounded-[3px]" role="img" aria-label={`${wrong}% bài làm sai câu ${q.number}`}>
              <div className="h-full bg-[#C0392B] rounded-[3px]" style={{ width: `${wrong}%` }} />
            </div>
            {note && <span className="text-xs text-muted">{note}</span>}
          </div>
        );
      })}
      <Link to={`/teacher/exams/${examId}?assignment=${id}`} className="text-[13px] font-semibold">Xem thống kê từng câu ›</Link>
    </section>
  );
}

/** Bảng điểm (GvBangDiem.dc.html), gồm nút Xuất Excel và khối "Câu sai nhiều nhất" (P4). */
export default function Scores() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [exportError, setExportError] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["assignments"], queryFn: () => api<AssignmentSummary[]>("/assignments") });
  const items = list.data ?? [];
  const id = params.get("assignment") ?? items[0]?.id ?? "";
  const view = useQuery({ queryKey: ["scores", id], enabled: !!id, queryFn: () => api<ScoresView>(`/assignments/${id}/scores`) });
  const v = view.data;
  const stats = useQuery({ queryKey: ["question-stats", id], enabled: !!id, queryFn: () => api<QuestionStatsView>(`/assignments/${id}/question-stats`) });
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
          <div className="flex gap-2 flex-wrap items-center min-w-0 max-w-full">
          <select
            aria-label="Chọn bài giao"
            value={id}
            onChange={(e) => {
              setExportError(null);
              setParams({ assignment: e.target.value });
            }}
            className="h-[42px] min-w-0 max-w-full border border-border rounded-[10px] px-2.5 text-sm bg-white"
          >
            {items.map((a) => (
              <option key={a.id} value={a.id}>{`${a.examTitle} — ${a.targetsLabel}`}</option>
            ))}
          </select>
          {id && (
            <>
              <DownloadLink
                path={`/assignments/${id}/export?format=xlsx`}
                fallbackName="bang-diem.xlsx"
                onError={setExportError}
                className="inline-flex items-center min-h-[42px] px-4 rounded-[10px] bg-ok text-white hover:text-white text-sm font-semibold"
              >
                Xuất Excel
              </DownloadLink>
              <DownloadLink
                path={`/assignments/${id}/export?format=csv`}
                fallbackName="bang-diem.csv"
                onError={setExportError}
                className="inline-flex items-center min-h-[42px] px-1 text-[13px] font-semibold"
              >
                CSV
              </DownloadLink>
            </>
          )}
          </div>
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
      {exportError && <ErrorBox>{exportError}</ErrorBox>}
      {view.isError && <ErrorBox>{teacherError(view.error)}</ErrorBox>}

      {v && (
        <>
          <div className="grid grid-cols-4 gap-3.5 max-[720px]:grid-cols-2">
            <Card
              label="Đã nộp"
              value={`${v.stats.submitted} / ${v.stats.targeted}`}
              note={v.stats.awaitingReview > 0 ? `${v.stats.awaitingReview} bài chờ chấm` : undefined}
            />
            <Card
              label="Điểm TB"
              value={
                v.stats.avgScore == null
                  ? "—"
                  : max > 0 && max !== 10
                    ? `${formatScore(v.stats.avgScore)}/${formatScore(max)} (${formatScore(Math.round((v.stats.avgScore / max) * 100) / 10)}/10)`
                    : `${formatScore(v.stats.avgScore)} / ${formatScore(max)}`
              }
            />
            <Card label="Cao nhất" value={v.stats.topScore == null ? "—" : formatScore(v.stats.topScore)} tone="text-ok" />
            <Card label="Thời gian TB" value={v.stats.avgDurationMinutes == null ? "—" : `${formatScore(v.stats.avgDurationMinutes)} phút`} />
          </div>

          <div className="flex gap-5 flex-wrap items-start">
          <TableScroll className="flex-[999_1_500px] min-w-0 bg-white rounded-xl max-[720px]:flex-auto" label="Bảng điểm">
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
                    if (r.attemptId != null && r.pendingReview && r.score == null)
                      return (
                        <tr key={r.studentId}>
                          <td className={`${td} text-right text-muted`}>—</td>
                          <th scope="row" className={`${td} font-semibold text-left`}>{r.name}</th>
                          <td className={`${td} text-right`}>
                            <Link to="/teacher/grading" className="text-warn-ink font-semibold">Chờ chấm</Link>
                          </td>
                          <td className={`${td} text-right`}>{r.durationMinutes == null ? "—" : `${formatScore(r.durationMinutes)}′`}</td>
                          <td className={`${td} text-muted`}>{`${formatDayMonthHm(r.submittedAt)}${r.autoSubmitted ? " · tự nộp" : ""}`}</td>
                        </tr>
                      );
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
                        <td className={`${td} text-right font-bold ${tone(r.score!)} whitespace-nowrap`}>
                          {max > 0 && max !== 10
                            ? `${formatScore(r.score!)}/${formatScore(max)} (${formatScore(Math.round((r.score! / max) * 100) / 10)}/10)`
                            : formatScore(r.score!)}
                        </td>
                        <td className={`${td} text-right`}>{r.durationMinutes == null ? "—" : `${formatScore(r.durationMinutes)}′`}</td>
                        <td className={`${td} text-muted`}>{`${formatDayMonthHm(r.submittedAt)}${r.autoSubmitted ? " · tự nộp" : ""}`}</td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </TableScroll>
          <p className="md:hidden m-0 w-full text-xs text-muted">Vuốt ngang trong bảng để xem thêm cột.</p>
          <MostMissed id={id} examId={v.assignment.examId} stats={stats} />
          </div>
        </>
      )}
    </>
  );
}
