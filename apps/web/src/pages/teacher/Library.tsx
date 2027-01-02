import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { GRADE_LABELS, TRACKS, TRACK_LABELS, foldVi, type CatalogItem, type CatalogNode, type CatalogNodeClass, type Track } from "@ttc/core";
import { PlaceItemDialog } from "../../components/teacher/PlaceItemDialog";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { catalogKey, flattenTree, nodeClassesKey, nodeItemsKey, pathOf } from "../../lib/catalog";
import { teacherError } from "../../lib/teacher-errors";
import { useIsDesktop } from "../../lib/useMediaQuery";

const BTN = "min-h-11 px-3 rounded-[10px] border border-border bg-white text-ink-2 text-[13px] font-semibold inline-flex items-center justify-center no-underline";
type MobileTab = "tree" | "items" | "classes";

/** Thư viện theo khối (GvThuVien.dc.html): cây mục, nội dung mục, lớp được mở. */
export default function Library() {
  const qc = useQueryClient();
  const desktop = useIsDesktop();
  const nodesQ = useQuery({ queryKey: catalogKey, queryFn: () => api<CatalogNode[]>("/catalog") });
  const nodes = useMemo(() => nodesQ.data ?? [], [nodesQ.data]);
  const [track, setTrack] = useState<Track>("toan10");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>("tree");
  const [search, setSearch] = useState("");
  /** Các mục đang được người dùng mở rộng (mặc định thu gọn khi khối có nhiều mục để cây không cao hàng nghìn px). */
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [allExpanded, setAllExpanded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmItem, setConfirmItem] = useState<string | null>(null);
  const [movingItem, setMovingItem] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trackNodes = useMemo(() => nodes.filter((n) => n.track === track), [nodes, track]);
  const needle = foldVi(search);
  const byId = useMemo(() => new Map(trackNodes.map((n) => [n.id, n])), [trackNodes]);
  const { visibleNodes, searchExpanded } = useMemo(() => {
    if (!needle) return { visibleNodes: trackNodes, searchExpanded: null as Set<string> | null };
    const matched = new Set<string>();
    const ancestors = new Set<string>();
    for (const n of trackNodes) {
      if (foldVi(n.title).includes(needle)) {
        matched.add(n.id);
        let cur = n.parentId ? byId.get(n.parentId) : undefined;
        while (cur && !ancestors.has(cur.id)) {
          ancestors.add(cur.id);
          matched.add(cur.id);
          cur = cur.parentId ? byId.get(cur.parentId) : undefined;
        }
      }
    }
    return { visibleNodes: trackNodes.filter((n) => matched.has(n.id)), searchExpanded: ancestors };
  }, [trackNodes, needle, byId]);

  // Mặc định thu gọn các nhánh có con khi khối lớn (> 20 mục) hoặc khi người dùng chưa bấm Mở hết.
  const expanded = useMemo(() => {
    if (searchExpanded) return searchExpanded;
    if (allExpanded || trackNodes.length <= 20) return new Set(trackNodes.map((n) => n.id));
    return expandedIds;
  }, [searchExpanded, allExpanded, trackNodes, expandedIds]);
  const rows = useMemo(() => flattenTree(visibleNodes, expanded), [visibleNodes, expanded]);
  const selected = trackNodes.find((n) => n.id === selectedId) ?? null;

  const items = useQuery({
    queryKey: nodeItemsKey(selected?.id ?? ""),
    queryFn: () => api<CatalogItem[]>(`/catalog/nodes/${selected!.id}/items`),
    enabled: !!selected,
  });
  const classes = useQuery({
    queryKey: nodeClassesKey(selected?.id ?? ""),
    queryFn: () => api<CatalogNodeClass[]>(`/catalog/nodes/${selected!.id}/classes`),
    enabled: !!selected,
  });

  const refreshAll = () => qc.invalidateQueries({ queryKey: catalogKey });
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setError(null);
    try {
      await fn();
      await refreshAll();
      after?.();
    } catch (e) {
      setError(teacherError(e));
    }
  };

  const addNode = useMutation({
    mutationFn: (title: string) =>
      api<CatalogNode>("/catalog/nodes", { method: "POST", json: selected ? { parentId: selected.id, title } : { track, title } }),
  });
  const toggleClass = (c: CatalogNodeClass) =>
    run(() => api<void>(`/catalog/nodes/${selected!.id}/classes/${c.classId}`, { method: c.opened ? "DELETE" : "PUT" }));

  const toggleExpand = (id: string) => {
    setAllExpanded(false);
    setExpandedIds((prev) => {
      const next = new Set(allExpanded || trackNodes.length <= 20 ? trackNodes.map((n) => n.id) : prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const trackLabel = TRACK_LABELS[track];
  const box = "bg-white border border-line rounded-[14px] p-4 flex flex-col gap-3 min-w-0 box-border";
  const showTree = desktop || mobileTab === "tree";
  const showItems = desktop || mobileTab === "items";
  const showClasses = desktop || mobileTab === "classes";

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Thư viện theo khối</h1>
        <span className="text-sm text-muted">Xếp đề và tài liệu vào đúng mục, rồi mở cho từng lớp</span>
      </div>
      <div className="flex gap-2 flex-wrap" role="group" aria-label="Khối">
        {TRACKS.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={t === track}
            onClick={() => {
              setTrack(t);
              setSelectedId(null);
              setAdding(false);
              setError(null);
              setSearch("");
              setMobileTab("tree");
            }}
            className={`min-h-11 px-4 rounded-[10px] border text-sm font-semibold ${t === track ? "bg-navy text-white border-navy" : "bg-white text-ink-2 border-border"}`}
          >
            {TRACK_LABELS[t]}
          </button>
        ))}
      </div>
      {!desktop && (
        <div role="tablist" aria-label="Khu vực thư viện" className="grid grid-cols-3 gap-1.5 bg-chip p-1 rounded-xl">
          {(
            [
              ["tree", "Danh mục"],
              ["items", "Nội dung"],
              ["classes", "Quyền lớp"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mobileTab === key}
              onClick={() => setMobileTab(key)}
              className={`min-h-11 rounded-lg border-none text-[13px] font-semibold ${mobileTab === key ? "bg-white text-navy shadow-[0_1px_2px_rgba(7,59,82,0.12)]" : "bg-transparent text-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {nodesQ.error && <ErrorBox>{teacherError(nodesQ.error)}</ErrorBox>}
      {error && <ErrorBox>{error}</ErrorBox>}

      <div className="flex flex-wrap gap-4 items-start">
        {showTree && (
          <section aria-label="Cây mục" className={`${box} flex-[1_1_260px] w-full`}>
            <input
              type="search"
              aria-label="Tìm dạng hoặc mục"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhanh chuyên đề / dạng…"
              className="min-h-11 rounded-[10px] border border-border px-3 text-sm box-border w-full"
            />
            {trackNodes.length > 0 && !needle && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAllExpanded(true)}
                  className="text-xs font-semibold text-blue bg-transparent border-none p-0 min-h-8 cursor-pointer"
                >
                  Mở tất cả
                </button>
                <span className="text-xs text-muted self-center">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setAllExpanded(false);
                    setExpandedIds(new Set());
                  }}
                  className="text-xs font-semibold text-muted bg-transparent border-none p-0 min-h-8 cursor-pointer"
                >
                  Thu gọn tất cả
                </button>
              </div>
            )}
            <div className="max-h-[60dvh] lg:max-h-[calc(100dvh-260px)] overflow-y-auto pr-1">
              <ul className="list-none m-0 p-0 flex flex-col gap-0.5">
                {rows.map((r) => (
                  <li key={r.id} style={{ paddingLeft: r.depth * 14 }} className="flex items-center gap-1 min-w-0">
                    {r.hasChildren ? (
                      <button
                        type="button"
                        aria-expanded={expanded.has(r.id)}
                        aria-label={`${expanded.has(r.id) ? "Thu gọn" : "Mở rộng"} ${r.title}`}
                        onClick={() => toggleExpand(r.id)}
                        className="w-8 min-h-11 bg-transparent border-none text-muted shrink-0"
                      >
                        {expanded.has(r.id) ? "▾" : "▸"}
                      </button>
                    ) : (
                      <span className="w-6 shrink-0" />
                    )}
                    <button
                      type="button"
                      aria-current={r.id === selectedId ? "true" : undefined}
                      onClick={() => {
                        setSelectedId(r.id);
                        setAdding(false);
                        setRenaming(null);
                        setConfirmDelete(false);
                        setError(null);
                        if (!desktop) setMobileTab("items");
                      }}
                      className={`flex-1 min-w-0 min-h-11 text-left px-2 rounded-lg border-none text-sm break-words ${r.id === selectedId ? "bg-tab text-navy font-bold" : "bg-transparent text-ink"}`}
                    >
                      {r.title}
                    </button>
                  </li>
                ))}
              </ul>
              {!rows.length && !nodesQ.isPending && (
                <p className="m-0 text-sm text-muted">
                  {needle ? `Không tìm thấy mục nào khớp "${search}".` : `Chưa có mục nào trong ${trackLabel}.`}
                </p>
              )}
            </div>
            {adding ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const title = newTitle.trim();
                  if (!title) return;
                  void run(() => addNode.mutateAsync(title), () => { setAdding(false); setNewTitle(""); });
                }}
              >
                <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} aria-label="Tên mục" placeholder="Ví dụ: Chương 4. Vectơ" className="min-h-11 rounded-[10px] border border-border px-3 text-sm box-border w-full" />
                <div className="flex gap-2">
                  <button type="submit" className="min-h-11 px-4 rounded-[10px] border-none bg-blue text-white text-[13px] font-semibold">Thêm</button>
                  <button type="button" onClick={() => setAdding(false)} className={BTN}>Huỷ</button>
                </div>
              </form>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className={BTN}>
                {selected ? "+ Thêm mục con" : "+ Thêm mục"}
              </button>
            )}
          </section>
        )}

        {showItems && (
          <section aria-label="Nội dung mục" className={`${box} flex-[3_1_320px] w-full`}>
            {!selected ? (
              <p className="m-0 text-sm text-muted">Chọn một mục {desktop ? "ở bên trái" : "ở tab Danh mục"} để xếp đề và tài liệu.</p>
            ) : (
              <>
                <nav aria-label="Đường dẫn" className="text-[13px] text-muted break-words">
                  {pathOf(trackNodes, selected.id, track).join(" › ")}
                </nav>
                <div className="flex items-center gap-2 flex-wrap">
                  {renaming === selected.id ? (
                    <form
                      className="flex gap-2 flex-1 min-w-0"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const title = newTitle.trim();
                        if (title) void run(() => api(`/catalog/nodes/${selected.id}`, { method: "PATCH", json: { title } }), () => setRenaming(null));
                      }}
                    >
                      <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} aria-label="Tên mới" className="min-h-11 flex-1 min-w-0 rounded-[10px] border border-border px-3 text-sm" />
                      <button type="submit" className="min-h-11 px-4 rounded-[10px] border-none bg-blue text-white text-[13px] font-semibold">Lưu</button>
                      <button type="button" onClick={() => setRenaming(null)} className={BTN}>Huỷ</button>
                    </form>
                  ) : (
                    <>
                      <h2 className="m-0 text-xl text-navy flex-1 min-w-0 break-words">{selected.title}</h2>
                      <button type="button" onClick={() => { setRenaming(selected.id); setNewTitle(selected.title); }} className={BTN}>Đổi tên</button>
                      {confirmDelete ? (
                        <>
                          <button type="button" onClick={() => void run(() => api<void>(`/catalog/nodes/${selected.id}`, { method: "DELETE" }), () => { setSelectedId(null); setConfirmDelete(false); })} className="min-h-11 px-3 rounded-[10px] border-none bg-bad text-white text-[13px] font-semibold">Xác nhận xoá mục</button>
                          <button type="button" onClick={() => setConfirmDelete(false)} className={BTN}>Huỷ</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setConfirmDelete(true)} className={`${BTN} text-bad`}>Xoá mục</button>
                      )}
                    </>
                  )}
                </div>
                <button type="button" onClick={() => setPlacing(true)} className="min-h-11 px-4 rounded-[10px] border-none bg-blue text-white text-sm font-semibold self-start">
                  + Xếp đề hoặc tài liệu
                </button>
                <ul className="list-none m-0 p-0 flex flex-col gap-2">
                  {(items.data ?? []).map((it) => (
                    <li key={it.id} className="border border-line rounded-[10px] px-3 py-2 flex flex-col gap-2 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="flex-1 min-w-[140px] break-words text-sm font-semibold text-ink">{it.title}</span>
                        <span className="bg-chip text-ink-2 rounded-md px-2 py-[3px] text-xs font-semibold shrink-0">{it.badge}</span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {it.kind === "exam" && it.examId && (
                          <>
                            <Link to={`/teacher/exams/${it.examId}`} className={`${BTN} text-navy hover:text-navy`}>
                              Xem đề
                            </Link>
                            <Link to={`/teacher/exams/${it.examId}?edit=1`} className={`${BTN} text-blue hover:text-blue`}>
                              Sửa đề
                            </Link>
                            <Link to={`/teacher/assign?exam=${it.examId}`} className={`${BTN} text-ok hover:text-ok`}>
                              Giao đề
                            </Link>
                          </>
                        )}
                        {it.kind === "document" && it.documentId && (
                          <a href={`/api/v1/documents/${it.documentId}/file`} target="_blank" rel="noreferrer" className={`${BTN} text-blue hover:text-blue`}>
                            Mở tài liệu
                          </a>
                        )}
                        {movingItem === it.id ? (
                          <select
                            aria-label={`Chuyển ${it.title} sang mục`}
                            defaultValue=""
                            onChange={(e) => {
                              const nodeId = e.target.value;
                              if (nodeId) void run(() => api(`/catalog/items/${it.id}`, { method: "PATCH", json: { nodeId } }), () => setMovingItem(null));
                            }}
                            className="min-h-11 rounded-[10px] border border-border px-2 text-sm max-w-full min-w-0"
                          >
                            <option value="" disabled>Chọn mục…</option>
                            {trackNodes.filter((n) => n.id !== it.nodeId).map((n) => (
                              <option key={n.id} value={n.id}>{pathOf(trackNodes, n.id, track).slice(1).join(" › ")}</option>
                            ))}
                          </select>
                        ) : (
                          <button type="button" onClick={() => setMovingItem(it.id)} className={BTN}>Chuyển mục</button>
                        )}
                        {confirmItem === it.id ? (
                          <>
                            <button type="button" onClick={() => void run(() => api<void>(`/catalog/items/${it.id}`, { method: "DELETE" }), () => setConfirmItem(null))} className="min-h-11 px-3 rounded-[10px] border-none bg-bad text-white text-[13px] font-semibold">Xác nhận gỡ</button>
                            <button type="button" onClick={() => setConfirmItem(null)} className={BTN}>Huỷ</button>
                          </>
                        ) : (
                          <button type="button" onClick={() => setConfirmItem(it.id)} className={`${BTN} text-bad`} aria-label={`Gỡ ${it.title}`}>Gỡ</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {items.data && !items.data.length && <p className="m-0 text-sm text-muted">Mục này chưa có đề hay tài liệu.</p>}
              </>
            )}
          </section>
        )}

        {showClasses && (
          <section aria-label="Lớp được mở" className={`${box} flex-[1_1_240px] w-full`}>
            <h2 className="m-0 text-base text-navy">Mở mục này cho lớp</h2>
            {!selected ? (
              <p className="m-0 text-sm text-muted">Chọn một mục để mở cho lớp.</p>
            ) : classes.data && !classes.data.length ? (
              <p className="m-0 text-sm text-muted">{`Chưa có lớp nào thuộc khối xem ${trackLabel}. Chọn khối cho lớp ở trang chi tiết lớp.`}</p>
            ) : (
              <div className="flex flex-col gap-1">
                {(classes.data ?? []).map((c) => (
                  <label key={c.classId} className="flex items-center gap-2 min-h-11 text-sm">
                    <input type="checkbox" checked={c.opened} onChange={() => void toggleClass(c)} className="w-5 h-5" />
                    {`${c.name} · ${GRADE_LABELS[c.grade]}`}
                  </label>
                ))}
              </div>
            )}
            <p className="m-0 text-xs text-muted">{`Mở một mục là mở cả các mục con. Ở đây chỉ hiện lớp có khối được xem ${trackLabel}.`}</p>
          </section>
        )}
      </div>
      {placing && selected && <PlaceItemDialog nodeId={selected.id} onClose={() => setPlacing(false)} />}
    </>
  );
}
