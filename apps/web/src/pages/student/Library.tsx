import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { LIBRARY_FILTERS, foldVi, type LibraryFilter, type StudentLibraryNode, type StudentLibraryTree, type Track } from "@ttc/core";
import { LibraryEntries } from "../../components/student/LibraryEntries";
import { LibraryNotFound } from "../../components/student/LibraryNotFound";
import { api, ApiError } from "../../lib/api";
import { libraryNodeKey, pickTrack, topNodes, useLibraryTree } from "../../lib/library";
import { studentError } from "../../lib/student-errors";
import { useIsDesktop } from "../../lib/useMediaQuery";

const NO_GRADE = "Lớp của em chưa được chọn khối. Em nhắn thầy để mở thư viện.";
const NO_NODES = "Thầy chưa mở mục nào trong khối này.";

function useNode(id: string | undefined) {
  return useQuery({
    queryKey: libraryNodeKey(id ?? ""),
    queryFn: () => api<StudentLibraryNode>(`/me/library/nodes/${id}`),
    enabled: !!id,
    retry: false,
  });
}
const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;

function Crumbs({ path }: { path: string[] }) {
  return (
    <nav aria-label="Đường dẫn" className="text-xs text-muted break-words">
      {path.join(" › ")}
    </nav>
  );
}

function Chips({ value, onChange }: { value: LibraryFilter; onChange: (f: LibraryFilter) => void }) {
  return (
    <div className="flex gap-2 flex-wrap" role="group" aria-label="Lọc theo loại">
      {LIBRARY_FILTERS.map((f) => (
        <button
          key={f.key}
          type="button"
          aria-pressed={value === f.key}
          onClick={() => onChange(f.key)}
          className={`min-h-9 px-3.5 rounded-full text-[13px] border ${value === f.key ? "bg-navy text-white font-semibold border-navy" : "bg-white text-ink border-border"}`}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

function TrackButtons({ tree, track, onPick }: { tree: StudentLibraryTree; track: Track | null; onPick: (t: Track) => void }) {
  return (
    <div className="flex gap-1.5 flex-wrap" role="group" aria-label="Khối">
      {tree.tracks.map((t) =>
        t.unlocked ? (
          <button
            key={t.track}
            type="button"
            aria-pressed={t.track === track}
            onClick={() => onPick(t.track)}
            className={`min-h-11 px-3.5 rounded-[10px] border text-[13px] font-semibold ${t.track === track ? "bg-navy text-white border-navy" : "bg-white text-ink border-border"}`}
          >
            {t.label}
          </button>
        ) : (
          <button
            key={t.track}
            type="button"
            aria-disabled="true"
            aria-label={`${t.label}, chưa được mở`}
            className="min-h-11 px-3.5 rounded-[10px] border border-line bg-chip text-muted text-[13px] opacity-60 inline-flex items-center gap-1 cursor-not-allowed"
          >
            {t.label}
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="5" y="11" width="14" height="9" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
          </button>
        ),
      )}
    </div>
  );
}

/** Một mục gốc trên điện thoại: bấm để mở, nội dung tải khi mở. */
function PhoneSection({ id, title, open, onToggle }: { id: string; title: string; open: boolean; onToggle: () => void }) {
  const q = useNode(open ? id : undefined);
  return (
    <section className="bg-white rounded-xl shadow-[0_1px_2px_rgba(7,59,82,0.08)] overflow-hidden">
      <button type="button" aria-expanded={open} onClick={onToggle} className="w-full min-h-12 px-4 py-3 bg-transparent border-none flex items-center gap-2 text-left text-[15px] font-semibold text-navy">
        <span className="flex-1 min-w-0 break-words">{title}</span>
        <span aria-hidden="true" className="text-muted">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="px-3 pb-3 flex flex-col gap-3 bg-bg pt-3">
          {q.isPending ? (
            <span className="text-sm text-muted">Đang tải…</span>
          ) : q.error ? (
            <span role="alert" className="text-sm text-bad">{isNotFound(q.error) ? "Nội dung này chưa được mở cho lớp của em." : studentError(q.error)}</span>
          ) : (
            <>
              <Crumbs path={q.data.node.path} />
              <LibraryEntries node={q.data} filter="all" />
            </>
          )}
        </div>
      )}
    </section>
  );
}

function PhoneHeader({ tree, track, onPick }: { tree: StudentLibraryTree; track: Track | null; onPick: (t: Track) => void }) {
  return (
    <header className="bg-white px-4 py-3.5 flex flex-col gap-3 border-b border-line">
      <div className="flex items-center gap-3">
        <h1 className="m-0 text-[17px] text-navy flex-1">Thư viện</h1>
        <Link to="/search" className="min-h-11 px-3 rounded-[10px] bg-tab text-navy hover:text-navy text-[13px] font-semibold inline-flex items-center no-underline">
          Tìm bài, đề, sách
        </Link>
      </div>
      <TrackButtons tree={tree} track={track} onPick={onPick} />
    </header>
  );
}

function Phone({ tree, nodeId, track, onPick }: { tree: StudentLibraryTree; nodeId?: string; track: Track | null; onPick: (t: Track) => void }) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const single = useNode(nodeId);
  const tops = track ? topNodes(tree, track) : [];
  const needle = foldVi(search);
  const inTrackOpened = track ? tree.nodes.filter((n) => n.track === track && n.opened) : [];
  const filteredNodes = needle
    ? inTrackOpened.filter((n) => foldVi(n.title).includes(needle))
    : tops;
  if (nodeId) {
    if (single.isError && isNotFound(single.error)) return <LibraryNotFound />;
    return (
      <div className="flex-1 flex flex-col bg-bg min-h-0">
        <header className="bg-white px-2 py-2 flex items-center gap-1 border-b border-line">
          <button type="button" aria-label="Quay lại" onClick={() => (location.key === "default" ? navigate("/library", { replace: true }) : navigate(-1))} className="w-11 h-11 bg-transparent border-none text-navy flex items-center justify-center">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <h1 className="m-0 text-base text-navy break-words min-w-0">{single.data?.node.title ?? "Thư viện"}</h1>
        </header>
        <div className="p-4 flex flex-col gap-3">
          {single.isPending ? (
            <span className="text-sm text-muted">Đang tải…</span>
          ) : single.error ? (
            <span role="alert" className="text-sm text-bad">{studentError(single.error)}</span>
          ) : (
            <>
              <Crumbs path={single.data.node.path} />
              <LibraryEntries node={single.data} filter="all" />
            </>
          )}
        </div>
      </div>
    );
  }
  const noTrack = !tree.tracks.some((t) => t.unlocked);
  return (
    <div className="flex-1 flex flex-col bg-bg min-h-0">
      <PhoneHeader tree={tree} track={track} onPick={(t) => { setSearch(""); onPick(t); }} />
      <div className="p-4 flex flex-col gap-3 min-h-0 flex-1">
        {!noTrack && inTrackOpened.length > 0 && (
          <input
            type="search"
            aria-label="Tìm nhanh dạng hoặc mục"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm nhanh dạng hoặc chuyên đề…"
            className="min-h-11 rounded-[10px] border border-border bg-white px-3 text-sm box-border w-full"
          />
        )}
        {noTrack ? (
          <p className="m-0 text-sm text-muted">{NO_GRADE}</p>
        ) : tops.length === 0 ? (
          <p className="m-0 text-sm text-muted">{NO_NODES}</p>
        ) : filteredNodes.length === 0 ? (
          <p className="m-0 text-sm text-muted">{`Không tìm thấy mục nào khớp "${search}".`}</p>
        ) : needle ? (
          <div className="max-h-[65dvh] overflow-y-auto flex flex-col gap-2 pr-0.5">
            {filteredNodes.map((n) => (
              <Link
                key={n.id}
                to={`/library/${n.id}`}
                className="bg-white rounded-xl px-4 py-3 min-h-12 flex items-center gap-2 text-ink no-underline shadow-[0_1px_2px_rgba(7,59,82,0.08)]"
              >
                <span className="flex-1 min-w-0 text-sm font-semibold break-words">{n.title}</span>
                <span aria-hidden="true" className="text-muted">›</span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="max-h-[65dvh] overflow-y-auto flex flex-col gap-2.5 pr-0.5">
            {tops.map((n) => (
              <PhoneSection
                key={n.id}
                id={n.id}
                title={n.title}
                open={openIds.has(n.id)}
                onToggle={() => setOpenIds((s) => { const x = new Set(s); if (x.has(n.id)) x.delete(n.id); else x.add(n.id); return x; })}
              />
            ))}
          </div>
        )}
        <Link to="/docs" className="text-[13px] font-semibold self-start min-h-11 inline-flex items-center">
          Tài liệu khác của thầy
        </Link>
      </div>
    </div>
  );
}

function DesktopNode({ id }: { id: string }) {
  const q = useNode(id);
  const [filter, setFilter] = useState<LibraryFilter>("all");
  if (q.isPending) return <span className="text-sm text-muted">Đang tải…</span>;
  if (q.error) return isNotFound(q.error) ? <LibraryNotFound /> : <div role="alert" className="text-sm text-bad">{studentError(q.error)}</div>;
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <Crumbs path={q.data.node.path} />
      <h1 className="m-0 text-2xl text-navy break-words">{q.data.node.title}</h1>
      <Chips value={filter} onChange={setFilter} />
      <LibraryEntries node={q.data} filter={filter} />
      <Link to="/docs" className="text-[13px] font-semibold self-start">Tài liệu khác của thầy</Link>
    </div>
  );
}

/** Thư viện của học sinh (HsThuVien / HsThuVienMayTinh). */
export default function Library() {
  const { nodeId } = useParams();
  const [params, setParams] = useSearchParams();
  const desktop = useIsDesktop();
  const tree = useLibraryTree();

  if (tree.isPending) return <p role="status" className="p-6 text-sm text-muted">Đang tải…</p>;
  if (tree.error || !tree.data) return <p role="alert" className="p-6 text-sm text-bad">Không tải được thư viện. {studentError(tree.error)}</p>;
  const track = pickTrack(tree.data, nodeId, params.get("track"));
  const onPick = (t: Track) => setParams({ track: t });

  if (!desktop) return <Phone tree={tree.data} nodeId={nodeId} track={track} onPick={onPick} />;
  if (nodeId) return <DesktopNode key={nodeId} id={nodeId} />;
  if (!tree.data.tracks.some((t) => t.unlocked)) return <p className="m-0 text-sm text-muted">{NO_GRADE}</p>;
  const first = track ? topNodes(tree.data, track)[0] : undefined;
  if (first) return <Navigate to={`/library/${first.id}`} replace />;
  return <p className="m-0 text-sm text-muted">{NO_NODES}</p>;
}
