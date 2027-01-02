import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import type { AssignmentMode, AssignmentSummary, ClassSummary, Reveal } from "@ttc/core";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { ExposedDialog, exposedReason } from "../../components/teacher/ExposedDialog";
import { api } from "../../lib/api";
import { useTeacherSettings } from "./Settings";
import { formatDayMonthHm } from "../../lib/format";
import { teacherError } from "../../lib/teacher-errors";
import type { ExamDetail, ExamListItem } from "../../lib/types";

type StudentHit = { userId: string; name: string; username: string; classNames: string[] };
type Chip = { kind: "class"; id: string; label: string; count: number; name: string } | { kind: "student"; id: string; label: string; classNames: string[] };

const INPUT = "h-[42px] border border-border rounded-lg px-2.5 text-sm font-normal bg-white";
const LABEL = "flex flex-col gap-1.5 text-[13px] font-semibold";

/** Giờ địa phương của trình duyệt, định dạng cho datetime-local. */
function localInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const toIso = (v: string) => new Date(v).toISOString();

/** Giao đề (GvGiaoDe.dc.html). */
export default function Assign() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [examId, setExamId] = useState(params.get("exam") ?? "");
  const [examFilter, setExamFilter] = useState("");
  const [chips, setChips] = useState<Chip[]>([]);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<AssignmentMode>("test");
  const [duration, setDuration] = useState<string | null>(null);
  const [opensAt, setOpensAt] = useState(() => localInput(new Date()));
  const [dueAt, setDueAt] = useState("");
  const [maxAttempts, setMaxAttempts] = useState("1");
  // Mặc định lấy từ Cài đặt; người dùng đã chạm vào ô nào thì giữ lựa chọn của họ.
  const defaults = useTeacherSettings().data?.defaults;
  const [shuffleQuestionsTouched, setShuffleQuestions] = useState<boolean | null>(null);
  const [shuffleChoicesTouched, setShuffleChoices] = useState<boolean | null>(null);
  const [revealTouched, setReveal] = useState<Reveal | null>(null);
  const shuffleQuestions = shuffleQuestionsTouched ?? defaults?.shuffle ?? true;
  const shuffleChoices = shuffleChoicesTouched ?? defaults?.shuffleChoices ?? true;
  const reveal: Reveal = revealTouched ?? (defaults?.revealAfterDue ? "after_due" : "after_submit");

  const exams = useQuery({ queryKey: ["exams"], queryFn: () => api<{ items: ExamListItem[] }>("/exams") });
  const classes = useQuery({ queryKey: ["classes"], queryFn: () => api<ClassSummary[]>("/classes") });
  const published = (exams.data?.items ?? []).filter((e) => e.status === "published");
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
  const examNeedle = norm(examFilter.trim());
  const filteredExams = examNeedle
    ? published.filter((e) => e.id === examId || norm(e.title).includes(examNeedle) || norm(e.code).includes(examNeedle))
    : published;

  useEffect(() => {
    if (!examId && published[0]) setExamId(published[0].id);
  }, [examId, published]);

  const detail = useQuery({
    queryKey: ["exam", examId],
    enabled: !!examId,
    queryFn: () => api<ExamDetail>(`/exams/${examId}`),
  });
  const defaultDuration = detail.data?.exam.durationMinutes;
  const durationShown = duration ?? (defaultDuration != null ? String(defaultDuration) : "");

  const needle = q.trim();
  const found = useQuery({
    queryKey: ["students-search", needle],
    enabled: needle.length > 0,
    queryFn: () => api<StudentHit[]>(`/students?q=${encodeURIComponent(needle)}`),
  });
  const classHits = (classes.data ?? []).filter(
    (c) => !c.archivedAt && !chips.some((x) => x.kind === "class" && x.id === c.id) && (norm(c.name).includes(norm(needle)) || norm(c.code).includes(norm(needle))),
  );
  const studentHits = (found.data ?? []).filter((s) => !chips.some((x) => x.kind === "student" && x.id === s.userId));

  const classChips = chips.filter((c): c is Extract<Chip, { kind: "class" }> => c.kind === "class");
  const classNames = new Set(classChips.map((c) => c.name));
  // Học sinh lẻ chỉ tính thêm khi chưa thuộc lớp nào đã chọn (khớp theo tên lớp).
  const extra = chips.filter((c) => c.kind === "student" && !c.classNames.some((n) => classNames.has(n))).length;
  const total = classChips.reduce((s, c) => s + c.count, 0) + extra;

  const dueIso = dueAt ? toIso(dueAt) : null;
  // Ôn tập luôn hiện đáp án ngay khi kiểm tra từng câu: quy tắc hiện đáp án không áp dụng.
  const effReveal: Reveal = mode === "practice" || (reveal === "after_due" && !dueAt) ? "after_submit" : reveal;

  const submit = useMutation({
    mutationFn: (force?: boolean) =>
      api<AssignmentSummary>("/assignments", {
        method: "POST",
        json: {
          ...(force ? { force: true } : {}),
          examId,
          mode,
          ...(mode === "test" && durationShown ? { durationMinutes: Number(durationShown) } : {}),
          opensAt: toIso(opensAt),
          dueAt: dueIso,
          maxAttempts: maxAttempts === "unlimited" ? null : Number(maxAttempts),
          shuffleQuestions,
          shuffleChoices,
          reveal: effReveal,
          targets: {
            classIds: chips.filter((c) => c.kind === "class").map((c) => c.id),
            studentIds: chips.filter((c) => c.kind === "student").map((c) => c.id),
          },
        },
      }),
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ["assignments"] });
      qc.invalidateQueries({ queryKey: ["teacher-overview"] });
      nav(`/teacher/scores?assignment=${a.id}`);
    },
  });

  const exposed = submit.isError ? exposedReason(submit.error) : null;
  const canSubmit = !!examId && chips.length > 0 && !!opensAt && !submit.isPending && (mode === "practice" || durationShown !== "");
  const dueText = dueAt ? formatDayMonthHm(dueIso) : "";
  const summaryMode =
    mode === "test" ? `Kiểm tra ${durationShown || "—"} phút, mở ${formatDayMonthHm(opensAt ? toIso(opensAt) : null)}` : "Ôn tập, không giới hạn giờ";
  const revealText =
    effReveal === "after_submit" ? "Lời giải mở ngay khi nộp bài" : effReveal === "after_due" ? `Lời giải mở sau ${dueText}` : "Chỉ hiện điểm, không hiện lời giải";

  const modeBtn = (m: AssignmentMode, title: string, sub: string, on: string, bg: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => setMode(m)}
      className="text-left px-3.5 py-3 rounded-[10px] border-2 flex flex-col gap-[3px]"
      style={{ borderColor: mode === m ? on : "#D5E0E6", background: mode === m ? bg : "#FFFFFF" }}
    >
      <b className="text-sm text-navy">{title}</b>
      <span className="text-xs text-muted">{sub}</span>
    </button>
  );

  return (
    <>
      <h1 className="m-0 text-[26px] text-navy">Giao đề</h1>
      <div className="flex gap-5 flex-wrap items-start">
        <form
          className="flex-[999_1_480px] min-w-0 bg-white rounded-[14px] p-[22px] flex flex-col gap-[18px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) submit.mutate(undefined);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="assign-exam-search" className="text-[13px] font-semibold">
              Tìm nhanh đề
            </label>
            <input
              id="assign-exam-search"
              type="search"
              aria-label="Tìm nhanh đề"
              placeholder="Gõ mã đề, khối, dạng, mức A/B/C…"
              value={examFilter}
              onChange={(e) => setExamFilter(e.target.value)}
              className={`${INPUT} h-11 text-sm w-full min-w-0`}
            />
            <label className={LABEL}>
              Đề
              <select value={examId} onChange={(e) => { setExamId(e.target.value); setDuration(null); }} className={`${INPUT} h-11 text-sm w-full min-w-0 max-w-full`}>
                {filteredExams.map((e) => (
                  <option key={e.id} value={e.id}>{`${e.title} — ${e.code} (${e.questionCount} câu)`}</option>
                ))}
              </select>
            </label>
            {examNeedle && filteredExams.length === 0 && (
              <span className="text-xs text-muted">Không có đề đã xuất bản nào khớp từ khoá.</span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold">Giao cho</span>
            <div className="flex gap-2 flex-wrap items-center min-h-11 border border-border rounded-lg px-2 py-1.5 box-border">
              {chips.map((c) => (
                <span key={`${c.kind}-${c.id}`} className="bg-[#E6EFF4] text-navy-2 rounded-md px-2.5 py-[5px] text-[13px] font-semibold inline-flex gap-1.5">
                  {c.label}
                  <button
                    type="button"
                    aria-label={`Bỏ ${c.kind === "class" ? c.name : c.label}`}
                    onClick={() => setChips((cs) => cs.filter((x) => x !== c))}
                    className="bg-transparent border-none p-0 text-navy-2 min-w-[18px]"
                  >
                    ✕
                  </button>
                </span>
              ))}
              <input
                aria-label="Thêm lớp hoặc học sinh"
                placeholder="Thêm lớp hoặc học sinh…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="border-none outline-none text-[13px] flex-1 min-w-[160px] min-h-8 bg-transparent"
              />
            </div>
            {needle && (classHits.length > 0 || studentHits.length > 0) && (
              <div className="border border-line rounded-lg bg-white flex flex-col overflow-hidden">
                {classHits.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => { setChips((cs) => [...cs, { kind: "class", id: c.id, name: c.name, count: c.studentCount, label: `${c.name} (${c.studentCount})` }]); setQ(""); }}
                    className="text-left min-h-11 px-3 bg-white border-none text-sm"
                  >
                    {`${c.name} (${c.studentCount})`}
                  </button>
                ))}
                {studentHits.map((s) => (
                  <button
                    key={s.userId}
                    type="button"
                    onClick={() => { setChips((cs) => [...cs, { kind: "student", id: s.userId, label: s.name, classNames: s.classNames }]); setQ(""); }}
                    className="text-left min-h-11 px-3 bg-white border-none text-sm"
                  >
                    {`${s.name} · ${s.username}${s.classNames.length ? ` · ${s.classNames.join(", ")}` : ""}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold">Chế độ</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {modeBtn("test", "Kiểm tra", "Tính giờ, tự nộp, xem điểm khi nộp", "#1F6FB2", "#EAF3FB")}
              {modeBtn("practice", "Ôn tập", "Kiểm tra đáp án ngay từng câu", "#1E6B45", "#EEF8F2")}
            </div>
          </div>

          <div className={`grid gap-3 grid-cols-1 ${mode === "test" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            {mode === "test" && (
              <label className={LABEL}>
                Thời gian (phút)
                <input type="number" min={1} value={durationShown} onChange={(e) => setDuration(e.target.value)} className={INPUT} />
              </label>
            )}
            <label className={LABEL}>
              Mở đề
              <input type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} className={INPUT} />
            </label>
            <label className={LABEL}>
              Hạn nộp
              <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className={INPUT} />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className={LABEL}>
              Số lần làm tối đa
              <select value={maxAttempts} onChange={(e) => setMaxAttempts(e.target.value)} className={`${INPUT} w-full min-w-0 max-w-full`}>
                <option value="1">1 lần</option>
                <option value="2">2 lần</option>
                <option value="unlimited">Không giới hạn</option>
              </select>
            </label>
            <div className="flex flex-col gap-2.5 justify-end text-sm">
              <label className="flex gap-2.5 items-center min-h-6">
                <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} className="w-[18px] h-[18px]" />
                Trộn thứ tự câu
              </label>
              <label className="flex gap-2.5 items-center min-h-6">
                <input type="checkbox" checked={shuffleChoices} onChange={(e) => setShuffleChoices(e.target.checked)} className="w-[18px] h-[18px]" />
                Trộn phương án A–D
              </label>
            </div>
          </div>

          {mode === "practice" ? (
            <p className="m-0 text-[13px] text-muted">Ôn tập: đáp án hiện ngay khi học sinh kiểm tra từng câu.</p>
          ) : (
          <fieldset className="border-none m-0 p-0 flex flex-col gap-2 text-sm">
            <legend className="text-[13px] font-semibold pb-1.5 px-0">Hiện đáp án và lời giải</legend>
            {(
              [
                ["after_submit", "Ngay khi nộp bài"],
                ["after_due", "Sau hạn nộp (tránh lộ đề cho bạn chưa làm)"],
                ["never", "Chỉ hiện điểm, không hiện đáp án"],
              ] as const
            ).map(([v, label]) => (
              <label key={v} className={`flex gap-2.5 items-center min-h-6 ${v === "after_due" && !dueAt ? "text-muted" : ""}`}>
                <input
                  type="radio"
                  name="reveal"
                  checked={effReveal === v}
                  disabled={v === "after_due" && !dueAt}
                  onChange={() => setReveal(v)}
                  className="w-[18px] h-[18px]"
                />
                {label}
              </label>
            ))}
          </fieldset>
          )}
        </form>

        <aside className="flex-[1_1_260px] max-w-[320px] flex flex-col gap-3">
          <section className="bg-white rounded-[14px] p-[18px] flex flex-col gap-2.5 text-sm">
            <h2 className="m-0 text-[15px] text-navy">Tóm tắt</h2>
            <span>{`${total} học sinh sẽ nhận đề`}</span>
            <span>{summaryMode}</span>
            {mode === "test" && <span>{revealText}</span>}
            <span className="text-muted text-[13px]">Học sinh thấy đề trong mục “Đề được giao” khi đến giờ mở.</span>
            {submit.isError && !exposed && <ErrorBox>{teacherError(submit.error)}</ErrorBox>}
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => submit.mutate(undefined)}
              className="flex items-center justify-center min-h-[46px] rounded-[10px] bg-blue text-white text-[15px] font-bold mt-1.5 border-none disabled:opacity-60"
            >
              Giao đề
            </button>
          </section>
        </aside>
      </div>
      {exposed && <ExposedDialog reason={exposed} onCancel={() => submit.reset()} onConfirm={() => submit.mutate(true)} />}
    </>
  );
}
