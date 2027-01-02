import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { entryFilter, type LibraryDocument, type LibraryExam, type LibraryFilter, type StudentLibraryNode } from "@ttc/core";
import { formatDayMonthTime, formatScore, safeHttpUrl } from "../../lib/format";
import { studentError } from "../../lib/student-errors";
import { useStartLibraryExam } from "../../lib/library";

const BADGE = "text-[11px] font-bold rounded-md px-2 py-[3px] text-navy-2 bg-tab whitespace-nowrap";
const ROW = "bg-white rounded-xl p-3 flex flex-wrap gap-x-3 gap-y-1.5 items-center text-ink no-underline min-h-11 box-border w-full min-w-0 text-left border-none shadow-[0_1px_2px_rgba(7,59,82,0.08)]";

const HL = " ring-2 ring-blue";

function DocRow({ d, hl }: { d: LibraryDocument; hl: boolean }) {
  const pdf = d.kind === "pdf";
  const href = pdf ? d.fileUrl : safeHttpUrl(d.videoUrl);
  const sub = pdf
    ? `${d.category} · PDF${d.pageCount != null ? `, ${d.pageCount} trang` : ""}`
    : `YouTube${d.videoMinutes != null ? ` · ${d.videoMinutes} phút` : ""}`;
  const body = (
    <>
      <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
        <span className="text-sm font-semibold break-words">{d.title}</span>
        <span className="text-xs text-muted">{sub}</span>
      </span>
      <span className={BADGE}>{d.badge}</span>
      <span className="text-[13px] font-semibold text-blue whitespace-nowrap">Đọc ›</span>
    </>
  );
  const cls = ROW + (hl ? HL : "");
  return href ? (
    <a id={`item-${d.itemId}`} href={href} target="_blank" rel="noopener" className={cls} aria-current={hl || undefined}>
      {body}
    </a>
  ) : (
    <div id={`item-${d.itemId}`} className={cls} aria-current={hl || undefined}>{body}</div>
  );
}

function ExamRow({ e, onStart, busy, hl }: { e: LibraryExam; onStart: (e: LibraryExam) => void; busy: boolean; hl: boolean }) {
  const meta = `${e.questionCount} câu · ${e.durationMinutes ? `${e.durationMinutes} phút` : "không giới hạn giờ"}`;
  const action = e.current
    ? `${e.current.answered}/${e.questionCount} câu · ${e.purpose === "practice" ? "Ôn tiếp" : "Làm tiếp"} ›`
    : e.best
      ? `Làm lại › · tốt nhất ${formatScore(e.best.score)}/${formatScore(e.best.maxScore)}`
      : "Bắt đầu ›";
  return (
    <button id={`item-${e.itemId}`} type="button" disabled={busy} onClick={() => onStart(e)} aria-current={hl || undefined} className={`${ROW} cursor-pointer${hl ? HL : ""}`}>
      <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
        <span className="text-sm font-semibold break-words">{e.title}</span>
        <span className="text-xs text-muted">{meta}</span>
      </span>
      <span className={BADGE}>{e.badge}</span>
      <span className="text-[13px] font-semibold text-blue whitespace-nowrap">{action}</span>
    </button>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2 min-w-0">
      <h2 className="m-0 text-base text-navy">{title}</h2>
      {hint && <span className="text-xs text-muted -mt-1">{hint}</span>}
      {children}
    </section>
  );
}

/** Mục con, thẻ kiểm tra lấy điểm, tài liệu, ôn theo bài, tự kiểm tra của một mục (HsThuVien / HsThuVienMayTinh). */
export function LibraryEntries({ node, filter }: { node: StudentLibraryNode; filter: LibraryFilter }) {
  const start = useStartLibraryExam();
  // Kết quả tìm kiếm trỏ tới `?item=`: tô sáng và cuộn tới đúng dòng.
  const highlight = useSearchParams()[0].get("item");
  useEffect(() => {
    if (highlight) document.getElementById(`item-${highlight}`)?.scrollIntoView?.({ block: "center" });
  }, [highlight, node.node.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keep = (f: Exclude<LibraryFilter, "all">) => filter === "all" || filter === f;
  const docs = node.documents.filter((d) => keep(entryFilter({ kind: "document", category: d.category })));
  const practice = keep(entryFilter({ kind: "exam", purpose: "practice" })) ? node.practice : [];
  const selftest = keep(entryFilter({ kind: "exam", purpose: "selftest" })) ? node.selftest : [];
  const graded = keep("de-thi") ? node.graded : [];

  async function onStart(e: LibraryExam) {
    setBusy(true);
    setError(null);
    try {
      await start(e.itemId);
    } catch (err) {
      setError(studentError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 min-w-0">
      {error && <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">{error}</div>}
      {node.children.length > 0 && filter === "all" && (
        <ul className="list-none m-0 p-0 flex flex-col gap-2">
          {node.children.map((c) => (
            <li key={c.id}>
              {c.opened ? (
                <Link to={`/library/${c.id}`} className={ROW}>
                  <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
                    <span className="text-sm font-semibold break-words">{c.title}</span>
                    <span className="text-xs text-muted">{`${c.counts.documents} tài liệu · ${c.counts.practice} bộ ôn`}</span>
                  </span>
                  <span className="text-muted" aria-hidden="true">›</span>
                </Link>
              ) : (
                <div className={`${ROW} opacity-60`}>{c.title}</div>
              )}
            </li>
          ))}
        </ul>
      )}
      {graded.map((a) => (
        <div key={a.id} className="bg-navy text-white rounded-[14px] p-4 flex flex-col gap-2">
          <span className="text-xs text-side-sub font-semibold">
            {`KIỂM TRA LẤY ĐIỂM${a.dueAt ? ` · hạn ${formatDayMonthTime(a.dueAt)}` : ""}`}
          </span>
          <span className="text-[17px] font-bold break-words">{a.examTitle}</span>
          <Link
            to={a.state === "done" && a.best ? `/attempts/${a.best.attemptId}/result` : `/assignments/${a.id}`}
            className="self-start bg-white text-navy hover:text-navy rounded-lg px-4 py-2.5 min-h-11 inline-flex items-center text-sm font-bold no-underline"
          >
            {a.state === "done" && a.best ? "Xem kết quả" : "Vào làm"}
          </Link>
        </div>
      ))}
      {docs.length > 0 && (
        <Section title="Tài liệu">
          {docs.map((d) => (
            <DocRow key={d.itemId} d={d} hl={d.itemId === highlight} />
          ))}
        </Section>
      )}
      {practice.length > 0 && (
        <Section title="Ôn theo bài" hint="Làm không giới hạn, xem lời giải ngay">
          {practice.map((e) => (
            <ExamRow key={e.itemId} e={e} onStart={onStart} busy={busy} hl={e.itemId === highlight} />
          ))}
        </Section>
      )}
      {selftest.length > 0 && (
        <Section title="Tự kiểm tra và thi thử" hint="Máy chấm ngay, không tính vào bảng điểm lớp">
          {selftest.map((e) => (
            <ExamRow key={e.itemId} e={e} onStart={onStart} busy={busy} hl={e.itemId === highlight} />
          ))}
        </Section>
      )}
      {!node.children.length && !docs.length && !practice.length && !selftest.length && !graded.length && (
        <p className="m-0 text-sm text-muted">{filter === "all" ? "Mục này chưa có nội dung." : "Không có nội dung thuộc loại này."}</p>
      )}
    </div>
  );
}
