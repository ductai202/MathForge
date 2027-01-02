import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { sectionDisplayNumbers, stripLeadingQuestionLabel, tfCorrectCount, type AnswerResponse, type AttemptView, type EssayImage, type Reveal1, type StudentItem } from "@ttc/core";
import { RichContent } from "../../components/RichContent";
import { AnswerInput } from "../../components/student/AnswerInput";
import { QuestionGridPanel, type GridCell, type GridTone } from "../../components/student/QuestionGridPanel";
import { api, ApiError } from "../../lib/api";
import { hasAnswer, initialAnswers, type Local } from "../../lib/attempt-state";
import { attachLeaveFlush, bestEffortFlush, createAutosaver, pendingKey, type Autosaver } from "../../lib/autosave";
import { itemSection, itemTypeLabel, tfPartialLabel } from "../../lib/format";
import { studentError } from "../../lib/student-errors";
import { useIsDesktop } from "../../lib/useMediaQuery";

const isClosed = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "attempt_closed";

/** Trắc nghiệm: đổi chữ cái gốc sang chữ cái đang hiện (phương án đã trộn). */
function answerText(a: Reveal1["answer"], choices?: StudentItem["choices"]): string {
  if (Array.isArray(a)) return a.map((x) => (x ? "Đ" : "S")).join(", ");
  const at = choices?.findIndex((c) => c.key === a) ?? -1;
  return at >= 0 ? "ABCD"[at]! : String(a);
}

/** Số ý đúng khi cụm đúng/sai chỉ đúng một phần (1–3 ý), ngược lại 0. */
const partialCount = (r: Reveal1, response: AnswerResponse | null | undefined): number =>
  r.correct ? 0 : tfCorrectCount(r.answer, response ?? null);

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{children}</div>;
}

function LeaveClosed({ attemptId, to }: { attemptId: string; to: string }) {
  useEffect(() => {
    try {
      localStorage.removeItem(pendingKey(attemptId));
    } catch {
      /* bỏ qua */
    }
  }, [attemptId]);
  return <Navigate to={to} replace />;
}

export default function Practice() {
  const { id = "" } = useParams();
  const q = useQuery({
    queryKey: ["attempt", id],
    queryFn: () => api<AttemptView>(`/attempts/${id}`),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (q.isPending) return <Centered>Đang tải bài ôn tập…</Centered>;
  if (q.error || !q.data) {
    const msg =
      q.error instanceof ApiError && q.error.code === "not_found" ? "Không tìm thấy bài làm này." : studentError(q.error);
    return (
      <Centered>
        <span role="alert" className="text-bad">{msg}</span>
        <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
          Thử lại
        </button>
        <Link to="/" className="text-blue">Về trang chủ</Link>
      </Centered>
    );
  }
  const v = q.data;
  if (v.attempt.mode !== "practice") return <Navigate to={`/attempts/${v.attempt.id}`} replace />;
  if (v.attempt.status !== "in_progress") return <LeaveClosed attemptId={v.attempt.id} to={`/attempts/${v.attempt.id}/result`} />;
  return <PracticeSession key={v.attempt.id} view={v} />;
}

function PracticeSession({ view }: { view: AttemptView }) {
  const wide = useIsDesktop();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const attemptId = view.attempt.id;
  const resultPath = `/attempts/${attemptId}/result`;
  const items = view.items;
  const total = items.length;

  const [answers, setAnswers] = useState(() => initialAnswers(view));
  const [images, setImages] = useState<Record<string, EssayImage[]>>(() => view.essayImages ?? {});
  const hasEssay = items.some((x) => x.type === "essay");
  const [checked, setChecked] = useState(() => new Map(view.checked.map((c) => [c.number, c])));
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saver = useRef<Autosaver | null>(null);
  const leaving = useRef(false);
  const busyRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    saver.current?.dispose();
    try {
      localStorage.removeItem(pendingKey(attemptId));
    } catch {
      /* bỏ qua */
    }
    void qc.invalidateQueries({ queryKey: ["me"] });
    navigate(resultPath, { replace: true });
  }, [attemptId, navigate, qc, resultPath]);

  useEffect(() => {
    const s = createAutosaver({
      attemptId,
      storage: localStorage,
      send: async (list) => {
        try {
          await api(`/attempts/${attemptId}/answers`, { method: "PUT", json: { answers: list } });
        } catch (e) {
          if (isClosed(e)) leave();
          throw e;
        }
      },
    });
    saver.current = s;
    const detach = attachLeaveFlush(s);
    return () => {
      detach();
      if (!leaving.current) bestEffortFlush(s);
      s.dispose();
      if (saver.current === s) saver.current = null;
    };
  }, [attemptId, leave]);

  const item = items[index];
  if (!item) return <Centered>Đề này chưa có câu hỏi.</Centered>;
  const cur: Local = answers.get(item.number) ?? { response: null, flagged: false };
  const reveal = checked.get(item.number);
  const isLast = index === total - 1;
  const group = item.groupKey ? view.groups.find((g) => g.key === item.groupKey) : undefined;
  const groupRange = item.groupKey ? items.filter((x) => x.groupKey === item.groupKey).map((x) => x.position) : [];

  const update = (patch: Partial<Local>) => {
    if (leaving.current) return;
    setAnswers((prev) => {
      const next = new Map(prev);
      next.set(item.number, { ...(prev.get(item.number) ?? { response: null, flagged: false }), ...patch });
      return next;
    });
    saver.current?.set({ number: item.number, ...patch });
  };

  const run = async (fn: () => Promise<void>) => {
    if (busyRef.current || leaving.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (isClosed(e)) leave();
      else setError(studentError(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const check = () =>
    run(async () => {
      const response = cur.response;
      if (!response) return;
      await saver.current?.flush();
      try {
        const r = await api<Reveal1>(`/attempts/${attemptId}/check`, {
          method: "POST",
          json: { number: item.number, response },
        });
        setChecked((p) => new Map(p).set(item.number, r));
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.code === "already_checked") {
          // Câu đã được kiểm tra ở lần trước: lấy lại đáp án từ máy chủ.
          const fresh = await api<AttemptView>(`/attempts/${attemptId}`);
          setChecked((p) => {
            const m = new Map(p);
            for (const c of fresh.checked) m.set(c.number, c);
            return m;
          });
          return;
        }
        throw e;
      }
    });

  const finish = () =>
    run(async () => {
      await saver.current?.flush();
      await api(`/attempts/${attemptId}/submit`, { method: "POST" });
      leave();
    });

  const goNext = () => {
    setError(null);
    setIndex((i) => Math.min(total - 1, i + 1));
    mainRef.current?.scrollTo?.({ top: 0 });
    if (wide) document.documentElement.scrollTo?.({ top: 0 });
  };
  const goToPosition = (p: number) => {
    const i = items.findIndex((x) => x.position === p);
    if (i < 0) return;
    setError(null);
    setIndex(i);
    mainRef.current?.scrollTo?.({ top: 0 });
    // From lg the page scrolls, not <main>.
    if (wide) document.documentElement.scrollTo?.({ top: 0 });
  };

  // Câu tự luận không có "Kiểm tra": thầy chấm sau khi nộp.
  const essayItem = item.type === "essay";
  const endLabel = hasEssay ? "Nộp cho thầy chấm" : "Kết thúc ôn tập";
  const mainLabel = essayItem ? (isLast ? endLabel : "Câu tiếp theo ›") : !reveal ? "Kiểm tra" : isLast ? endLabel : "Câu tiếp theo ›";
  const mainDisabled = busy || (!essayItem && !reveal && !hasAnswer(cur.response));
  const onMain = essayItem ? (isLast ? finish : goNext) : !reveal ? check : isLast ? finish : goNext;
  const done = checked.size;

  const displayNos = sectionDisplayNumbers(items);
  const gridCells: GridCell[] = items.map((it, i) => {
    const r = checked.get(it.number);
    const dNo = displayNos[i] ?? it.position;
    const answered = hasAnswer(answers.get(it.number)?.response) || (it.type === "essay" && (images[it.number]?.length ?? 0) > 0);
    const checkedTone = r && (r.correct ? "correct" : partialCount(r, answers.get(it.number)?.response) > 0 ? "partial" : "wrong");
    const tone: GridTone = checkedTone ? checkedTone : answered ? "done" : "blank";
    return { position: it.position, display: dNo, tone, section: itemSection(it), label: `Câu ${dNo}${checkedTone ? { correct: ", đúng", partial: ", đúng một phần", wrong: ", sai" }[checkedTone] : ""}` };
  });

  const partial = reveal ? partialCount(reveal, cur.response) : 0;
  const verdict = reveal && (reveal.correct
    ? { text: "Chính xác!", box: "bg-ok-soft border-ok", ink: "text-ok", icon: "M5 12l5 5L20 7" }
    : partial > 0
      ? { text: `${tfPartialLabel(partial, reveal.points)}.`, box: "bg-warn-bg border-warn-border", ink: "text-warn-ink", icon: "M5 12h14" }
      : { text: "Chưa đúng.", box: "bg-bad-bg border-bad", ink: "text-bad", icon: "M6 6l12 12M18 6L6 18" });

  const question = (
    <>
      {group && (
        <section className="bg-tab rounded-xl px-3.5 py-3 flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-navy-2">
            Đoạn dẫn chung · câu {Math.min(...groupRange)}–{Math.max(...groupRange)}
          </span>
          <div className="text-sm leading-[1.55]">
            <RichContent blocks={group.content} />
          </div>
        </section>
      )}
      <section className="bg-white rounded-xl px-3.5 py-4 flex flex-col gap-3">
        {itemSection(item) && <span className="self-start rounded-md bg-tab px-2 py-1 text-xs font-bold text-navy-2">{itemSection(item)}</span>}
        <span className="text-[13px] font-bold text-navy">
          Câu {displayNos[index] ?? item.position} · {itemTypeLabel(item)}
        </span>
        <div className="text-[15px] leading-relaxed">
          <RichContent blocks={stripLeadingQuestionLabel(item.content)} />
        </div>
        <AnswerInput
          key={item.number}
          item={item}
          value={cur.response}
          disabled={!!reveal}
          onChange={(r) => update({ response: r })}
          twoColumns={wide}
          essay={{
            attemptId,
            images: images[item.number] ?? [],
            onImagesChange: (next) => setImages((prev) => ({ ...prev, [item.number]: next })),
            onClosed: leave,
          }}
        />
      </section>

      {reveal && verdict && (
        <section
          aria-label="Kết quả kiểm tra"
          className={`rounded-xl border-[1.5px] p-3.5 flex flex-col gap-2.5 ${verdict.box}`}
        >
          <span className={`flex items-center gap-2 text-[15px] font-extrabold ${verdict.ink}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true" className="shrink-0">
              <path d={verdict.icon} />
            </svg>
            {verdict.text} Đáp án: {answerText(reveal.answer, item.choices)}
          </span>
          {reveal.solution && reveal.solution.length > 0 && (
            <div className="text-sm leading-[1.65]">
              <b>Lời giải.</b>
              <RichContent blocks={reveal.solution} />
            </div>
          )}
          {reveal.videoUrl && (
            <a href={reveal.videoUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm font-semibold">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="3" />
                <path d="M10 9l5 3-5 3z" />
              </svg>
              Xem video chữa bài
            </a>
          )}
        </section>
      )}
      {error && (
        <p role="alert" className="m-0 text-[13px] text-bad">
          {error}
        </p>
      )}
    </>
  );

  const bar = (
    <div className={wide ? "flex gap-2.5" : "bg-white border-t border-line px-4 pt-2.5 pb-4 flex gap-2.5"}>
      <button
        type="button"
        aria-label="Đánh dấu câu khó"
        aria-pressed={cur.flagged}
        onClick={() => update({ flagged: !cur.flagged })}
        className={`w-13 min-h-13 rounded-xl border flex items-center justify-center ${
          cur.flagged ? "border-warn-border bg-warn-bg text-warn-ink" : "border-border bg-white text-muted"
        }`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M5 21V4h11l-2 4 2 4H5" />
        </svg>
      </button>
      <button
        type="button"
        disabled={mainDisabled}
        onClick={() => void onMain()}
        className={`flex-1 min-h-13 rounded-xl border-none text-white text-base font-bold disabled:opacity-50 ${reveal || essayItem ? "bg-navy" : "bg-blue"}`}
      >
        {mainLabel}
      </button>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col bg-bg min-h-0">
      <header className="bg-white border-b border-line px-4 pt-2 pb-3 flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <Link to="/" aria-label="Thoát ôn tập" className="w-11 h-11 -ml-3 flex items-center justify-center text-navy">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </Link>
          <div className="flex-1 min-w-0 flex flex-col">
            <span className="text-[11px] font-bold text-ok">ÔN TẬP</span>
            <span className="text-[15px] font-semibold truncate">{view.attempt.examTitle}</span>
          </div>
          <span className="text-[13px] font-bold text-navy">{done}/{total}</span>
        </div>
        <div
          className="h-1.5 bg-chip rounded-[3px] overflow-hidden"
          role="progressbar"
          aria-label="Số câu đã kiểm tra"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <div className="h-full bg-ok" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
        </div>
      </header>

      {wide ? (
        <div className="w-full max-w-[1200px] mx-auto flex flex-wrap items-start gap-6 px-7 py-6 box-border">
          <main ref={mainRef} className="flex-[999_1_560px] min-w-0 flex flex-col gap-3.5">
            {question}
            {bar}
          </main>
          <QuestionGridPanel
            cells={gridCells}
            current={item.position}
            onPick={goToPosition}
            top={<span className="text-[13px] font-bold text-navy">{`${done}/${total} câu đã kiểm tra`}</span>}
            legend="Xanh lá: đúng · Vàng: đúng một phần · Đỏ: sai · Viền xanh: câu hiện tại"
          />
        </div>
      ) : (
        <>
          <main ref={mainRef} className="flex-1 overflow-auto px-4 py-3.5 flex flex-col gap-3">
            {question}
          </main>

          {bar}
        </>
      )}
    </div>
  );
}
