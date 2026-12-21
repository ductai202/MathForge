import { useMemo } from "react";
import { Link, matchPath, useLocation, useNavigate, useSearchParams } from "react-router";
import { TRACKS, type StudentCatalogNode } from "@ttc/core";
import { flattenTree } from "../../lib/catalog";
import { pickTrack, useLibraryTree } from "../../lib/library";

const LOCK = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

/** Thanh danh mục bên trái từ `lg`: 5 khối và cây mục (HsThuVienMayTinh). */
export function LibraryAside() {
  const tree = useLibraryTree();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const nodeId = matchPath("/library/:nodeId", pathname)?.params.nodeId;
  const track = tree.data ? pickTrack(tree.data, nodeId, params.get("track")) : null;
  const rows = useMemo(() => {
    if (!tree.data || !track) return [];
    const inTrack = tree.data.nodes.filter((n) => n.track === track);
    return flattenTree<StudentCatalogNode>(inTrack, new Set(inTrack.map((n) => n.id)));
  }, [tree.data, track]);

  if (!tree.data) return <span className="text-sm text-muted">Đang tải…</span>;
  return (
    <div className="flex flex-col gap-3 bg-white rounded-xl p-3 box-border">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Khối">
        {TRACKS.map((t) => {
          const info = tree.data.tracks.find((x) => x.track === t);
          const label = info?.label ?? t;
          return info?.unlocked ? (
            <button
              key={t}
              type="button"
              aria-pressed={t === track}
              onClick={() => navigate(`/library?track=${t}`)}
              className={`min-h-9 px-3 rounded-lg border text-[13px] font-semibold ${t === track ? "bg-navy text-white border-navy" : "bg-white text-ink border-border"}`}
            >
              {label}
            </button>
          ) : (
            <button
              key={t}
              type="button"
              aria-disabled="true"
              aria-label={`${label}, chưa được mở`}
              className="min-h-9 px-3 rounded-lg border border-line bg-chip text-muted text-[13px] opacity-60 inline-flex items-center gap-1 cursor-not-allowed"
            >
              {label}
              {LOCK}
            </button>
          );
        })}
      </div>
      <nav aria-label="Cây mục" className="flex flex-col gap-0.5">
        {rows.map((r) => {
          const pad = { paddingLeft: 8 + r.depth * 14 };
          return r.opened ? (
            <Link
              key={r.id}
              to={`/library/${r.id}`}
              aria-current={r.id === nodeId ? "page" : undefined}
              style={pad}
              className={`min-h-9 py-1.5 pr-2 rounded-lg text-[13px] no-underline flex items-center break-words ${r.id === nodeId ? "bg-tab text-navy font-bold" : "text-ink"}`}
            >
              {r.title}
            </Link>
          ) : (
            <span key={r.id} style={pad} className="min-h-9 py-1.5 pr-2 text-[13px] text-muted flex items-center gap-1 break-words">
              {r.title}
            </span>
          );
        })}
      </nav>
      <p className="m-0 text-xs text-muted flex items-center gap-1.5">{LOCK}Mục có khoá là chưa được thầy mở cho lớp của em.</p>
    </div>
  );
}
