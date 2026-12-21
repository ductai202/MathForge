import type { EssayResult as EssayResultData } from "@ttc/core";
import { RichText } from "../RichText";
import { formatScore } from "../../lib/format";

/** Ảnh và chữ học sinh đã nộp ("Bài em đã nộp"). */
export function SubmittedEssay({ essay }: { essay: EssayResultData }) {
  return (
    <section aria-label="Bài em đã nộp" className="flex flex-col gap-2.5">
      <h3 className="m-0 text-[13px] font-bold text-navy">Bài em đã nộp</h3>
      {essay.images.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {essay.images.map((img, i) => (
            <a
              key={img.id}
              href={img.url}
              target="_blank"
              rel="noopener noreferrer"
              className="relative block aspect-[3/4] rounded-[10px] border border-border bg-white overflow-hidden min-w-0"
            >
              <img src={img.url} alt={`Bài làm trang ${i + 1}`} className="absolute inset-0 w-full h-full object-contain" />
              <span className="absolute left-1.5 bottom-1.5 text-xs font-bold bg-white rounded-md px-2 py-0.5 text-navy">Trang {i + 1}</span>
            </a>
          ))}
        </div>
      )}
      {essay.text.trim() !== "" && (
        <div className="text-sm leading-[1.6] bg-bg rounded-[10px] px-3 py-2.5 whitespace-pre-wrap break-words">
          {essay.text}
        </div>
      )}
      {essay.images.length === 0 && essay.text.trim() === "" && <p className="m-0 text-[13px] text-muted">Em chưa nộp gì cho câu này.</p>}
    </section>
  );
}

/**
 * Kết quả một câu tự luận: đã chấm (điểm, từng bước, nhận xét) rồi "Bài em đã nộp".
 * `awaiting`: bài còn chờ chấm thì chỉ hiện bài đã nộp, không điểm.
 */
export function EssayResult({ essay, awaiting }: { essay: EssayResultData; awaiting: boolean }) {
  const r = essay.review;
  return (
    <div className="flex flex-col gap-3">
      {r ? (
        <div className="flex flex-col gap-1">
          <div className="flex justify-between items-center gap-2.5">
            <span className="text-[11px] font-bold text-ok bg-ok-bg rounded-md px-2 py-[3px] whitespace-nowrap">THẦY ĐÃ CHẤM</span>
            <span className="text-[26px] font-extrabold text-navy">
              {formatScore(r.points)} / {formatScore(r.maxPoints)}
            </span>
          </div>
          {r.steps.map((s, i) => (
            <div key={i} className="border-t border-line-soft py-2.5 flex justify-between gap-2.5 text-sm font-semibold">
              <span className="min-w-0 break-words"><RichText inline text={s.text} /></span>
              <span className={`whitespace-nowrap ${s.points >= s.max ? "text-ok" : "text-warn-ink"}`}>
                {formatScore(s.points)} / {formatScore(s.max)}
              </span>
            </div>
          ))}
          {r.comment && (
            <p className="m-0 bg-tab rounded-[10px] px-3 py-2.5 text-sm break-words">Thầy nhận xét: {r.comment}</p>
          )}
        </div>
      ) : (
        !awaiting && <p className="m-0 text-[13px] text-muted">Thầy chưa chấm câu này.</p>
      )}
      <SubmittedEssay essay={essay} />
    </div>
  );
}
