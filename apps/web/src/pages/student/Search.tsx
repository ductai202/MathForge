import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router";
import { LIBRARY_FILTERS, type LibraryFilter, type LibrarySearchResult } from "@ttc/core";
import { api } from "../../lib/api";
import { studentError } from "../../lib/student-errors";
import { useIsDesktop } from "../../lib/useMediaQuery";

const isFilter = (v: string | null): v is LibraryFilter => LIBRARY_FILTERS.some((f) => f.key === v);

/** Tìm trong thư viện (HsTimKiem / HsTimKiemMayTinh). */
export default function Search() {
  const desktop = useIsDesktop();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const filterParam = params.get("filter");
  const filter: LibraryFilter = isFilter(filterParam) ? filterParam : "all";
  const [text, setText] = useState(params.get("q") ?? "");

  // Gõ ở ô của điện thoại: đợi 250 ms rồi mới đổi URL (và gọi API).
  useEffect(() => {
    if (text.trim() === q) return;
    const t = setTimeout(() => {
      setParams((p) => {
        const n = new URLSearchParams(p);
        if (text.trim()) n.set("q", text.trim());
        else n.delete("q");
        return n;
      }, { replace: true });
    }, 250);
    return () => clearTimeout(t);
  }, [text, q, setParams]);

  const enabled = q.length >= 2;
  const res = useQuery({
    queryKey: ["library", "search", q, filter],
    enabled,
    retry: false,
    queryFn: () => api<LibrarySearchResult>(`/me/library/search?q=${encodeURIComponent(q)}&filter=${filter}`),
  });
  const hits = res.data?.hits ?? [];

  const chips = (
    <div className="flex gap-2 flex-wrap" role="group" aria-label="Lọc theo loại">
      {LIBRARY_FILTERS.map((f) => (
        <button
          key={f.key}
          type="button"
          aria-pressed={filter === f.key}
          onClick={() =>
            setParams((p) => {
              const n = new URLSearchParams(p);
              n.set("filter", f.key);
              return n;
            }, { replace: true })
          }
          className={`min-h-9 px-3.5 rounded-full text-[13px] border ${filter === f.key ? "bg-navy text-white font-semibold border-navy" : "bg-white text-ink border-border"}`}
        >
          {f.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex-1 flex flex-col bg-bg min-h-0">
      {desktop ? (
        <h1 className="m-0 mb-3 text-2xl text-navy break-words">{`Kết quả cho “${q}”`}</h1>
      ) : (
        <header className="bg-white px-2 py-2 flex items-center gap-1 border-b border-line">
          <button type="button" aria-label="Quay lại" onClick={() => navigate(-1)} className="w-11 h-11 bg-transparent border-none text-navy flex items-center justify-center">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Tìm bài, đề, sách"
            placeholder="Tìm bài, đề, sách"
            className="flex-1 min-w-0 h-11 rounded-[10px] border border-border px-3 text-[15px] box-border"
          />
        </header>
      )}
      <div className="p-4 lg:p-0 flex flex-col gap-3 min-w-0">
        {chips}
        {!enabled ? (
          <p className="m-0 text-sm text-muted">Gõ ít nhất 2 chữ để tìm.</p>
        ) : res.isPending ? (
          <p role="status" className="m-0 text-sm text-muted">Đang tìm…</p>
        ) : res.error ? (
          <p role="alert" className="m-0 text-sm text-bad">{studentError(res.error)}</p>
        ) : hits.length === 0 ? (
          <p className="m-0 text-sm text-muted">Không tìm thấy bài nào khớp.</p>
        ) : (
          <>
            <p className="m-0 text-xs text-muted">{`${hits.length} kết quả · chỉ tìm trong phần lớp của em được xem`}</p>
            <ul className="list-none m-0 p-0 flex flex-col gap-2">
              {hits.map((h) => (
                <li key={`${h.type}:${h.itemId ?? h.nodeId}`}>
                  <Link to={h.itemId ? `/library/${h.nodeId}?item=${h.itemId}` : `/library/${h.nodeId}`} className="bg-white rounded-xl p-3 flex flex-col gap-1.5 text-ink no-underline shadow-[0_1px_2px_rgba(7,59,82,0.08)] min-w-0">
                    <nav aria-label="Đường dẫn" className="text-xs text-muted break-words">
                      {h.path.join(" › ")}
                    </nav>
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="flex-1 min-w-0 text-sm font-semibold break-words">{h.title}</span>
                      <span className="text-[11px] font-bold rounded-md px-2 py-[3px] text-navy-2 bg-tab whitespace-nowrap">{h.badge}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
