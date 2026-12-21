import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import type { TeacherStudentStats } from "@ttc/core";
import { StudentStatsBlocks } from "../../components/stats/StudentStatsBlocks";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { ApiError, api } from "../../lib/api";
import { formatDayMonth, formatHistoryScore } from "../../lib/format";
import { formatPhone, teacherError } from "../../lib/teacher-errors";
import { TableScroll } from "../../components/TableScroll";

const TH = "px-4 py-3 border-b border-line text-xs text-muted font-semibold";
const TD = "px-4 py-3 border-b border-line-soft";

/** Giáo viên xem thống kê một học sinh (dùng lại khối của HsLichSu). */
export default function StudentStats() {
  const { id = "" } = useParams();
  const q = useQuery({ queryKey: ["student", id, "stats"], queryFn: () => api<TeacherStudentStats>(`/students/${id}/stats`) });
  const back = <Link to="/teacher/classes" className="text-[13px]">‹ Lớp & học sinh</Link>;

  if (q.isPending) return <span role="status" className="text-sm text-muted">Đang tải…</span>;
  if (q.isError) {
    const notFound = q.error instanceof ApiError && q.error.status === 404;
    return (
      <>
        {back}
        <ErrorBox>{notFound ? "Không tìm thấy học sinh" : `Không tải được thống kê. ${teacherError(q.error)}`}</ErrorBox>
        {!notFound && (
          <button type="button" onClick={() => q.refetch()} className="self-start min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">Thử lại</button>
        )}
      </>
    );
  }
  const { student, history } = q.data;
  const sub = [student.username, student.phone ? formatPhone(student.phone) : null, student.classNames.join(", ")].filter(Boolean).join(" · ");
  return (
    <>
      {back}
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[22px] text-navy">{student.name}</h1>
        <span className="text-sm text-muted">{sub}</span>
      </div>
      <div className="flex flex-col gap-3 max-w-[760px]">
        <StudentStatsBlocks stats={q.data} variant="teacher" />
      </div>
      <section className="flex flex-col gap-2.5">
        <h2 className="m-0 text-base text-navy">Lịch sử làm bài</h2>
        {history.length === 0 ? (
          <span className="text-sm text-muted">Chưa có bài nộp nào.</span>
        ) : (
          <TableScroll className="bg-white rounded-xl" label="Bảng lịch sử làm bài">
            <table className="w-full min-w-[560px] text-sm text-left border-separate border-spacing-0">
              <thead>
                <tr>
                  <th scope="col" className={TH}>Đề</th>
                  <th scope="col" className={TH}>Loại</th>
                  <th scope="col" className={TH}>Nộp lúc</th>
                  <th scope="col" className={`${TH} text-right`}>Thời gian</th>
                  <th scope="col" className={`${TH} text-right`}>Điểm</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.attemptId}>
                    <th scope="row" className={`${TD} text-left font-semibold`}>
                      <Link to={`/teacher/attempts/${h.attemptId}`}>{h.examTitle}</Link>
                    </th>
                    <td className={`${TD} text-muted`}>{h.mode === "test" ? "Kiểm tra" : "Ôn tập"}</td>
                    <td className={`${TD} text-muted`}>{formatDayMonth(h.submittedAt)}</td>
                    <td className={`${TD} text-right`}>{h.durationMinutes} phút</td>
                    <td className={`${TD} text-right font-bold`}>{formatHistoryScore(h.score ?? 0, h.maxScore, h.scale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </section>
    </>
  );
}
