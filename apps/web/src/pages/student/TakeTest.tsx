import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { sectionDisplayNumbers, stripLeadingQuestionLabel, type AttemptView, type EssayImage } from "@ttc/core";
import { RichContent } from "../../components/RichContent";
import { AnswerInput } from "../../components/student/AnswerInput";
import { QuestionGridPanel, testCells } from "../../components/student/QuestionGridPanel";
import { SubmitConfirm } from "../../components/student/SubmitConfirm";
import { QuestionNavSheet, type NavCell } from "../../components/student/QuestionNavSheet";
import { Timer } from "../../components/student/Timer";
import { api, ApiError } from "../../lib/api";
import {
  attachLeaveFlush,
  bestEffortFlush,
  createAutosaver,
  pendingKey,
  type AnswerPatch,
  type Autosaver,
  type SaveStatus,
} from "../../lib/autosave";
import { hasAnswer, initialAnswers, readPending, type Local } from "../../lib/attempt-state";
import { formatClock, remainingMs, serverOffsetMs } from "../../lib/clock";
import { studentError } from "../../lib/student-errors";
import { classLabel, itemSection, itemTypeLabel } from "../../lib/format";
import { useIsDesktop } from "../../lib/useMediaQuery";

const RETRY_SUBMIT_MS = 5000;

const isClosed = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "attempt_closed";

/**
 * Nơi `TestSession` lưu, nộp bài và trang chuyển tới sau khi nộp. Học sinh dùng `/attempts/:id…`,
 * khách dùng `/public/k/:code…`. `errorMessage` đổi lỗi API sang tiếng Việt (mặc định `studentError`).
 */
export type AttemptEndpoints = {
  save(answers: AnswerPatch[]): Promise<unknown>;
  submit(): Promise<unknown>;
  resultPath: string;
  invalidate?: QueryKey[];
  errorMessage?: (e: unknown) => string;
};

export function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{children}</div>;
}

/** Bỏ dữ liệu chờ gửi của bài đã đóng rồi chuyển trang. */
export function LeaveClosed({ attemptId, to }: { attemptId: string; to: string }) {
  useEffect(() => {
    try {
      localStorage.removeItem(pendingKey(attemptId));
    } catch {
      /* bỏ qua */
    }
  }, [attemptId]);
  return <Navigate to={to} replace />;
}

export default function TakeTest() {
  const { id = "" } = useParams();
  const endpoints = useMemo<AttemptEndpoints>(
    () => ({
      save: (answers) => api(`/attempts/${id}/answers`, { method: "PUT", json: { answers } }),
      submit: () => api(`/attempts/${id}/submit`, { method: "POST" }),
      resultPath: `/attempts/${id}/result`,
      invalidate: [["me"]],
    }),
    [id],
  );
  const q = useQuery({
    queryKey: ["attempt", id],
    queryFn: () => api<AttemptView>(`/attempts/${id}`),
    // Không dùng bản cache cũ: mỗi lần vào trang lấy lại câu trả lời và serverNow mới (độ lệch đồng hồ đúng).
    // Trong lúc đang làm thì không tải lại, vì TestSession giữ trạng thái riêng.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (q.isPending) return <Centered>Đang tải bài làm…</Centered>;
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
  if (v.attempt.mode === "practice") return <Navigate to={`/practice/${v.attempt.id}`} replace />;
  if (v.attempt.status !== "in_progress") return <LeaveClosed attemptId={v.attempt.id} to={`/attempts/${v.attempt.id}/result`} />;
  return <TestSession key={v.attempt.id} view={v} endpoints={endpoints} />;
}

/** `layout="phone"` keeps the narrow layout at every width (guests sit in a phone frame). */
export function TestSession({ view, endpoints, layout = "auto" }: { view: AttemptView; endpoints: AttemptEndpoints; layout?: "auto" | "phone" }) {
  const desktop = useIsDesktop();
  const wide = layout === "auto" && desktop;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const attemptId = view.attempt.id;
  const resultPath = endpoints.resultPath;
  // Bản mới nhất của endpoints, để autosaver và hàm nộp không phải tạo lại khi cha render lại.
  const ep = useRef(endpoints);
  ep.current = endpoints;
  const items = view.items;
  const total = items.length;

  // Độ lệch với máy chủ: tính một lần lúc tải trang.
  const [offset] = useState(() => serverOffsetMs(view.attempt.serverNow, Date.now()));
  const deadline = view.attempt.deadlineAt;
  const [now, setNow] = useState(() => Date.now());
  const left = deadline ? remainingMs(deadline, offset, now) : null;

  const [answers, setAnswers] = useState(() => initialAnswers(view));
  const [images, setImages] = useState<Record<string, EssayImage[]>>(() => view.essayImages ?? {});
  const hasEssay = items.some((x) => x.type === "essay");
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<SaveStatus>(() => (readPending(attemptId).length ? "saving" : "saved"));
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  // The sheet (narrow) and the dialog (wide) do not survive a layout switch.
  useEffect(() => {
    setSheet(false);
    setConfirm(false);
  }, [wide]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const saver = useRef<Autosaver | null>(null);
  const leaving = useRef(false);
  const submittingRef = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);
  // Đã có yêu cầu nộp tự động (hết giờ) mà chưa nộp xong: lượt nộp tay đang chạy mà lỗi thì vẫn phải thử lại.
  const autoWanted = useRef(false);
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
    for (const queryKey of ep.current.invalidate ?? []) void qc.invalidateQueries({ queryKey });
    navigate(resultPath, { replace: true });
  }, [attemptId, navigate, qc, resultPath]);

  useEffect(() => {
    const s = createAutosaver({
      attemptId,
      storage: localStorage,
      onStatus: setStatus,
      send: async (list) => {
        try {
          await ep.current.save(list);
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

  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = null;
    };
  }, []);

  const submit = useCallback(
    async (auto: boolean) => {
      if (auto) autoWanted.current = true;
      if (submittingRef.current || leaving.current || !mounted.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      setSubmitError(null);
      const fail = (msg: string) => {
        submittingRef.current = false;
        if (!mounted.current) return;
        setSubmitting(false);
        setSubmitError(msg);
        // Hết giờ: cứ thử lại; máy chủ còn nhận lưu và nộp thêm 30 giây, sau đó tự chốt bài (lưu sẽ nhận 409).
        if (autoWanted.current && !leaving.current) {
          if (retryTimer.current) clearTimeout(retryTimer.current);
          retryTimer.current = setTimeout(() => void submit(true), RETRY_SUBMIT_MS);
        }
      };
      const wasAuto = () => auto || autoWanted.current;
      try {
        await saver.current?.flush();
      } catch (e) {
        if (!mounted.current || leaving.current) return;
        if (isClosed(e)) return;
        fail(
          wasAuto()
            ? "Hết giờ nhưng chưa gửi được bài vì mất mạng. Đang thử lại…"
            : "Chưa lưu được câu trả lời. Kiểm tra mạng rồi bấm Nộp bài lần nữa.",
        );
        return;
      }
      if (!mounted.current) {
        submittingRef.current = false;
        return;
      }
      try {
        await ep.current.submit();
        if (mounted.current) leave();
      } catch (e) {
        if (!mounted.current) {
          submittingRef.current = false;
          return;
        }
        if (isClosed(e)) {
          leave();
          return;
        }
        fail(wasAuto() ? "Hết giờ nhưng chưa nộp được bài. Đang thử lại…" : `Chưa nộp được bài. ${(ep.current.errorMessage ?? studentError)(e)}`);
      }
    },
    [leave],
  );

  const timeUp = left === 0;
  useEffect(() => {
    if (timeUp) void submit(true);
  }, [timeUp, submit]);

  const update = (number: number, patch: Partial<Local>) => {
    if (timeUp || leaving.current) return;
    setAnswers((prev) => {
      const next = new Map(prev);
      const cur = prev.get(number) ?? { response: null, flagged: false };
      next.set(number, { ...cur, ...patch });
      return next;
    });
    saver.current?.set({ number, ...patch });
  };

  const goTo = (i: number) => {
    setIndex(Math.max(0, Math.min(total - 1, i)));
    mainRef.current?.scrollTo?.({ top: 0 });
    // From lg the page scrolls, not <main>.
    if (wide) document.documentElement.scrollTo?.({ top: 0 });
  };
  const goToPosition = (p: number) => {
    const i = items.findIndex((x) => x.position === p);
    if (i >= 0) goTo(i);
  };

  const displayNos = useMemo(() => sectionDisplayNumbers(items), [items]);
  const cells: NavCell[] = useMemo(
    () =>
      items.map((it, i) => {
        const a = answers.get(it.number);
        return {
          position: it.position,
          display: displayNos[i]!,
          answered: hasAnswer(a?.response) || (it.type === "essay" && (images[it.number]?.length ?? 0) > 0),
          flagged: !!a?.flagged,
          section: itemSection(it),
        };
      }),
    [items, displayNos, answers, images],
  );
  const answeredCount = cells.filter((c) => c.answered).length;

  const item = items[index];
  if (!item) return <Centered>Đề này chưa có câu hỏi.</Centered>;
  const cur = answers.get(item.number) ?? { response: null, flagged: false };
  const group = item.groupKey ? view.groups.find((g) => g.key === item.groupKey) : undefined;
  const groupRange = item.groupKey
    ? items.filter((x) => x.groupKey === item.groupKey).map((x) => x.position)
    : [];
  const pos = displayNos[index] ?? item.position;
  const isLast = index === total - 1;
  const clock = left !== null ? formatClock(left) : null;

  const saveLabel =
    status === "error" ? (
      <span className="flex items-center gap-1 text-warn-chip font-semibold">Chưa lưu được · sẽ thử lại</span>
    ) : status === "saving" ? (
      <span>Đang lưu…</span>
    ) : (
      <span className="flex items-center gap-1">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
          <path d="M5 12l5 5L20 7" />
        </svg>
        Đã lưu
      </span>
    );

  const prevLabel = index === 0 ? "‹ Câu trước" : `‹ Câu ${displayNos[index - 1] ?? items[index - 1]!.position}`;
  const submitLabel = hasEssay ? "Nộp cho thầy chấm" : "Nộp bài";
  const nextLabel = isLast ? `${submitLabel} ›` : `Câu ${displayNos[index + 1] ?? items[index + 1]!.position} ›`;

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
        <section className="bg-white rounded-xl px-3.5 py-4 flex flex-col gap-3.5 shadow-[0_1px_2px_rgba(7,59,82,0.08)]">
          {itemSection(item) && <span className="self-start rounded-md bg-tab px-2 py-1 text-xs font-bold text-navy-2">{itemSection(item)}</span>}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-navy">
              Câu {pos} · {itemTypeLabel(item)}
            </span>
            <button
              type="button"
              aria-pressed={cur.flagged}
              disabled={timeUp}
              onClick={() => update(item.number, { flagged: !cur.flagged })}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold min-h-8 border ${
                cur.flagged ? "border-warn-border bg-warn-bg text-warn-ink" : "border-border bg-white text-muted"
              }`}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M5 21V4h11l-2 4 2 4H5" />
              </svg>
              {cur.flagged ? "Đã đánh dấu" : "Đánh dấu"}
            </button>
          </div>
          <div className="text-[15px] leading-relaxed">
            <RichContent blocks={stripLeadingQuestionLabel(item.content)} />
          </div>
          <AnswerInput
            key={item.number}
            item={item}
            value={cur.response}
            disabled={timeUp}
            onChange={(r) => update(item.number, { response: r })}
            twoColumns={wide}
            essay={{
              attemptId,
              images: images[item.number] ?? [],
              onImagesChange: (next) => setImages((prev) => ({ ...prev, [item.number]: next })),
              onClosed: leave,
            }}
          />
        </section>
    </>
  );

  return (
    <div className="flex-1 flex flex-col bg-bg min-h-0">
      <header className={`bg-navy text-white flex flex-col gap-2.5 ${wide ? "px-7 py-3.5" : "sticky top-0 z-10 px-4 pt-3.5 pb-3"}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-xs text-side-sub">Kiểm tra{view.attempt.className ? ` · ${classLabel(view.attempt.className)}` : ""}</span>
            <span className="text-[15px] font-semibold truncate">{view.attempt.examTitle}</span>
          </div>
          {wide ? (
            <span aria-live="polite" className="shrink-0 text-[13px] text-side-sub">{saveLabel}</span>
          ) : (
            left !== null && <Timer ms={left} />
          )}
        </div>
        {!wide && (
          <div className="flex items-center gap-2.5 text-xs text-side-sub">
            <button
              type="button"
              onClick={() => setSheet(true)}
              className="font-semibold text-white bg-transparent border-none p-0 min-h-8 underline-offset-2 hover:underline"
            >
              Câu {pos}/{total}
            </button>
            <div
              className="flex-1 h-1.5 bg-navy-2 rounded-[3px] overflow-hidden"
              role="progressbar"
              aria-label="Số câu đã làm"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={answeredCount}
            >
              <div className="h-full bg-[#6FB3E0]" style={{ width: `${total ? Math.round((answeredCount / total) * 100) : 0}%` }} />
            </div>
            <span aria-live="polite">{saveLabel}</span>
          </div>
        )}
      </header>

      {timeUp && (
        <div role="status" className={`bg-warn-bg text-warn-text text-[13px] px-4 py-2.5 text-center ${wide ? "sticky top-0 z-10" : ""}`}>
          {submitError ?? "Hết giờ. Đang nộp bài…"}
        </div>
      )}

      {wide ? (
        <div className="w-full max-w-[1200px] mx-auto flex flex-wrap items-start gap-6 px-7 py-6 box-border">
          <main ref={mainRef} className="flex-[999_1_560px] min-w-0 flex flex-col gap-3.5">
            {question}
            <nav aria-label="Chuyển câu" className="flex justify-between gap-3">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => goTo(index - 1)}
                className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-navy text-sm font-semibold disabled:opacity-50"
              >
                {prevLabel}
              </button>
              <button
                type="button"
                onClick={() => (isLast ? setConfirm(true) : goTo(index + 1))}
                className="min-h-11 px-4 rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
              >
                {nextLabel}
              </button>
            </nav>
          </main>
          <QuestionGridPanel
            cells={testCells(cells)}
            current={pos}
            onPick={goToPosition}
            top={
              left !== null && (
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[13px] text-muted">Thời gian còn lại</span>
                  <Timer ms={left} />
                </div>
              )
            }
            legend="Xanh đậm: đã làm · Vàng: đánh dấu · Viền xanh: câu hiện tại"
            footer={
              <button type="button" onClick={() => setConfirm(true)} className="min-h-11 px-4 rounded-[10px] border-none bg-navy text-white text-sm font-semibold">
                {submitLabel}
              </button>
            }
          />
        </div>
      ) : (
        <>
          <main ref={mainRef} className="flex-1 overflow-auto px-4 py-3.5 flex flex-col gap-3">
            {question}
          </main>

          <nav aria-label="Chuyển câu" className="sticky bottom-0 bg-white border-t border-line px-4 pt-2.5 pb-4 flex items-center gap-2.5">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => goTo(index - 1)}
              className="flex-1 min-h-12 rounded-[10px] border border-border bg-white text-navy text-[15px] font-semibold disabled:opacity-50"
            >
              {prevLabel}
            </button>
            <button
              type="button"
              aria-label="Danh sách câu hỏi"
              onClick={() => setSheet(true)}
              className="w-12 h-12 rounded-[10px] border border-border bg-white text-navy flex items-center justify-center"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="4" y="4" width="6" height="6" rx="1" />
                <rect x="14" y="4" width="6" height="6" rx="1" />
                <rect x="4" y="14" width="6" height="6" rx="1" />
                <rect x="14" y="14" width="6" height="6" rx="1" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => (isLast ? setSheet(true) : goTo(index + 1))}
              className="flex-1 min-h-12 rounded-[10px] border-none bg-blue text-white text-[15px] font-semibold"
            >
              {nextLabel}
            </button>
          </nav>
        </>
      )}

      {/* Closed at time-up so the auto-submit banner is visible. */}
      {wide && confirm && !timeUp && (
        <SubmitConfirm
          blank={cells.filter((c) => !c.answered).map((c) => c.position)}
          remainingMs={left}
          essay={hasEssay}
          submitting={submitting}
          error={submitError}
          onClose={() => setConfirm(false)}
          onSubmit={() => void submit(false)}
        />
      )}

      {!wide && sheet && (
        <QuestionNavSheet
          title={view.attempt.examTitle}
          cells={cells}
          current={pos}
          remainingMs={left}
          clock={clock}
          essay={hasEssay}
          submitting={submitting}
          error={timeUp ? null : submitError}
          onPick={(p) => {
            goToPosition(p);
            setSheet(false);
          }}
          onClose={() => setSheet(false)}
          onSubmit={() => void submit(false)}
        />
      )}
    </div>
  );
}
