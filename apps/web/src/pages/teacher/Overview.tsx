import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { AssignmentSummary, GuestLinkSummary, TeacherOverview } from "@ttc/core";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { useMe } from "../../lib/auth";
import { classLabel, formatDayMonth, formatLongDate, formatScore } from "../../lib/format";
import { formatAvg10, teacherError } from "../../lib/teacher-errors";

export const OVERVIEW_KEY = ["teacher-overview"] as const;

/** "Thầy Long" -> "Chào thầy Long" như design: danh xưng đầu tên viết thường giữa câu. */
export function greeting(displayName: string | undefined): string {
  if (!displayName) return "Chào thầy";
  return `Chào ${displayName.replace(/^(Thầy|Cô)(?=\s)/u, (t) => t.toLowerCase())}`;
}

const CARD = "bg-white rounded-xl p-4 flex flex-col gap-1";

function Stat({ label, value, sub, subClass = "text-muted font-normal" }: { label: string; value: string; sub?: string; subClass?: string }) {
  return (
    <div className={CARD}>
      <span className="text-[13px] text-muted">{label}</span>
      <span className="text-[28px] font-extrabold text-navy">{value}</span>
      {sub && <span className={`text-xs ${subClass}`}>{sub}</span>}
    </div>
  );
}

function Todo({ n, text, action, to, tone }: { n: number; text: string; action: string; to: string; tone: "warn" | "info" }) {
  return (
    <Link to={to} className="flex items-center gap-3 py-3 border-b border-line-soft last:border-b-0 text-ink hover:text-ink">
      <span
        className={`w-8 h-8 rounded-lg font-extrabold flex items-center justify-center ${tone === "warn" ? "bg-warn-bg text-warn-ink" : "bg-tab text-navy-2"}`}
      >
        {n}
      </span>
      <span className="flex-1 text-sm">{text}</span>
      <span className="text-blue font-semibold text-[13px]">{action} ›</span>
    </Link>
  );
}

function OpenAssignment({ a }: { a: AssignmentSummary }) {
  const practice = a.mode === "practice";
  const pct = a.targeted > 0 ? Math.min(100, Math.round((a.submitted / a.targeted) * 100)) : 0;
  const title = practice ? a.examTitle : `${a.examTitle} — ${a.targetsLabel}`;
  const detail = practice
    ? `${a.submitted}/${a.targeted} đã hoàn thành`
    : `${a.submitted}/${a.targeted} đã nộp${a.avgScore != null ? ` · TB ${formatScore(a.avgScore)}/${formatScore(a.maxScore)}` : ""}`;
  return (
    <Link to={`/teacher/scores?assignment=${a.id}`} className="flex flex-col gap-1.5 text-ink hover:text-ink">
      <div className="flex justify-between gap-3 text-sm">
        <b>{title}</b>
        <span className="text-muted whitespace-nowrap">{a.dueAt ? `hạn ${formatDayMonth(a.dueAt)}` : "không hạn"}</span>
      </div>
      <div className="h-2 bg-chip rounded">
        <div className={`h-full rounded ${practice ? "bg-ok" : "bg-blue"}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted">{detail}</span>
    </Link>
  );
}

function OpenGuestLink({ g }: { g: GuestLinkSummary }) {
  return (
    <Link to="/teacher/guest-links" className="flex flex-col gap-1.5 text-ink hover:text-ink">
      <div className="flex justify-between gap-3 text-sm">
        <b>{`Link khách: ${g.name}`}</b>
        <span className="text-muted whitespace-nowrap">{g.kind === "public" ? "công khai" : "mời 1 người"}</span>
      </div>
      <span className="text-xs text-muted">{`${g.openCount} lượt mở · ${g.attemptCount} khách làm bài · ${g.callbackCount} bấm nhận tư vấn`}</span>
    </Link>
  );
}

const icon = (d: string) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

function QuickLink({ to, title, sub, children }: { to: string; title: string; sub: string; children: ReactNode }) {
  return (
    <Link to={to} className="flex items-center gap-3.5 bg-white rounded-xl p-3.5 min-h-16 shadow-[0_1px_2px_rgba(7,59,82,0.08)] text-ink no-underline">
      <span className="flex-none w-11 h-11 rounded-[10px] bg-navy text-white flex items-center justify-center">{children}</span>
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="text-base font-bold text-navy">{title}</span>
        <span className="text-xs text-muted">{sub}</span>
      </span>
      <span className="text-blue font-bold" aria-hidden="true">›</span>
    </Link>
  );
}

/** Phone shortcuts to the three daily tasks (design GvTongQuanDienThoai). */
function QuickLinks({ o }: { o: TeacherOverview }) {
  const drafts = o.todos.flaggedExams;
  return (
    <nav aria-label="Lối tắt" className="md:hidden flex flex-col gap-2.5">
      <QuickLink to="/teacher/exams" title="Quản lý đề" sub={drafts > 0 ? `${drafts} đề nháp cần kiểm tra` : "Đề thi, nhập đề, ngân hàng"}>
        {icon("M6 3h9l4 4v14H6zM14 3v5h5")}
      </QuickLink>
      <QuickLink to="/teacher/assign" title="Giao đề" sub="Chọn lớp, đặt hạn">
        {icon("M22 2L11 13M22 2l-7 20-4-9-9-4z")}
      </QuickLink>
      <QuickLink to="/teacher/scores" title="Xem kết quả" sub={`${o.submissions7d} bài nộp trong 7 ngày`}>
        {icon("M4 20V10M10 20V4M16 20v-7M22 20H2")}
      </QuickLink>
    </nav>
  );
}

/** Tổng quan giáo viên (GvTongQuan.dc.html). */
export default function Overview() {
  const me = useMe();
  const q = useQuery({ queryKey: OVERVIEW_KEY, queryFn: () => api<TeacherOverview>("/teacher/overview") });
  const o = q.data;
  const delta = o ? o.submissions7d - o.submissionsPrev7d : 0;
  const t = o?.todos;
  const [statsOpen, setStatsOpen] = useState(false);

  return (
    <>
      <div className="sr-only md:not-sr-only md:flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">{greeting(me.data?.user.displayName)}</h1>
        <span className="text-sm text-muted">{formatLongDate()}</span>
      </div>

      {q.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {q.isError && <ErrorBox>Không tải được tổng quan. {teacherError(q.error)}</ErrorBox>}

      {o && t && (
        <>
          <QuickLinks o={o} />

          {/* order-1: on phones the stats go below the to-do list */}
          <section aria-label="Thống kê" className="order-1 md:order-none">
            <button
              type="button"
              aria-expanded={statsOpen}
              aria-controls="overview-stats"
              onClick={() => setStatsOpen((v) => !v)}
              className={`md:hidden w-full min-h-12 px-3.5 bg-white rounded-xl border-none flex justify-between items-center text-[15px] font-bold text-navy ${statsOpen ? "mb-2.5" : ""}`}
            >
              Thống kê<span aria-hidden="true">{statsOpen ? "▾" : "▸"}</span>
            </button>
            <div id="overview-stats" className={`${statsOpen ? "grid" : "hidden"} md:grid gap-3.5 grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]`}>
              <Stat label="Học sinh" value={String(o.students)} sub={`${o.openClasses} lớp đang mở`} />
              <Stat
                label="Bài nộp 7 ngày"
                value={String(o.submissions7d)}
                sub={`${delta >= 0 ? "+" : "−"}${Math.abs(delta)} so với tuần trước`}
                subClass={`font-semibold ${delta >= 0 ? "text-ok" : "text-bad"}`}
              />
              <Stat label="Khách mới 7 ngày" value={String(o.guests.new7d)} sub={`${o.guests.uncontacted} chưa liên hệ`} />
              {o.topClass && (
                <Stat label={`Điểm TB ${classLabel(o.topClass.name) === o.topClass.name ? "" : "lớp "}${o.topClass.name}`} value={formatAvg10(o.topClass.avg10)} sub="trên thang 10" />
              )}
            </div>
          </section>

          <div className="flex gap-5 flex-wrap items-start">
            <section className="flex-[1_1_340px] bg-white rounded-xl p-[18px] flex flex-col gap-1">
              <h2 className="m-0 mb-2 text-base text-navy">Việc cần làm</h2>
              {t.pendingMembers > 0 && (
                <Todo
                  n={t.pendingMembers}
                  text="Học sinh chờ duyệt"
                  action="Duyệt"
                  to={t.pendingClassId ? `/teacher/classes/${t.pendingClassId}` : "/teacher/classes"}
                  tone="warn"
                />
              )}
              {t.flaggedExams > 0 && (
                <Todo n={t.flaggedExams} text={`Đề nháp có ${t.flaggedQuestions} câu cần kiểm tra`} action="Xem" to="/teacher/exams" tone="warn" />
              )}
              {t.resetRequests > 0 && (
                <Todo n={t.resetRequests} text="Yêu cầu đặt lại mật khẩu" action="Xử lý" to="/teacher/classes" tone="info" />
              )}
              {t.pendingEssays > 0 && (
                <Todo n={t.pendingEssays} text="bài tự luận chờ chấm" action="Chấm" to="/teacher/grading" tone="warn" />
              )}
              {o.guests.uncontacted > 0 && (
                <Todo n={o.guests.uncontacted} text="Khách chưa được liên hệ" action="Gọi" to="/teacher/guests" tone="info" />
              )}
              {t.pendingMembers + t.flaggedExams + t.resetRequests + t.pendingEssays + o.guests.uncontacted === 0 && (
                <span className="text-sm text-muted py-3">Không có việc cần làm.</span>
              )}
            </section>
            <section className="flex-[1_1_340px] bg-white rounded-xl p-[18px] flex flex-col gap-3.5">
              <div className="flex justify-between items-baseline">
                <h2 className="m-0 text-base text-navy">Bài giao đang mở</h2>
                <Link to="/teacher/assign" className="text-[13px] font-semibold">
                  + Giao đề
                </Link>
              </div>
              {o.openAssignments.length + o.openGuestLinks.length === 0 && <span className="text-sm text-muted">Chưa có bài giao nào đang mở.</span>}
              {o.openAssignments.map((a) => (
                <OpenAssignment key={a.id} a={a} />
              ))}
              {o.openGuestLinks.map((g) => (
                <OpenGuestLink key={g.id} g={g} />
              ))}
            </section>
          </div>
        </>
      )}
    </>
  );
}
