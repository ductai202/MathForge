import { Link } from "react-router";
import type { StudentStats } from "@ttc/core";
import { formatScore, formatSigned } from "../../lib/format";
import { TableScroll } from "../TableScroll";

const CARD = "bg-white rounded-xl p-3.5 flex flex-col gap-2.5";

function deltaTone(d: number | null): string {
  if (d == null || Math.round(d * 10) === 0) return "text-muted";
  return d > 0 ? "text-ok" : "text-bad";
}

/** Khối thống kê dùng chung cho HsLichSu (variant "student") và màn giáo viên xem một học sinh. */
export function StudentStatsBlocks({ stats, variant }: { stats: StudentStats; variant: "student" | "teacher" }) {
  const { avg10, doneCount, delta30d, recentTests, weakTopics, flaggedCount, topics } = stats;
  const teacher = variant === "teacher";
  const showReview = weakTopics.length > 0 || flaggedCount > 0;
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-navy text-white rounded-xl p-3 flex flex-col gap-0.5">
          <span className="text-xl font-extrabold">{avg10 == null ? "—" : formatScore(avg10)}</span>
          <span className="text-[11px] text-side-sub">{teacher ? "Điểm TB kiểm tra /10" : "Điểm TB /10"}</span>
        </div>
        <div className="bg-white rounded-xl p-3 flex flex-col gap-0.5">
          <span className="text-xl font-extrabold text-navy">{doneCount}</span>
          <span className="text-[11px] text-muted">Bài đã làm</span>
        </div>
        <div className="bg-white rounded-xl p-3 flex flex-col gap-0.5">
          <span className={`text-xl font-extrabold ${deltaTone(delta30d)}`}>{formatSigned(delta30d)}</span>
          <span className="text-[11px] text-muted">so với tháng trước</span>
        </div>
      </div>
      {!teacher && stats.selfPracticeCount != null && stats.selfPracticeCount > 0 && (
        <p className="m-0 text-xs text-muted px-1">
          Số liệu trên chỉ tính bài kiểm tra thầy giao · Tự ôn &amp; thi thử trong thư viện: <strong className="text-ink-2">{stats.selfPracticeCount}</strong> lượt.
        </p>
      )}

      {recentTests.length > 0 && (
        <section className={CARD} aria-labelledby="stats-recent">
          <h2 id="stats-recent" className="m-0 text-sm font-bold text-navy">Điểm 6 bài kiểm tra gần nhất</h2>
          <ol className="m-0 p-0 flex items-end gap-2.5 h-[110px] border-b border-line px-1">
            {recentTests.map((t, i) => {
              const last = i === recentTests.length - 1;
              const h = Math.max(0, Math.min(100, t.score10 * 10));
              return (
                <li key={t.attemptId} className="list-none flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1">
                  <span className={`text-[11px] ${last ? "font-bold text-navy" : "font-semibold"}`}>
                    {formatScore(t.score10)}
                    <span className="sr-only"> điểm, {t.examTitle}</span>
                  </span>
                  <div
                    aria-hidden="true"
                    className={`w-full rounded-t-[4px] ${last ? "bg-blue" : "bg-[#8FB3C7]"}`}
                    style={{ height: `${h}%` }}
                  />
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {!teacher && showReview && (
        <section className={CARD} aria-labelledby="stats-review">
          <h2 id="stats-review" className="m-0 text-sm font-bold text-navy">Cần ôn thêm</h2>
          {weakTopics.map((t) => (
            <Link
              key={t.key}
              to={`/?tag=${encodeURIComponent(t.tag)}`}
              className="flex justify-between items-center gap-3 text-sm text-ink min-h-11"
            >
              <span>{t.tag}</span>
              <span className="font-bold text-bad whitespace-nowrap">{t.pct}% đúng ›</span>
            </Link>
          ))}
          {flaggedCount > 0 && (
            <div className="flex justify-between items-center gap-3 text-sm text-ink min-h-11">
              <span>Câu đã đánh dấu khó</span>
              <span className="font-bold text-warn-ink whitespace-nowrap">{flaggedCount} câu</span>
            </div>
          )}
        </section>
      )}

      {(teacher || topics.length > 0) && (
        <section className={CARD} aria-labelledby="stats-topics">
          <h2 id="stats-topics" className="m-0 text-sm font-bold text-navy">Theo chuyên đề</h2>
          {topics.length === 0 ? (
            <p className="m-0 text-sm text-muted">Chưa có dữ liệu chuyên đề.</p>
          ) : (
            <TableScroll>
              <table className="w-full text-sm text-left border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th scope="col" className="py-2 pr-3 text-xs text-muted font-semibold border-b border-line">Chuyên đề</th>
                    <th scope="col" className="py-2 pr-3 text-xs text-muted font-semibold border-b border-line text-right">Đúng/Tổng</th>
                    <th scope="col" className="py-2 text-xs text-muted font-semibold border-b border-line w-[40%]">Tỉ lệ đúng</th>
                  </tr>
                </thead>
                <tbody>
                  {topics.map((t) => (
                    <tr key={t.key}>
                      <th scope="row" className="py-2 pr-3 font-normal text-left border-b border-line-soft">
                        {t.tag}
                        {t.total < 5 && <span className="text-xs text-muted"> · ít dữ liệu</span>}
                      </th>
                      <td className="py-2 pr-3 text-right border-b border-line-soft whitespace-nowrap">{t.correct}/{t.total}</td>
                      <td className="py-2 border-b border-line-soft">
                        <div className="flex items-center gap-2">
                          <div aria-hidden="true" className="flex-1 h-2 bg-chip rounded overflow-hidden">
                            <div className={`h-full ${t.pct < 70 ? "bg-bad" : "bg-blue"}`} style={{ width: `${Math.max(0, Math.min(100, t.pct))}%` }} />
                          </div>
                          <span className="font-semibold w-10 text-right">{t.pct}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </section>
      )}
    </>
  );
}
