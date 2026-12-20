import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DOC_CATEGORIES, foldVi, type StudentDocument } from "@ttc/core";
import { api } from "../../lib/api";
import { formatBytes, safeHttpUrl } from "../../lib/format";
import { studentError } from "../../lib/student-errors";

const WEEK_MS = 7 * 86_400_000;

function subLine(d: StudentDocument): string {
  if (d.kind === "video") return ["YouTube", d.videoMinutes != null ? `${d.videoMinutes} phút` : null, d.audience].filter(Boolean).join(" · ");
  return [d.pageCount != null ? `${d.pageCount} trang` : null, d.bytes != null ? formatBytes(d.bytes) : null, d.audience]
    .filter(Boolean)
    .join(" · ");
}

function Card({ d }: { d: StudentDocument }) {
  const pdf = d.kind === "pdf";
  const href = pdf ? d.fileUrl : safeHttpUrl(d.videoUrl);
  const body = (
    <>
      <span
        className={`flex-none w-11 h-[52px] rounded-md text-[11px] font-extrabold flex items-center justify-center ${pdf ? "bg-bad-bg text-bad" : "bg-tab text-navy-2"}`}
      >
        {pdf ? "PDF" : "VIDEO"}
      </span>
      <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
        <span className="text-sm font-semibold">{d.title}</span>
        <span className="text-xs text-muted">{subLine(d)}</span>
      </span>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1F6FB2" strokeWidth="2" aria-hidden="true">
        <path d={pdf ? "M12 4v11M7 10l5 5 5-5M5 20h14" : "M7 17L17 7M9 7h8v8"} />
      </svg>
    </>
  );
  const cls = "bg-white rounded-xl p-3 flex gap-3 items-center text-ink no-underline min-h-11";
  return href ? (
    <a href={href} target="_blank" rel="noopener" className={cls}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Tài liệu của học sinh (HsTaiLieu.dc.html). */
export default function Documents() {
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["me", "documents"], queryFn: () => api<StudentDocument[]>("/me/documents") });

  const items = q.data ?? [];
  const cats = DOC_CATEGORIES.filter((c) => items.some((d) => d.category === c));
  const term = foldVi(search);
  const shown = items.filter((d) => (!cat || d.category === cat) && (!term || foldVi(d.title).includes(term)));
  const cutoff = Date.now() - WEEK_MS;
  const fresh = shown.filter((d) => new Date(d.createdAt).getTime() >= cutoff);
  const older = shown.filter((d) => new Date(d.createdAt).getTime() < cutoff);

  const chip = (on: boolean) =>
    `min-h-[34px] px-3 rounded-full text-[13px] ${on ? "border-none bg-navy text-white font-semibold" : "border border-border bg-white text-ink"}`;

  return (
    <div className="flex-1 flex flex-col min-h-0 lg:w-full lg:mx-auto lg:max-w-[900px]">
      <header className="bg-white border-b border-line px-4 pt-[18px] pb-3.5 flex flex-col gap-3">
        <h1 className="m-0 text-xl font-extrabold text-navy">Tài liệu</h1>
        <label className="flex items-center gap-2 h-11 border border-border rounded-[10px] px-3">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#52646F" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input
            aria-label="Tìm tài liệu"
            placeholder="Tìm tài liệu"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border-none outline-none text-sm flex-1 min-w-0"
          />
        </label>
        {cats.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            <button type="button" aria-pressed={cat === null} onClick={() => setCat(null)} className={chip(cat === null)}>
              Tất cả
            </button>
            {cats.map((c) => (
              <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(cat === c ? null : c)} className={chip(cat === c)}>
                {c}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="flex-1 overflow-auto bg-bg px-4 py-3.5 flex flex-col gap-2.5">
        {q.isPending ? (
          <p className="text-sm text-muted text-center m-0">Đang tải…</p>
        ) : q.error ? (
          <div role="alert" className="text-sm text-bad text-center flex flex-col gap-2 items-center">
            {studentError(q.error)}
            <button type="button" onClick={() => q.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
              Thử lại
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted text-center m-0">Thầy chưa đăng tài liệu nào.</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted text-center m-0">Không có tài liệu nào khớp.</p>
        ) : (
          <>
            {fresh.length > 0 && (
              <>
                <span className="text-xs font-bold text-muted">MỚI TUẦN NÀY</span>
                {fresh.map((d) => (
                  <Card key={d.id} d={d} />
                ))}
              </>
            )}
            {older.length > 0 && (
              <>
                <span className={`text-xs font-bold text-muted ${fresh.length > 0 ? "mt-1.5" : ""}`}>TRƯỚC ĐÓ</span>
                {older.map((d) => (
                  <Card key={d.id} d={d} />
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
