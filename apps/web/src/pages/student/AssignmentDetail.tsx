import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { StudentAssignmentDetail } from "@ttc/core";
import { api } from "../../lib/api";
import { classLabel, formatDayMonth, formatDayMonthTime, formatScore } from "../../lib/format";
import { studentError } from "../../lib/student-errors";

const TILE = "bg-white rounded-xl p-3 flex flex-col gap-0.5";
const TICK = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1F6FB2" strokeWidth="2" aria-hidden="true" className="shrink-0 mt-0.5">
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12l3 3 5-6" />
  </svg>
);

function notes(a: StudentAssignmentDetail): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  if (a.mode === "test" && a.durationMinutes != null)
    out.push(<>Đồng hồ chạy liên tục, <b>tự nộp khi hết giờ</b>, kể cả khi bạn thoát ra.</>);
  out.push("Bài được lưu sau mỗi lần chọn đáp án. Mất mạng vẫn làm tiếp được.");
  if (a.shuffleQuestions && a.shuffleChoices) out.push("Thứ tự câu và đáp án được xáo trộn riêng cho bạn.");
  else if (a.shuffleQuestions) out.push("Thứ tự câu được xáo trộn riêng cho bạn.");
  else if (a.shuffleChoices) out.push("Thứ tự đáp án được xáo trộn riêng cho bạn.");
  out.push(
    a.hasEssay
      ? "Câu tự luận do thầy chấm. Điểm hiện sau khi thầy chấm xong."
      : a.reveal === "after_due"
        ? "Xem điểm ngay khi nộp. Lời giải mở sau hạn nộp."
        : a.reveal === "after_submit"
          ? "Xem đáp án ngay khi nộp."
          : "Chỉ xem điểm.",
  );
  return out;
}

export default function AssignmentDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["me", "assignment", id], queryFn: () => api<StudentAssignmentDetail>(`/me/assignments/${id}`) });
  const start = useMutation({
    mutationFn: () => api<{ attemptId: string; mode: "test" | "practice" }>(`/me/assignments/${id}/attempts`, { method: "POST" }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["me", "assignments"] });
      navigate(r.mode === "practice" ? `/practice/${r.attemptId}` : `/attempts/${r.attemptId}`);
    },
  });

  if (q.isPending) return <p className="p-6 text-sm text-muted text-center">Đang tải…</p>;
  if (q.error || !q.data)
    return (
      <div className="p-6 flex flex-col gap-3 items-center text-center">
        <span role="alert" className="text-sm text-bad">{studentError(q.error)}</span>
        <Link to="/" className="text-blue text-sm">Về trang chủ</Link>
      </div>
    );
  const a = q.data;
  const test = a.mode === "test";
  const BTN = "flex items-center justify-center min-h-13 rounded-xl bg-blue text-white text-base font-bold border-none no-underline";
  const exhausted = a.maxAttempts != null && a.attemptsUsed >= a.maxAttempts;
  const notOpen = new Date(a.opensAt).getTime() > Date.now();
  let block: string | null = null;
  let label = a.attemptsUsed > 0 ? "Làm lại" : "Bắt đầu làm bài";
  const pastDue = a.dueAt != null && Date.parse(a.dueAt) <= Date.now();
  if (a.state === "closed" || (pastDue && a.state !== "in_progress")) block = "Đã hết hạn nộp";
  else if (exhausted) {
    block = "Bạn đã dùng hết lượt làm bài này.";
    label = "Đã hết lượt";
  } else if (notOpen) block = `Chưa đến giờ mở đề (mở ${formatDayMonthTime(a.opensAt)}).`;
  const resumeTo = a.state === "in_progress" && a.current ? (a.mode === "practice" ? `/practice/${a.current.attemptId}` : `/attempts/${a.current.attemptId}`) : null;
  const action = resumeTo ? (
    <Link to={resumeTo} className={BTN}>{a.mode === "practice" ? "Ôn tiếp" : "Làm tiếp"}</Link>
  ) : (
    <>
      {block && <p className="m-0 text-[13px] text-bad text-center">{block}</p>}
      <button type="button" disabled={start.isPending || block != null} onClick={() => start.mutate()} className={`${BTN} disabled:opacity-60`}>
        {label}
      </button>
    </>
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 lg:w-full lg:mx-auto lg:max-w-[760px]">
      <header className="bg-navy text-white px-4 pt-2.5 pb-[22px] flex flex-col gap-2.5">
        <Link to="/" aria-label="Quay lại" className="w-11 h-11 -ml-2.5 flex items-center justify-center text-white">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
        <span className="self-start text-[11px] font-bold bg-navy-2 rounded-md px-2 py-1">
          {test ? "KIỂM TRA" : "ÔN TẬP"}{a.className ? ` · ${classLabel(a.className).toUpperCase()}` : ""}
        </span>
        <h1 className="m-0 text-[22px] font-extrabold">{a.examTitle}</h1>
        <span className="text-[13px] text-side-sub">
          Thầy giao ngày {formatDayMonth(a.opensAt)}{a.dueAt ? ` · Hạn nộp ${formatDayMonthTime(a.dueAt)}` : ""}
        </span>
      </header>
      <div className="flex-1 overflow-auto p-4 flex flex-col gap-3.5 bg-bg">
        <div className="grid grid-cols-3 gap-2">
          <div className={TILE}><span className="text-xl font-extrabold text-navy">{a.questionCount}</span><span className="text-xs text-muted">câu hỏi</span></div>
          <div className={TILE}>
            <span className="text-xl font-extrabold text-navy">{test && a.durationMinutes != null ? `${a.durationMinutes}′` : "∞"}</span>
            <span className="text-xs text-muted">{test && a.durationMinutes != null ? "thời gian" : "không giới hạn"}</span>
          </div>
          <div className={TILE}>
            <span className="text-xl font-extrabold text-navy">{a.attemptsUsed}/{a.maxAttempts ?? "∞"}</span>
            <span className="text-xs text-muted">lượt đã làm</span>
          </div>
        </div>
        <section className="bg-white rounded-xl p-4 flex flex-col gap-3">
          <h2 className="m-0 text-[15px] text-navy">Lưu ý khi làm bài</h2>
          <ul className="m-0 p-0 list-none flex flex-col gap-2.5 text-sm leading-normal">
            {notes(a).map((n, i) => (
              <li key={i} className="flex gap-2.5">{TICK}<span>{n}</span></li>
            ))}
          </ul>
        </section>
        {(a.topics.length > 0 || a.description) && (
          <section className="bg-white rounded-xl p-4 flex flex-col gap-2.5">
            <h2 className="m-0 text-[15px] text-navy">Nội dung</h2>
            {a.description && <p className="m-0 text-sm text-ink-2">{a.description}</p>}
            {a.topics.length > 0 && (
              <div className="flex gap-1.5 flex-wrap text-xs">
                {a.topics.map((t) => (
                  <span key={t} className="bg-tab text-navy-2 rounded-md px-[9px] py-[5px]">{t}</span>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
      <div className="px-4 pt-3 pb-5 bg-white border-t border-line flex flex-col gap-2">
        {a.best && (
          <Link to={`/attempts/${a.best.attemptId}/result`} className="text-sm font-semibold text-blue text-center min-h-11 flex items-center justify-center">
            Kết quả tốt nhất: {formatScore(a.best.score)}/{formatScore(a.best.maxScore)} · Xem lại ›
          </Link>
        )}
        {a.pendingReview && (
          <p role="status" className="m-0 text-[13px] text-warn-ink bg-warn-bg rounded-lg px-3 py-2 text-center">
            Có bài đang chờ thầy chấm. Điểm hiện khi thầy xác nhận.
          </p>
        )}
        {start.error && <p role="alert" className="m-0 text-[13px] text-bad text-center">{studentError(start.error)}</p>}
        {action}
      </div>
    </div>
  );
}
