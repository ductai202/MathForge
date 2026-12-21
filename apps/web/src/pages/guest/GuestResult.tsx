import { useState } from "react";
import { Navigate, useParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CtaBox } from "../../components/guest/CtaBox";
import { MobileFrame } from "../../components/student/Frame";
import { ApiError } from "../../lib/api";
import { formatScore } from "../../lib/format";
import { guestApi, guestError, guestKey } from "../../lib/guest";
import { ReviewSection } from "../student/Result";

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{children}</div>;
}

/** `/k/:code/result`: design `KhachKetQua`. */
export default function GuestResult() {
  const { code = "" } = useParams();
  const entry = `/k/${encodeURIComponent(code)}`;
  const [showReview, setShowReview] = useState(false);
  const q = useQuery({
    queryKey: [...guestKey(code), "result"],
    queryFn: () => guestApi.result(code),
    retry: false,
  });
  const callback = useMutation({ mutationFn: () => guestApi.callback(code) });

  if (q.error instanceof ApiError) {
    if (q.error.status === 401) return <Navigate to={entry} replace />;
    if (q.error.status === 409 && q.error.code === "not_submitted") return <Navigate to={`${entry}/test`} replace />;
  }
  if (q.isPending) {
    return (
      <MobileFrame>
        <Centered>Đang tải kết quả…</Centered>
      </MobileFrame>
    );
  }
  if (q.error || !q.data) {
    return (
      <MobileFrame>
        <Centered>
          <span role="alert" className="text-bad">
            {guestError(q.error)}
          </span>
          <button
            type="button"
            onClick={() => q.refetch()}
            className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none"
          >
            Thử lại
          </button>
        </Centered>
      </MobileFrame>
    );
  }

  const v = q.data;
  const a = v.result.attempt;
  const done = v.callbackRequested || callback.isSuccess;
  return (
    <MobileFrame>
      <div className="flex-1 flex flex-col bg-bg min-h-0">
        <header className="bg-navy text-white px-5 pt-[22px] pb-6 flex flex-col gap-3.5 items-center text-center">
          <span className="text-[13px] text-[#B9D3E0]">
            {v.guestName} · {a.examTitle}
          </span>
          <div
            aria-label="Điểm"
            className="w-[132px] h-[132px] rounded-full border-[10px] border-navy-2 box-border bg-navy flex flex-col items-center justify-center"
          >
            <span className="text-[38px] font-extrabold leading-none">{formatScore(a.score ?? 0)}</span>
            <span className="text-[13px] text-[#B9D3E0]">/ {formatScore(a.maxScore)} điểm</span>
          </div>
          <span className="text-base font-bold">Mức đánh giá: {v.level}</span>
        </header>

        <main className="flex-1 overflow-auto p-4 flex flex-col gap-3">
          {(v.strengths.length > 0 || v.showAnswers) && (
            <section className="bg-white rounded-xl p-3.5 flex flex-col gap-2">
              {v.strengths.length > 0 && (
                <>
                  <h2 className="m-0 text-sm text-navy">Điểm mạnh &amp; điểm cần cải thiện</h2>
                  {v.strengths.map((s) => (
                    <div key={s.tag} className="flex justify-between gap-3 text-sm">
                      <span>{s.tag}</span>
                      <b className={`flex-none ${s.verdict === "good" ? "text-ok" : "text-bad"}`}>
                        {s.verdict === "good" ? "Tốt" : "Cần cải thiện"}
                      </b>
                    </div>
                  ))}
                </>
              )}
              {v.showAnswers && (
                <button
                  type="button"
                  aria-expanded={showReview}
                  onClick={() => setShowReview((x) => !x)}
                  className="self-start bg-transparent border-none p-0 min-h-11 text-[13px] font-semibold text-blue"
                >
                  {showReview ? "Ẩn đáp án ‹" : "Xem đáp án từng câu ›"}
                </button>
              )}
            </section>
          )}
          {v.showAnswers && showReview && <ReviewSection r={v.result} />}

          <CtaBox
            variant="accent"
            heading={v.cta.title}
            body={v.cta.body}
            primaryLabel="Gọi lại tư vấn cho tôi"
            onPrimary={() => callback.mutate()}
            primaryDone={done}
            primaryPending={callback.isPending}
            error={callback.error ? guestError(callback.error) : null}
            zaloUrl={v.cta.zaloUrl}
            teacherName={v.teacherName}
          />
          <span className="text-xs text-muted text-center">Kết quả đã được lưu. Mở lại link này để xem lại.</span>
        </main>
      </div>
    </MobileFrame>
  );
}
