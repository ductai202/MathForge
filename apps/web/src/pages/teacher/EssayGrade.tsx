import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { ESSAY_COMMENT_MAX, type EssayImage, type EssayReviewView } from "@ttc/core";
import { RichContent } from "../../components/RichContent";
import { RichText } from "../../components/RichText";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api, ApiError } from "../../lib/api";
import { essayKey, formatPoints, parsePointsInput, stepError } from "../../lib/essays";
import { teacherError } from "../../lib/teacher-errors";
import { useDialogFocus } from "../../lib/useDialogFocus";

const CARD = "bg-white rounded-xl p-4 flex flex-col gap-2.5 shadow-[0_1px_2px_rgba(7,59,82,0.08)] min-w-0";
const NAV_BTN = "min-h-11 px-3.5 rounded-[10px] border border-border bg-white text-navy text-sm font-semibold inline-flex items-center no-underline";

function Zoom({ img, page, onClose }: { img: EssayImage; page: number; onClose: () => void }) {
  const ref = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={`Ảnh bài làm trang ${page}`} className="bg-white rounded-xl p-2 max-w-full max-h-full overflow-auto flex flex-col gap-2">
        <button type="button" onClick={onClose} className="self-end min-h-11 px-3.5 rounded-lg border border-border bg-white text-navy text-sm font-semibold">
          Đóng
        </button>
        <img src={img.url} alt={`Trang ${page} của bài làm, phóng to`} className="max-w-full h-auto" />
      </div>
    </div>
  );
}

function Grader({ v }: { v: EssayReviewView }) {
  const { attemptId, number } = v.ref;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const rubric = v.question.rubric;
  const [scores, setScores] = useState<string[]>(() => {
    if (v.review.steps) return v.review.steps.map((p) => String(p).replace(".", ","));
    if (v.ai.status === "suggested" && v.ai.steps) return v.ai.steps.map((s) => String(s.points).replace(".", ","));
    return rubric.map(() => "");
  });
  const [comment, setComment] = useState(v.review.comment ?? "");
  const [zoom, setZoom] = useState<number | null>(null);
  const confirmed = v.review.status === "confirmed";

  const runAi = useMutation({
    mutationFn: () => api<EssayReviewView>(`/teacher/essays/${attemptId}/${number}/ai`, { method: "POST" }),
    onSuccess: (next) => {
      qc.setQueryData(essayKey(attemptId, number), next);
      // Ô còn trống thì điền sẵn điểm AI; ô đã nhập giữ nguyên.
      if (next.ai.status === "suggested" && next.ai.steps) {
        const ai = next.ai.steps;
        setScores((cur) => cur.map((x, i) => (x.trim() === "" && ai[i] ? String(ai[i]!.points).replace(".", ",") : x)));
      }
      void qc.invalidateQueries({ queryKey: ["essays"] });
    },
  });

  const confirm = useMutation({
    mutationFn: (body: { steps: number[]; comment: string }) => api<{ attemptStatus: string; score: number | null }>(`/teacher/essays/${attemptId}/${number}`, { method: "PUT", json: body }),
    onSuccess: async (_r, body) => {
      const sum = Math.round(body.steps.reduce((a, b) => a + b, 0) * 1e6) / 1e6;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["essays"] }),
        qc.invalidateQueries({ queryKey: ["essay"] }),
        qc.invalidateQueries({ queryKey: ["scores"] }),
        qc.invalidateQueries({ queryKey: ["assignments"] }),
        qc.invalidateQueries({ queryKey: ["teacher-overview"] }),
        qc.invalidateQueries({ queryKey: ["classes"] }),
      ]);
      const next = v.position.next;
      navigate(next ? `/teacher/grading/${next.attemptId}/${next.number}` : "/teacher/grading", { state: { confirmedPoints: sum } });
    },
  });

  const errors = rubric.map((s, i) => stepError(scores[i] ?? "", i, s.points));
  const firstError = errors.find((e) => e != null) ?? null;
  const complete = scores.every((x) => x.trim() !== "");
  const total = scores.reduce((a, x) => {
    const p = parsePointsInput(x);
    return a + (Number.isFinite(p) ? p : 0);
  }, 0);
  const canConfirm = !firstError && complete && !confirm.isPending && !runAi.isPending && comment.length <= ESSAY_COMMENT_MAX;
  const running = runAi.isPending || v.ai.status === "running";
  const hasAi = v.ai.status === "suggested";

  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex flex-col gap-1 min-w-0">
          <h1 className="m-0 text-[26px] text-navy">Chấm tự luận</h1>
          <span className="text-sm text-muted break-words">
            {`${v.studentName} · ${v.className ?? "chưa có lớp"} · Câu ${number} · bài ${v.position.index}/${v.position.total}`}
          </span>
        </div>
        <div className="flex gap-2">
          {v.position.prev ? (
            <Link to={`/teacher/grading/${v.position.prev.attemptId}/${v.position.prev.number}`} className={NAV_BTN}>‹ Bài trước</Link>
          ) : (
            <span aria-disabled="true" className={`${NAV_BTN} opacity-50`}>‹ Bài trước</span>
          )}
          {v.position.next ? (
            <Link to={`/teacher/grading/${v.position.next.attemptId}/${v.position.next.number}`} className={NAV_BTN}>Bài sau ›</Link>
          ) : (
            <span aria-disabled="true" className={`${NAV_BTN} opacity-50`}>Bài sau ›</span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[1_1_340px] min-w-0 flex flex-col gap-3">
          <section className={CARD} aria-label="Bài làm">
            <span className="text-[13px] font-bold text-navy">{`Bài làm · ${v.answer.images.length} ảnh`}</span>
            {v.answer.images.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5">
                {v.answer.images.map((img, i) => (
                  <button
                    key={img.id}
                    type="button"
                    aria-label={`Phóng to ảnh trang ${i + 1}`}
                    onClick={() => setZoom(i)}
                    className="relative aspect-[3/4] rounded-[10px] border border-border bg-white overflow-hidden p-0 min-w-0 cursor-zoom-in"
                  >
                    <img src={img.url} alt={`Ảnh bài làm trang ${i + 1}`} className="absolute inset-0 w-full h-full object-contain" />
                  </button>
                ))}
              </div>
            )}
            {v.answer.text.trim() !== "" && (
              <div className="text-sm leading-[1.6] bg-bg rounded-[10px] px-3 py-2.5 break-words whitespace-pre-wrap">
                <RichText text={v.answer.text} />
              </div>
            )}
            {v.answer.images.length === 0 && v.answer.text.trim() === "" && <span className="text-sm text-muted">Học sinh không nộp gì cho câu này.</span>}
            <span className="text-xs text-muted">Bấm ảnh để phóng to. Phần gõ của học sinh hiện dưới ảnh.</span>
          </section>
          <section className={CARD} aria-label="Đề bài">
            <span className="text-[13px] font-bold text-navy">{`${v.examTitle} · câu ${number}`}</span>
            {v.question.groupContent && v.question.groupContent.length > 0 && (
              <div className="bg-bg rounded-lg p-3 text-sm">
                <RichContent blocks={v.question.groupContent} />
              </div>
            )}
            <div className="text-[15px] leading-relaxed">
              <RichContent blocks={v.question.content} />
            </div>
            {v.question.solution && v.question.solution.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-semibold text-blue min-h-11 flex items-center">Lời giải tham khảo</summary>
                <div className="pt-2">
                  <RichContent blocks={v.question.solution} />
                </div>
              </details>
            )}
          </section>
        </div>

        <section className={`${CARD} flex-[1_1_360px]`} aria-label="Thang chấm">
          <div className="flex justify-between flex-wrap gap-2 items-center">
            <span className="text-[13px] font-bold text-navy">{`Thang chấm · tối đa ${formatPoints(v.question.maxPoints)} điểm`}</span>
            {!confirmed && v.aiAvailable && (
              <button
                type="button"
                disabled={running}
                onClick={() => runAi.mutate()}
                className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-navy text-sm font-semibold disabled:opacity-60"
              >
                {hasAi ? "AI đề xuất lại" : "AI đề xuất"}
              </button>
            )}
            {!confirmed && !v.aiAvailable && (
              <Link to="/teacher/settings/ai" className="text-sm font-semibold min-h-11 inline-flex items-center">
                Bật AI hỗ trợ chấm
              </Link>
            )}
          </div>
          {running && (
            <p role="status" className="m-0 text-[13px] text-muted">
              AI đang chấm…
            </p>
          )}
          {runAi.isError && <ErrorBox>{teacherError(runAi.error)}</ErrorBox>}
          {!running && v.ai.error && (
            <ErrorBox>{v.ai.status === "refused" ? "AI từ chối chấm bài này. Thầy chấm tay." : v.ai.error.message}</ErrorBox>
          )}

          {rubric.map((s, i) => {
            const ai = hasAi ? v.ai.steps?.[i] : undefined;
            return (
              <div key={i} className="border-t border-line-soft py-3 flex flex-col gap-1.5">
                <div className="flex gap-2.5 items-start">
                  <span className="flex-1 min-w-0 text-sm font-semibold break-words">
                    {`Bước ${i + 1}. `}
                    <RichText inline text={s.text} />
                  </span>
                  <label className="flex items-center gap-1.5 text-[13px] text-muted whitespace-nowrap">
                    <input
                      aria-label={`Điểm bước ${i + 1}`}
                      type="number"
                      inputMode="decimal"
                      step={0.25}
                      min={0}
                      max={s.points}
                      value={scores[i]?.replace(",", ".") ?? ""}
                      disabled={confirm.isPending}
                      onChange={(e) => setScores((cur) => cur.map((x, k) => (k === i ? e.target.value : x)))}
                      className="w-16 min-h-11 border border-border rounded-lg text-center text-sm font-bold bg-white"
                    />
                    {`/ ${formatPoints(s.points)}`}
                  </label>
                </div>
                {ai && <span className="text-[13px] text-muted leading-normal break-words">{`AI đề xuất ${formatPoints(ai.points)}: ${ai.reason}`}</span>}
                {ai?.uncertain && (
                  <span className="self-start text-[11px] font-bold text-warn-ink bg-warn-bg rounded-md px-2 py-[3px] whitespace-nowrap">AI KHÔNG ĐỌC CHẮC</span>
                )}
              </div>
            );
          })}
          {hasAi && v.ai.note && <p className="m-0 text-[13px] text-muted bg-bg rounded-lg px-3 py-2 break-words">{v.ai.note}</p>}

          <label htmlFor="essay-comment" className="text-[13px] font-bold text-navy">
            Nhận xét gửi học sinh
          </label>
          <textarea
            id="essay-comment"
            rows={2}
            value={comment}
            maxLength={ESSAY_COMMENT_MAX}
            onChange={(e) => setComment(e.target.value)}
            className="border border-border rounded-[10px] p-2.5 text-sm bg-white w-full box-border"
          />
          {firstError && (
            <span role="alert" className="text-[13px] text-bad">
              {firstError}
            </span>
          )}
          {confirm.isError && <ErrorBox>{teacherError(confirm.error)}</ErrorBox>}
          <div className="flex justify-between items-center flex-wrap gap-2.5">
            <span className="text-xl font-extrabold text-navy">{`${formatPoints(total)} / ${formatPoints(v.question.maxPoints)}`}</span>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => confirm.mutate({ steps: scores.map((x) => parsePointsInput(x)), comment: comment.trim() })}
              className="min-h-11 px-4 rounded-[10px] border-none bg-ok text-white text-sm font-semibold disabled:opacity-60"
            >
              {confirm.isPending ? "Đang lưu…" : "Xác nhận điểm"}
            </button>
          </div>
          <span className="text-xs text-muted leading-normal">Điểm chỉ vào bảng điểm sau khi thầy xác nhận.</span>
          <span className="text-xs text-muted leading-normal">AI chỉ nhận bài làm, đề và thang chấm, không nhận tên, số điện thoại, lớp.</span>
        </section>
      </div>
      {zoom != null && v.answer.images[zoom] && <Zoom img={v.answer.images[zoom]!} page={zoom + 1} onClose={() => setZoom(null)} />}
    </>
  );
}

/** Màn chấm một câu tự luận (GvChamTuLuan). */
export default function EssayGrade() {
  const { attemptId = "", number = "" } = useParams();
  const n = Number(number);
  const confirmed = (useLocation().state as { confirmedPoints?: number } | null)?.confirmedPoints;
  const q = useQuery({
    queryKey: essayKey(attemptId, n),
    queryFn: () => api<EssayReviewView>(`/teacher/essays/${attemptId}/${n}`),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  if (!Number.isInteger(n) || n < 1) return <Navigate to="/teacher/grading" replace />;
  if (q.isPending) return <span className="text-sm text-muted">Đang tải…</span>;
  if (q.error || !q.data) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <>
        <h1 className="m-0 text-[26px] text-navy">Chấm tự luận</h1>
        <ErrorBox>{gone ? "Không tìm thấy bài này. Có thể đã bị xoá." : `Không tải được bài. ${teacherError(q.error)}`}</ErrorBox>
        <div className="flex gap-2">
          {!gone && (
            <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
              Thử lại
            </button>
          )}
          <Link to="/teacher/grading" className={NAV_BTN}>Về hàng chờ</Link>
        </div>
      </>
    );
  }
  return (
    <>
      {confirmed != null && (
        <p role="status" className="m-0 bg-ok-bg text-ok rounded-lg px-3 py-2.5 text-sm font-semibold">
          Đã chốt {formatPoints(confirmed)} điểm.
        </p>
      )}
      {/* key: mỗi bài một bản nháp riêng. */}
      <Grader key={`${attemptId}/${n}`} v={q.data} />
    </>
  );
}
