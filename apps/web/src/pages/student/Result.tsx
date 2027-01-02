import { Fragment, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { sectionDisplayNumbers, stripLeadingQuestionLabel, type ResultQuestion, type ResultView } from "@ttc/core";
import { RichContent } from "../../components/RichContent";
import { EssayResult } from "../../components/student/EssayResult";
import { SectionBreak } from "../../components/student/SectionBreak";
import { api, ApiError } from "../../lib/api";
import { hasAnswer } from "../../lib/attempt-state";
import { formatDayMonthTime, formatScore, itemSection, tfPartialLabel } from "../../lib/format";
import { studentError } from "../../lib/student-errors";

const LETTERS = ["A", "B", "C", "D"] as const;
const STATEMENT = ["a", "b", "c", "d"] as const;
const TYPE_LABEL = { mcq: "Trắc nghiệm", true_false: "Đúng / Sai", short_answer: "Trả lời ngắn", essay: "Tự luận" } as const;

type Status = "correct" | "partial" | "wrong" | "blank";
const statusOf = (q: ResultQuestion): Status =>
  q.type === "essay"
    ? !hasAnswer(q.response) && !(q.essay?.images.length ?? 0) ? "blank" : q.correct ? "correct" : q.points > 0 ? "partial" : "wrong"
    : !hasAnswer(q.response) ? "blank" : q.correct ? "correct" : (q.tfCorrect ?? 0) > 0 ? "partial" : "wrong";
/** Chữ trạng thái đầy đủ; cụm đúng/sai đúng 1–3 ý kèm số ý và điểm. */
const statusText = (q: ResultQuestion): string => {
  const s = statusOf(q);
  return s === "partial" && q.tfCorrect ? tfPartialLabel(q.tfCorrect, q.points) : STATUS_LABEL[s];
};
const STATUS_LABEL: Record<Status, string> = { correct: "Đúng", partial: "Một phần", wrong: "Sai", blank: "Bỏ trống" };
const STATUS_COLOR: Record<Status, string> = { correct: "text-ok", partial: "text-warn-ink", wrong: "text-bad", blank: "text-muted" };
const CELL: Record<Status, string> = {
  correct: "bg-ok-bg text-ok py-[5px]",
  partial: "bg-warn-bg text-warn-ink py-[5px]",
  wrong: "bg-bad-bg text-bad py-[5px]",
  blank: "border border-border text-muted py-1",
};

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{children}</div>;
}

function tfText(v: boolean | null | undefined): string {
  return v === true ? "Đúng" : v === false ? "Sai" : "Bỏ trống";
}

const ROW = "flex justify-between gap-2 rounded-lg px-2.5 py-2 border-[1.5px]";
const PICK_OK = "border-ok bg-ok-soft";
const PICK_BAD = "border-[#C2552F] bg-[#FDF1ED]";
const NEUTRAL = "border-line bg-white";

function EssayReview({ q, awaiting }: { q: ResultQuestion; awaiting: boolean }) {
  return (
    <div className="border-t border-line-soft pt-2.5 flex flex-col gap-2.5">
      <span className="text-[13px] font-bold">
        Câu {q.position} · Tự luận{q.maxPoints != null ? ` · ${formatScore(q.maxPoints)} điểm` : ""}
      </span>
      <div className="text-[13px] leading-[1.55]">
        <RichContent blocks={q.content} />
      </div>
      {q.essay && <EssayResult essay={q.essay} awaiting={awaiting} />}
    </div>
  );
}

function Review({ q, displayNo, full }: { q: ResultQuestion; displayNo: number; full: boolean }) {
  const [open, setOpen] = useState(false);
  const s = statusOf(q);
  if (q.type === "essay") return <EssayReview q={q} awaiting={false} />;
  const hasSolution = full && ((q.solution && q.solution.length > 0) || !!q.videoUrl);
  return (
    <div className="border-t border-line-soft pt-2.5 flex flex-col gap-2">
      <span className="text-[13px] font-bold">
        Câu {displayNo} · <span className={STATUS_COLOR[s]}>{statusText(q)}</span>
      </span>
      <div className="text-[13px] leading-[1.55]">
        <RichContent blocks={stripLeadingQuestionLabel(q.content)} />
      </div>
      <div className="flex flex-col gap-1.5 text-[13px]">
        {q.type === "mcq" &&
          (q.choices ?? []).map((c, i) => {
            const picked = !!q.response && "choice" in q.response && q.response.choice === c.key;
            const right = full && q.answer === c.key;
            if (!picked && !right) {
              return (
                <div key={c.key} className={`${ROW} ${NEUTRAL}`}>
                  <span className="flex gap-1">
                    <b>{LETTERS[i]}.</b>
                    <RichContent blocks={c.content} />
                  </span>
                </div>
              );
            }
            return (
              <div key={c.key} className={`${ROW} ${right ? PICK_OK : PICK_BAD}`}>
                <span className="flex gap-1">
                  <b>{LETTERS[i]}.</b>
                  <RichContent blocks={c.content} />
                </span>
                <span className={`font-semibold ${right ? "text-ok" : "text-bad"}`}>{right ? "Đáp án đúng" : "Bạn chọn"}</span>
              </div>
            );
          })}
        {q.type === "true_false" &&
          (q.statements ?? []).map((st, i) => {
            const mine = q.response && "tf" in q.response ? q.response.tf[i] : null;
            const right = full && Array.isArray(q.answer) ? q.answer[i] : undefined;
            const ok = right !== undefined && mine === right;
            return (
              <div key={i} className={`${ROW} ${right === undefined ? NEUTRAL : ok ? PICK_OK : PICK_BAD}`}>
                <span className="flex gap-1">
                  <b>{STATEMENT[i]})</b>
                  <RichContent blocks={st} />
                </span>
                <span className="text-right font-semibold flex-none">
                  <span className={ok ? "text-ok" : "text-bad"}>Bạn chọn: {tfText(mine)}</span>
                  {right !== undefined && <span className="block text-ok">Đáp án đúng: {tfText(right)}</span>}
                </span>
              </div>
            );
          })}
        {q.type === "short_answer" && (
          <>
            <div className={`${ROW} ${full ? (s === "correct" ? PICK_OK : PICK_BAD) : NEUTRAL}`}>
              <span>{q.response && "text" in q.response && q.response.text ? q.response.text : "(bỏ trống)"}</span>
              <span className={`font-semibold ${s === "correct" ? "text-ok" : "text-bad"}`}>Bạn chọn</span>
            </div>
            {full && s !== "correct" && q.answer !== undefined && (
              <div className={`${ROW} ${PICK_OK}`}>
                <span>{String(q.answer)}</span>
                <span className="font-semibold text-ok">Đáp án đúng</span>
              </div>
            )}
          </>
        )}
      </div>
      {hasSolution && (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="self-start bg-transparent border-none p-0 min-h-11 text-[13px] font-semibold text-blue"
          >
            {open ? "Ẩn lời giải ‹" : "Xem lời giải chi tiết ›"}
          </button>
          {open && (
            <div className="text-[13px] leading-[1.65] flex flex-col gap-2">
              {q.solution && q.solution.length > 0 && <RichContent blocks={q.solution} />}
              {q.videoUrl && (
                <a href={q.videoUrl} target="_blank" rel="noopener noreferrer" className="font-semibold">
                  Xem video chữa bài
                </a>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Mục "Xem lại từng câu" (lưới số câu và chi tiết câu); dùng chung cho học sinh và khách. */
export function ReviewSection({ r }: { r: ResultView }) {
  const { questions } = r;
  if (r.reveal === "awaiting_review") {
    return (
      <section aria-label="Bài đã nộp" className="bg-white rounded-xl p-3.5 flex flex-col gap-3.5">
        {questions.map((q) => (
          <EssayReview key={q.number} q={q} awaiting />
        ))}
      </section>
    );
  }
  const displayNos = sectionDisplayNumbers(questions);
  const first = questions.find((q) => statusOf(q) === "wrong") ?? questions[0];
  const [sel, setSel] = useState<number | null>(first ? first.number : null);
  const curIdx = questions.findIndex((q) => q.number === sel);
  const cur = curIdx >= 0 ? questions[curIdx] : undefined;
  const cells = questions.map((q) => ({ section: itemSection(q) }));
  return r.reveal === "score_only" ? (
    <section className="bg-white rounded-xl p-3.5 text-[13px] text-muted">Thầy chỉ cho xem điểm ở bài này</section>
  ) : (
    <section className="bg-white rounded-xl p-3.5 flex flex-col gap-2.5">
      <div className="flex justify-between items-baseline">
        <h2 className="m-0 text-sm text-navy">Xem lại từng câu</h2>
        <span className="text-[11px] text-muted"><span className="text-ok">■</span> đúng <span className="text-warn-ink">■</span> một phần <span className="text-bad">■</span> sai □ trống</span>
      </div>
      <div aria-label="Lưới câu" className="grid grid-cols-10 gap-1 text-[11px] font-semibold text-center">
        {questions.map((q, i) => {
          const st = statusOf(q);
          const dNo = displayNos[i] ?? q.position;
          const cls = `rounded ${CELL[st]}`;
          const cell = r.reveal === "full" ? (
            <button
              type="button"
              aria-label={`Câu ${dNo}`}
              aria-pressed={sel === q.number}
              onClick={() => setSel(q.number)}
              className={`${cls} border-0 font-semibold text-[11px] ${st === "blank" ? "!border !border-border" : ""} ${
                sel === q.number ? "outline-2 outline-navy" : ""
              }`}
            >
              {dNo}
            </button>
          ) : (
            <span className={cls} aria-label={`Câu ${dNo}: ${statusText(q)}`}>
              {dNo}
            </span>
          );
          return (
            <Fragment key={q.number}>
              <SectionBreak cells={cells} index={i} />
              {cell}
            </Fragment>
          );
        })}
      </div>
      {r.reveal === "pending" && (
        <p className="m-0 text-[13px] text-warn-ink bg-warn-bg rounded-lg px-3 py-2">
          Đáp án và lời giải mở sau {formatDayMonthTime(r.revealAt)}
        </p>
      )}
      {r.reveal === "full" && cur && <Review key={cur.number} q={cur} displayNo={displayNos[curIdx] ?? cur.position} full />}
    </section>
  );
}

function ResultBody({ r, backTo, teacher }: { r: ResultView; backTo: string; teacher: boolean }) {
  const { attempt: a, summary: s } = r;
  const awaiting = a.status === "awaiting_review" || a.score == null;
  const minutes = Math.max(1, Math.round(a.durationSeconds / 60));
  return (
    <div className={`flex-1 flex flex-col bg-bg min-h-0 ${teacher ? "" : "lg:w-full lg:mx-auto lg:max-w-[900px]"}`}>
      <header className="bg-navy text-white px-4 pt-3.5 pb-[22px] flex flex-col gap-3.5">
        <div className="flex items-center gap-2.5">
          <Link to={backTo} aria-label="Quay lại" className="w-11 h-11 -ml-2.5 flex items-center justify-center text-white">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </Link>
          <span className="text-[15px] font-semibold">{a.examTitle}</span>
        </div>
        {teacher && <span className="text-[13px] text-[#B9D3E0]">{a.studentName}</span>}
        <div className="flex items-end justify-between">
          {awaiting ? (
            <div className="flex flex-col gap-2 min-w-0">
              <span className="self-start text-[11px] font-bold text-warn-ink bg-warn-bg rounded-md px-2 py-[3px] whitespace-nowrap">
                {teacher ? "CHỜ CHẤM" : "CHỜ THẦY CHẤM"}
              </span>
              <span className="text-sm text-[#B9D3E0]">
                {teacher ? "Còn câu tự luận chưa xác nhận điểm." : "Thầy chưa chấm xong. Điểm sẽ hiện khi thầy xác nhận."}
              </span>
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-[#B9D3E0]">{teacher ? "Điểm" : "Điểm của bạn"}</span>
              <span aria-label="Điểm" className="text-[44px] font-extrabold leading-none">
                {formatScore(a.score ?? 0)}
                <span className="text-xl font-semibold text-[#B9D3E0]"> / {formatScore(a.maxScore)}</span>
              </span>
            </div>
          )}
          <span className="text-xs text-[#B9D3E0] text-right">
            Làm trong {minutes} phút
            <br />
            Nộp {formatDayMonthTime(a.submittedAt)}
            {a.autoSubmitted ? " · tự nộp" : ""}
          </span>
        </div>
        {r.reveal !== "awaiting_review" && (
        <div className={`grid gap-2 ${s.partial ? "grid-cols-4" : "grid-cols-3"}`}>
          {(
            [
              ["Đúng", s.correct],
              ...(s.partial ? ([["Một phần", s.partial]] as const) : []),
              ["Sai", s.wrong],
              ["Bỏ trống", s.blank],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="bg-navy-2 rounded-[10px] px-2.5 py-2 flex flex-col">
              <span className="text-lg font-bold">{n}</span>
              <span className="text-[11px] text-[#B9D3E0]">{label}</span>
            </div>
          ))}
        </div>
        )}
      </header>

      <main className="flex-1 overflow-auto p-4 flex flex-col gap-3.5">
        {r.byTag.length > 0 && (
          <section className="bg-white rounded-xl p-3.5 flex flex-col gap-2.5">
            <h2 className="m-0 text-sm text-navy">Theo chuyên đề</h2>
            {r.byTag.map((t) => {
              const pct = t.total ? Math.round((t.correct / t.total) * 100) : 0;
              const weak = pct < 60;
              return (
                <div key={t.tag} className="flex flex-col gap-1">
                  <div className="flex justify-between text-[13px]">
                    <span>{t.tag}</span>
                    <span className={`font-semibold ${weak ? "text-bad" : ""}`}>
                      {formatScore(t.correct)}/{t.total}
                    </span>
                  </div>
                  <div className="h-2 bg-chip rounded">
                    <div className="h-full rounded" style={{ width: `${pct}%`, background: weak ? "#C2552F" : "#1E6B45" }} />
                  </div>
                </div>
              );
            })}
          </section>
        )}

        <ReviewSection r={r} />
      </main>
    </div>
  );
}

export default function Result() {
  const { id = "" } = useParams();
  const teacher = useLocation().pathname.startsWith("/teacher");
  const q = useQuery({
    queryKey: ["result", id],
    queryFn: () => api<ResultView>(`/attempts/${id}/result`),
    retry: false,
  });
  if (q.isPending) return <Centered>Đang tải kết quả…</Centered>;
  if (q.error || !q.data) {
    const e = q.error;
    if (e instanceof ApiError && e.status === 409 && e.code === "not_submitted") {
      return (
        <Centered>
          <span>Bài này chưa được nộp nên chưa có kết quả.</span>
          <Link to={`/attempts/${id}`} className="min-h-11 px-4 inline-flex items-center rounded-[10px] bg-blue text-white font-semibold">
            Tiếp tục làm bài
          </Link>
        </Centered>
      );
    }
    const msg = e instanceof ApiError && e.code === "not_found" ? "Không tìm thấy bài làm này." : studentError(e);
    return (
      <Centered>
        <span role="alert" className="text-bad">{msg}</span>
        <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
          Thử lại
        </button>
        <Link to={teacher ? "/teacher/scores" : "/"} className="text-blue">Quay lại</Link>
      </Centered>
    );
  }
  return <ResultBody r={q.data} teacher={teacher} backTo={teacher ? "/teacher/scores" : "/"} />;
}
