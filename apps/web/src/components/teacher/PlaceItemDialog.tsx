import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { foldVi, type CatalogItem, type CatalogPurpose, type TeacherDocumentList } from "@ttc/core";
import { api } from "../../lib/api";
import { catalogKey, nodeItemsKey, PURPOSE_OPTIONS } from "../../lib/catalog";
import { teacherError } from "../../lib/teacher-errors";
import type { ExamListItem } from "../../lib/types";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { ErrorBox } from "./ErrorBox";
import { ExposedDialog, exposedReason, type ExposedReason } from "./ExposedDialog";

type Tab = "exam" | "document";

/** Hộp thoại "Xếp đề hoặc tài liệu" vào một mục (GvThuVien). */
export function PlaceItemDialog({ nodeId, onClose }: { nodeId: string; onClose(): void }) {
  const qc = useQueryClient();
  const closeRef = useRef<HTMLButtonElement>(null);
  const ref = useDialogFocus<HTMLElement>(onClose, closeRef);
  const [tab, setTab] = useState<Tab>("exam");
  const [q, setQ] = useState("");
  const [purpose, setPurpose] = useState<CatalogPurpose>("practice");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exposed, setExposed] = useState<{ reason: ExposedReason; body: Record<string, unknown> } | null>(null);

  const exams = useQuery({ queryKey: ["exams"], queryFn: () => api<{ items: ExamListItem[] }>("/exams") });
  const docs = useQuery({ queryKey: ["documents", null], queryFn: () => api<TeacherDocumentList>("/documents") });

  const needle = foldVi(q.trim());
  const match = (title: string) => !needle || foldVi(title).includes(needle);
  const shownExams = (exams.data?.items ?? []).filter((e) => e.status === "published" && match(e.title));
  const shownDocs = (docs.data?.items ?? []).filter((d) => match(d.title));

  async function place(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await api<CatalogItem>("/catalog/items", { method: "POST", json: { nodeId, ...body } });
      await Promise.all([qc.invalidateQueries({ queryKey: nodeItemsKey(nodeId) }), qc.invalidateQueries({ queryKey: catalogKey, exact: true })]);
      onClose();
    } catch (e) {
      const reason = exposedReason(e);
      if (reason) setExposed({ reason, body });
      else setError(teacherError(e));
    } finally {
      setBusy(false);
    }
  }

  const row = "flex items-center gap-3 border border-line rounded-[10px] px-3 py-2 min-w-0";
  return (
    <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
      <section ref={ref} role="dialog" aria-modal="true" aria-label="Xếp đề hoặc tài liệu" className="bg-white rounded-[14px] p-5 w-full max-w-[560px] max-h-[90dvh] flex flex-col gap-3 box-border">
        <div className="flex items-center gap-2">
          <h2 className="m-0 text-lg text-navy flex-1">Xếp đề hoặc tài liệu</h2>
          <button ref={closeRef} type="button" onClick={onClose} className="min-h-11 px-3 rounded-[10px] border border-border bg-white text-sm">
            Đóng
          </button>
        </div>
        <div className="flex gap-2" role="group" aria-label="Loại nội dung">
          {([["exam", "Đề thi"], ["document", "Tài liệu"]] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={tab === k}
              onClick={() => setTab(k)}
              className={`min-h-11 px-4 rounded-[10px] border text-sm font-semibold ${tab === k ? "bg-navy text-white border-navy" : "bg-white text-ink-2 border-border"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Lọc theo tên"
          placeholder="Lọc theo tên (có dấu hoặc không dấu)"
          className="min-h-11 rounded-[10px] border border-border px-3 text-sm box-border w-full"
        />
        {tab === "exam" && (
          <label className="flex flex-col gap-1 text-[13px] text-muted min-w-0">
            Dùng làm
            <select value={purpose} onChange={(e) => setPurpose(e.target.value as CatalogPurpose)} className="min-h-11 rounded-[10px] border border-border px-2 text-sm text-ink max-w-full min-w-0">
              {PURPOSE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <ErrorBox>{error}</ErrorBox>}
        <ul className="list-none m-0 p-0 flex flex-col gap-2 overflow-y-auto min-h-0">
          {tab === "exam" &&
            shownExams.map((e) => (
              <li key={e.id} className={row}>
                <span className="flex-1 min-w-0 break-words text-sm">{e.title}</span>
                <button type="button" disabled={busy} aria-label={`Xếp đề ${e.title}`} onClick={() => place({ examId: e.id, purpose })} className="min-h-11 px-3 rounded-[10px] border-none bg-blue text-white text-[13px] font-semibold">
                  Xếp
                </button>
              </li>
            ))}
          {tab === "document" &&
            shownDocs.map((d) => (
              <li key={d.id} className={row}>
                <span className="flex-1 min-w-0 break-words text-sm">{d.title}</span>
                <button type="button" disabled={busy} aria-label={`Xếp tài liệu ${d.title}`} onClick={() => place({ documentId: d.id })} className="min-h-11 px-3 rounded-[10px] border-none bg-blue text-white text-[13px] font-semibold">
                  Xếp
                </button>
              </li>
            ))}
          {tab === "exam" && !shownExams.length && <li className="text-sm text-muted">Không có đề đã xuất bản khớp.</li>}
          {tab === "document" && !shownDocs.length && <li className="text-sm text-muted">Không có tài liệu khớp.</li>}
        </ul>
      </section>
      {exposed && (
        <ExposedDialog
          reason={exposed.reason}
          onCancel={() => setExposed(null)}
          onConfirm={() => {
            const body = exposed.body;
            setExposed(null);
            void place({ ...body, force: true });
          }}
        />
      )}
    </div>
  );
}
