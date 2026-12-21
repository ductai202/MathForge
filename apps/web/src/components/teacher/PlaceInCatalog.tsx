import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { foldVi, trackFromLabel, TRACKS, TRACK_LABELS, type CatalogNode, type CatalogPurpose, type Track } from "@ttc/core";
import { api } from "../../lib/api";
import { catalogKey, pathOf, PURPOSE_OPTIONS } from "../../lib/catalog";
import { teacherError } from "../../lib/teacher-errors";
import { ErrorBox } from "./ErrorBox";
import { ExposedDialog, exposedReason, type ExposedReason } from "./ExposedDialog";

const NEW = "__new__";

/** Ô "Xếp vào mục" ở xem trước đề và tài liệu (GvXepMuc.dc.html). */
export function PlaceInCatalog(p: {
  target: { examId: string } | { documentId: string };
  suggestedPath?: string[] | null;
  published?: boolean;
  onPublish?: (force: boolean) => Promise<void>;
}) {
  const qc = useQueryClient();
  const isExam = "examId" in p.target;
  const nodesQ = useQuery({ queryKey: catalogKey, queryFn: () => api<CatalogNode[]>("/catalog") });
  const nodes = nodesQ.data ?? [];

  const suggestedTrack = p.suggestedPath ? trackFromLabel(p.suggestedPath[0] ?? "") : null;
  const suggestedTitles = p.suggestedPath && suggestedTrack ? p.suggestedPath.slice(1) : [];
  const suggestedNode = (() => {
    if (!suggestedTrack || !suggestedTitles.length) return null;
    let parent: string | null = null;
    for (const t of suggestedTitles) {
      const hit: CatalogNode | undefined = nodes.find((n) => n.track === suggestedTrack && n.parentId === parent && foldVi(n.title) === foldVi(t));
      if (!hit) return null;
      parent = hit.id;
    }
    return parent;
  })();

  const [trackSel, setTrackSel] = useState<Track | null>(null);
  const [nodeSel, setNodeSel] = useState<string | null>(null);
  const [purpose, setPurpose] = useState<CatalogPurpose>("practice");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [exposed, setExposed] = useState<{ reason: ExposedReason; force: boolean } | null>(null);

  const track = trackSel ?? suggestedTrack ?? "toan10";
  const offerNew = !!suggestedTrack && suggestedTitles.length > 0 && !suggestedNode && track === suggestedTrack;
  const trackNodes = nodes.filter((n) => n.track === track);
  const options = trackNodes
    .map((n) => ({ id: n.id, label: pathOf(trackNodes, n.id, track).slice(1).join(" › ") }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi"));
  const defaultNode = track === suggestedTrack ? (suggestedNode ?? (offerNew ? NEW : null)) : null;
  const node = nodeSel && (nodeSel === NEW ? offerNew : trackNodes.some((n) => n.id === nodeSel)) ? nodeSel : (defaultNode ?? options[0]?.id ?? "");
  const newLabel = suggestedTitles.join(" › ");

  async function place(force: boolean) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const where = node === NEW ? { path: { track, titles: suggestedTitles } } : { nodeId: node };
      const what = isExam ? { examId: (p.target as { examId: string }).examId, purpose } : { documentId: (p.target as { documentId: string }).documentId };
      await api("/catalog/items", { method: "POST", json: { ...where, ...what, ...(force ? { force: true } : {}) } });
      await qc.invalidateQueries({ queryKey: catalogKey });
      setDone(`Đã xếp vào ${node === NEW ? [TRACK_LABELS[track], ...suggestedTitles].join(" › ") : pathOf(trackNodes, node, track).join(" › ")}.`);
    } catch (e) {
      const reason = exposedReason(e);
      if (reason) setExposed({ reason, force: true });
      else setError(teacherError(e));
    } finally {
      setBusy(false);
    }
  }

  async function publishThenPlace() {
    if (!p.onPublish) return void place(false);
    setBusy(true);
    try {
      await p.onPublish(false);
    } catch {
      setBusy(false);
      return; // ExamPreview already shows why it could not publish
    }
    setBusy(false);
    await place(false);
  }

  const draft = isExam && p.published === false;
  const primary = "min-h-11 px-4 rounded-[10px] border-none bg-blue text-white text-sm font-semibold";
  return (
    <section aria-label="Xếp vào mục" className="bg-white rounded-xl p-4 flex flex-col gap-2.5 min-w-0">
      <h2 className="m-0 text-sm text-navy">Xếp vào mục</h2>
      <label className="flex flex-col gap-1 text-xs font-semibold min-w-0">
        Khối
        <select value={track} onChange={(e) => { setTrackSel(e.target.value as Track); setNodeSel(null); }} className="min-h-11 rounded-[10px] border border-border px-2 text-sm text-ink bg-white max-w-full min-w-0 w-full box-border">
          {TRACKS.map((t) => (
            <option key={t} value={t}>{TRACK_LABELS[t]}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold min-w-0">
        Mục
        <select value={node} onChange={(e) => setNodeSel(e.target.value)} className="min-h-11 rounded-[10px] border border-border px-2 text-sm text-ink bg-white max-w-full min-w-0 w-full box-border">
          {offerNew && <option value={NEW}>{`Tạo mới: ${newLabel}`}</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      </label>
      {isExam && (
        <label className="flex flex-col gap-1 text-xs font-semibold min-w-0">
          Dùng làm
          <select value={purpose} onChange={(e) => setPurpose(e.target.value as CatalogPurpose)} className="min-h-11 rounded-[10px] border border-border px-2 text-sm text-ink bg-white max-w-full min-w-0 w-full box-border">
            {PURPOSE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      {done && (
        <div role="status" className="bg-ok-bg text-ok rounded-lg px-3 py-2.5 text-[13px]">
          {done}
        </div>
      )}
      {draft ? (
        <>
          <button type="button" disabled={busy || !node} onClick={() => void publishThenPlace()} className={primary}>
            Xuất bản và xếp vào mục
          </button>
          <button type="button" disabled={busy} onClick={() => void p.onPublish?.(false).catch(() => {})} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-navy text-sm font-semibold">
            Chỉ xuất bản, để giao đề
          </button>
        </>
      ) : (
        <button type="button" disabled={busy || !node} onClick={() => void place(false)} className={primary}>
          Xếp vào mục
        </button>
      )}
      {exposed && (
        <ExposedDialog
          reason={exposed.reason}
          onCancel={() => setExposed(null)}
          onConfirm={() => {
            setExposed(null);
            void place(true);
          }}
        />
      )}
    </section>
  );
}
