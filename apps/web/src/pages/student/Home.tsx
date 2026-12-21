import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { tagKey } from "@ttc/core";
import { useQuery } from "@tanstack/react-query";
import type { StudentAssignment } from "@ttc/core";
import { api } from "../../lib/api";
import { useMe } from "../../lib/auth";
import { classLabel, formatDayMonth, formatDayMonthTime, formatScore, initials } from "../../lib/format";
import { studentError } from "../../lib/student-errors";
import { useIsDesktop } from "../../lib/useMediaQuery";

type Filter = "all" | "todo" | "done";

function greeting(now: Date): string {
  const h = Number(now.toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh", hour: "numeric", hour12: false })) % 24;
  return h < 11 ? "Chào buổi sáng," : h < 13 ? "Chào buổi trưa," : h < 18 ? "Chào buổi chiều," : "Chào buổi tối,";
}

export { initials };

/** Đã nộp ít nhất một lượt, không còn lượt đang làm: API vẫn để `not_started` khi còn lượt làm lại. */
const retakeable = (a: StudentAssignment) => a.state === "not_started" && !!a.best;

function metaLine(a: StudentAssignment): string {
  if ((a.state === "done" || retakeable(a)) && a.best) return `Nộp ${formatDayMonth(a.best.submittedAt)} · ${a.best.durationMinutes} phút`;
  const parts = [`${a.questionCount} câu`];
  if (a.mode === "practice" || a.durationMinutes == null) parts.push("không giới hạn giờ");
  else parts.push(`${a.durationMinutes} phút`);
  if (a.mode === "test" && a.dueAt) parts.push(`Hạn ${formatDayMonthTime(a.dueAt)}`);
  return parts.join(" · ");
}

function statusLine(a: StudentAssignment): { text: string; cls: string } {
  if (a.pendingReview && !a.best) return { text: "Chờ thầy chấm", cls: "text-warn-ink" };
  if (a.state === "done" && a.best) return { text: `Đã xong · ${formatScore(a.best.score)}/${formatScore(a.best.maxScore)} điểm · Xem lại ›`, cls: "text-ok" };
  if (retakeable(a) && a.best)
    return { text: `Đã làm ${a.attemptsUsed} lượt · tốt nhất ${formatScore(a.best.score)}/${formatScore(a.best.maxScore)} · Làm lại ›`, cls: "text-ok" };
  if (a.state === "in_progress") {
    const n = a.current?.answered ?? 0;
    return { text: `${n}/${a.questionCount} câu · ${a.mode === "practice" ? "Ôn tiếp" : "Làm tiếp"} ›`, cls: "text-blue" };
  }
  if (a.state === "closed") return { text: "Đã đóng", cls: "text-muted" };
  return { text: "Chưa làm · Bắt đầu ›", cls: "text-blue" };
}

function Card({ a }: { a: StudentAssignment }) {
  const st = statusLine(a);
  const to = a.state === "done" && a.best ? `/attempts/${a.best.attemptId}/result` : `/assignments/${a.id}`;
  const test = a.mode === "test";
  return (
    <li className="list-none">
      <Link to={to} className="bg-white rounded-xl p-3.5 flex flex-col gap-2 shadow-[0_1px_2px_rgba(7,59,82,0.08)] text-ink no-underline">
        <div className="flex justify-between items-center gap-2">
          <span className="text-[15px] font-semibold">{a.examTitle}</span>
          <span className={`text-[11px] font-bold rounded-md px-2 py-[3px] ${test ? "text-navy-2 bg-tab" : "text-ok bg-ok-bg"}`}>{test ? "KIỂM TRA" : "ÔN TẬP"}</span>
        </div>
        <span className="text-[13px] text-muted">{metaLine(a)}</span>
        <span className={`text-[13px] font-semibold ${st.cls}`}>{st.text}</span>
      </Link>
    </li>
  );
}

const PILL = "min-h-9 px-3.5 rounded-full text-[13px] border";
const pill = (on: boolean) => `${PILL} ${on ? "bg-navy text-white font-semibold border-navy" : "bg-white text-ink border-border"}`;

export default function Home() {
  const me = useMe();
  const desktop = useIsDesktop();
  const q = useQuery({ queryKey: ["me", "assignments"], queryFn: () => api<StudentAssignment[]>("/me/assignments") });
  const [filter, setFilter] = useState<Filter>("all");
  const [params] = useSearchParams();
  const [tagChoice, setTag] = useState<string | null>(null);

  const name = me.data?.user.displayName ?? "";
  const all = q.data ?? [];
  const resume = all.find((a) => a.mode === "test" && a.state === "in_progress" && a.current);
  // Chuyên đề lọc được: nhãn của đề và của từng câu, gộp theo tagKey (giữ nhãn gặp đầu tiên).
  const tagsOf = (a: StudentAssignment) => [...a.tags, ...a.topics];
  const byKey = new Map<string, string>();
  for (const t of all.flatMap(tagsOf)) if (!byKey.has(tagKey(t))) byKey.set(tagKey(t), t);
  const tags = [...byKey.values()].sort((x, y) => x.localeCompare(y, "vi"));
  // `?tag=` đặt sẵn bộ lọc Chuyên đề; nhãn không có trong danh sách thì bỏ qua.
  const wanted = params.get("tag") ?? "";
  const fromUrl = wanted ? (byKey.get(tagKey(wanted)) ?? "") : "";
  const tag = tagChoice ?? fromUrl;
  const classNames = [...new Set(all.map((a) => a.className).filter((c): c is string => !!c))];
  const shown = all.filter(
    (a) =>
      (filter === "all" || (filter === "done" ? a.state === "done" || retakeable(a) : a.state === "in_progress" || (a.state === "not_started" && !a.best))) &&
      (!tag || tagsOf(a).some((t) => tagKey(t) === tagKey(tag))),
  );

  let banner = null;
  if (resume?.current) {
    const left = resume.current.deadlineAt ? Math.max(0, Math.ceil((new Date(resume.current.deadlineAt).getTime() - Date.now()) / 60_000)) : null;
    const pct = resume.questionCount ? Math.round((resume.current.answered / resume.questionCount) * 100) : 0;
    banner = (
      <Link to={`/attempts/${resume.current.attemptId}`} className="flex flex-col gap-2.5 bg-navy text-white rounded-[14px] p-4 no-underline">
        <span className="text-xs text-side-sub font-semibold">ĐANG LÀM DỞ{left != null ? ` · còn ${left} phút` : ""}</span>
        <span className="text-[17px] font-bold">{resume.examTitle}</span>
        <div className="flex items-center gap-2.5 text-xs text-side-sub">
          <div className="flex-1 h-1.5 bg-navy-2 rounded-[3px] overflow-hidden">
            <div className="h-full bg-[#6fb3e0]" style={{ width: `${pct}%` }} />
          </div>
          {resume.current.answered}/{resume.questionCount} câu
        </div>
        <span className="self-start bg-white text-navy rounded-lg px-4 py-2.5 text-sm font-bold">Làm tiếp</span>
      </Link>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 lg:w-full lg:mx-auto lg:max-w-[900px]">
      {!desktop && (
        <header className="bg-white px-4 py-3.5 flex items-center gap-3 border-b border-line">
          <img src="/logo-ttc.png" alt="Toán Thực Chiến" className="w-10 h-10 object-contain" />
          <div className="flex-1 flex flex-col gap-px">
            <span className="text-xs text-muted">{greeting(new Date())}</span>
            <span className="text-base font-bold text-navy">{name}</span>
          </div>
          <Link to="/me" aria-label="Tài khoản" className="w-11 h-11 rounded-full bg-tab text-navy font-bold text-[15px] flex items-center justify-center no-underline">
            {initials(name)}
          </Link>
        </header>
      )}
      <div className="flex-1 overflow-auto p-4 flex flex-col gap-4 bg-bg">
        {banner}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between">
            <h1 className="m-0 text-[17px] lg:text-2xl text-navy">Đề được giao</h1>
            {classNames.length === 1 && <span className="text-xs text-muted">{classLabel(classNames[0]!)}</span>}
          </div>
          <div className="flex gap-2 flex-wrap">
            <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")} className={pill(filter === "all")}>Tất cả</button>
            <button type="button" aria-pressed={filter === "todo"} onClick={() => setFilter("todo")} className={pill(filter === "todo")}>Chưa làm</button>
            <button type="button" aria-pressed={filter === "done"} onClick={() => setFilter("done")} className={pill(filter === "done")}>Đã xong</button>
            {tags.length > 0 && (
              <label className="relative min-w-0 max-w-full">
                <span className="sr-only">Chuyên đề</span>
                <select value={tag} onChange={(e) => setTag(e.target.value)} className={`${pill(!!tag)} appearance-none pr-3.5 max-w-full`} aria-label="Chuyên đề">
                  <option value="">Chuyên đề ▾</option>
                  {tags.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
        {q.isPending ? (
          <p className="text-sm text-muted text-center m-0">Đang tải…</p>
        ) : q.error ? (
          <div role="alert" className="text-sm text-bad text-center flex flex-col gap-2 items-center">
            {studentError(q.error)}
            <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">Thử lại</button>
          </div>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted text-center m-0">{all.length === 0 ? "Chưa có đề nào được giao." : "Không có đề phù hợp."}</p>
        ) : (
          <ul aria-label="Đề được giao" className="flex flex-col gap-2.5 m-0 p-0">
            {shown.map((a) => (
              <Card key={a.id} a={a} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
