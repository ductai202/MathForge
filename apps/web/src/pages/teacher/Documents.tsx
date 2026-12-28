import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import type { ClassSummary, TeacherDocument, TeacherDocumentList } from "@ttc/core";
import { PlaceInCatalog } from "../../components/teacher/PlaceInCatalog";
import { DocumentDialog, type DocDialogMode } from "../../components/teacher/DocumentDialog";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { classLabel, formatBytes, formatDayMonth } from "../../lib/format";
import { checkPdfFile } from "../../lib/pdf";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { teacherError } from "../../lib/teacher-errors";
import { TableScroll } from "../../components/TableScroll";

const TH = "px-3.5 py-3 border-b border-line text-xs text-muted font-semibold";
const TD = "px-3.5 py-3 border-b border-line-soft";
const LINK = "bg-transparent border-none p-0 min-h-11 text-[13px] font-semibold";

export function audienceText(d: TeacherDocument): string {
  if (d.visibility === "class") {
    if (d.classes.length === 0) return "Lớp";
    const head = d.classes
      .slice(0, 2)
      .map((c) => classLabel(c.name))
      .join(", ");
    return d.classes.length > 2 ? `${head} và ${d.classes.length - 2} lớp khác` : head;
  }
  return d.visibility === "students" ? "Mọi học sinh" : "Công khai (cả khách)";
}

function subLine(d: TeacherDocument): string {
  const when = formatDayMonth(d.createdAt);
  if (d.kind === "pdf") return `PDF · ${d.bytes != null ? formatBytes(d.bytes) : "—"} · ${when}`;
  return `YouTube${d.videoMinutes != null ? ` · ${d.videoMinutes} phút` : ""} · ${when}`;
}

function ConfirmDelete({
  doc,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  doc: TeacherDocument;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const ref = useDialogFocus<HTMLElement>(onCancel, cancelRef);
  return (
    <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
      <section ref={ref} role="dialog" aria-modal="true" aria-label="Xác nhận xoá tài liệu" className="bg-white rounded-[14px] p-6 w-full max-w-[440px] flex flex-col gap-4 box-border">
        <p className="m-0 text-sm text-ink">{`Xoá tài liệu “${doc.title}”? Học sinh sẽ không tải được nữa.`}</p>
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="flex gap-2.5 justify-end">
          <button ref={cancelRef} type="button" onClick={onCancel} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-ink-2 text-sm">
            Huỷ
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className="min-h-11 px-[18px] rounded-[10px] border-none bg-bad text-white text-sm font-semibold"
          >
            Xoá
          </button>
        </div>
      </section>
    </div>
  );
}

function PlaceDocDialog({ doc, onClose }: { doc: TeacherDocument; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const ref = useDialogFocus<HTMLElement>(onClose, closeRef);
  return (
    <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
      <section ref={ref} role="dialog" aria-modal="true" aria-label="Xếp tài liệu vào mục" className="bg-white rounded-[14px] p-5 w-full max-w-[420px] flex flex-col gap-3 box-border">
        <p className="m-0 text-sm font-semibold break-words">{doc.title}</p>
        <PlaceInCatalog target={{ documentId: doc.id }} />
        <button ref={closeRef} type="button" onClick={onClose} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-ink-2 text-sm self-end">
          Đóng
        </button>
      </section>
    </div>
  );
}

/** Quản lý tài liệu (GvTaiLieu.dc.html). */
export default function Documents() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const classId = params.get("class");
  const fileInput = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<DocDialogMode | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState<TeacherDocument | null>(null);
  const [placing, setPlacing] = useState<TeacherDocument | null>(null);

  const list = useQuery({
    queryKey: ["documents", classId],
    queryFn: () => api<TeacherDocumentList>(`/documents${classId ? `?classId=${encodeURIComponent(classId)}` : ""}`),
  });
  const classes = useQuery({ queryKey: ["classes"], queryFn: () => api<ClassSummary[]>("/classes") });
  const active = (classes.data ?? []).filter((c) => !c.archivedAt);
  const refresh = () => qc.invalidateQueries({ queryKey: ["documents"] });

  const remove = useMutation({
    mutationFn: (d: TeacherDocument) => api<void>(`/documents/${d.id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleting(null);
      return refresh();
    },
  });

  async function pick(file: File | undefined) {
    if (!file) return;
    setPickError(null);
    setReading(true);
    const chk = await checkPdfFile(file).finally(() => setReading(false));
    if (!chk.ok) return setPickError(chk.error);
    setDialog({ kind: "pdf-new", file, pageCount: chk.pageCount });
  }

  const className = classId
    ? (classes.data?.find((c) => c.id === classId)?.name ??
      list.data?.items[0]?.classes.find((c) => c.id === classId)?.name ??
      list.data?.items[0]?.classes[0]?.name ??
      "")
    : "";

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Tài liệu</h1>
        <span className="text-sm text-muted">
          {list.data
            ? `PDF và video cho học sinh · đã dùng ${formatBytes(list.data.usedBytes)} / ${formatBytes(list.data.quotaBytes)}`
            : "PDF và video cho học sinh"}
        </span>
      </div>

      <section
        aria-label="Đăng tài liệu"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void pick(e.dataTransfer.files[0]);
        }}
        className={`border-2 border-dashed rounded-[14px] p-[22px] flex gap-[18px] items-center flex-wrap ${dragging ? "border-blue bg-info-bg" : "border-[#8FB3C7] bg-white"}`}
      >
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1F6FB2" strokeWidth="1.6" aria-hidden="true">
          <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
        </svg>
        <div className="flex-1 min-w-[220px] flex flex-col gap-1">
          <b className="text-[15px]">Kéo thả file PDF vào đây</b>
          <span className="text-[13px] text-muted">Tối đa 50 MB mỗi file · hoặc dán link YouTube</span>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf"
          aria-label="Chọn file PDF"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void pick(f);
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="min-h-[42px] px-4 rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
        >
          Chọn file
        </button>
        <button
          type="button"
          onClick={() => {
            setPickError(null);
            setDialog({ kind: "video-new" });
          }}
          className="min-h-[42px] px-4 rounded-[10px] border border-border bg-white text-navy text-sm font-semibold"
        >
          + Link video
        </button>
      </section>
      {reading && (
        <span role="status" className="text-[13px] text-muted">
          Đang đọc file…
        </span>
      )}
      {pickError && <ErrorBox>{pickError}</ErrorBox>}

      {classId && (
        <div className="flex">
          <span className="inline-flex items-center gap-1.5 bg-chip rounded-full pl-3 text-[13px] text-navy font-semibold">
            {classLabel(className)}
            <button
              type="button"
              aria-label="Bỏ lọc lớp"
              onClick={() => setParams({})}
              className="min-h-9 min-w-9 bg-transparent border-none text-muted"
            >
              ✕
            </button>
          </span>
        </div>
      )}

      {list.isPending ? (
        <span className="text-sm text-muted">Đang tải…</span>
      ) : list.isError ? (
        <ErrorBox>Không tải được tài liệu. {teacherError(list.error)}</ErrorBox>
      ) : list.data.items.length === 0 ? (
        <span className="text-sm text-muted">{classId ? "Lớp này chưa có tài liệu nào." : "Chưa có tài liệu nào."}</span>
      ) : (
        <TableScroll className="bg-white rounded-xl" label="Danh sách tài liệu">
          <table className="w-full min-w-[820px] text-sm text-left border-separate border-spacing-0">
            <thead>
              <tr>
                <th scope="col" className={`${TH} w-[32%]`}>Tài liệu</th>
                <th scope="col" className={`${TH} w-[14%]`}>Nhóm</th>
                <th scope="col" className={`${TH} w-[22%]`}>Ai xem được</th>
                <th scope="col" className={`${TH} w-[12%] text-right`}>Lượt tải</th>
                <th scope="col" className={`${TH} w-[20%]`}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((d) => (
                <tr key={d.id}>
                  <th scope="row" className={`${TD} font-semibold text-left`}>
                    {d.title}
                    <span className="block text-xs text-muted font-normal">{subLine(d)}</span>
                  </th>
                  <td className={TD}>{d.category}</td>
                  <td className={TD}>{audienceText(d)}</td>
                  <td className={`${TD} text-right`}>{d.kind === "pdf" ? d.downloads : "—"}</td>
                  <td className={TD}>
                    <button type="button" aria-label={`Sửa ${d.title}`} onClick={() => setDialog({ kind: "edit", doc: d })} className={`${LINK} text-blue`}>
                      Sửa
                    </button>
                    {" · "}
                    <button type="button" aria-label={`Xếp ${d.title} vào mục`} onClick={() => setPlacing(d)} className={`${LINK} text-blue`}>
                      Xếp vào mục
                    </button>
                    {" · "}
                    <button type="button" aria-label={`Xoá ${d.title}`} onClick={() => setDeleting(d)} className={`${LINK} text-bad`}>
                      Xoá
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {classId && (
        <Link to={`/teacher/classes/${classId}`} className="text-[13px]">
          ‹ Về lớp
        </Link>
      )}

      {dialog && (
        <DocumentDialog
          key={dialog.kind === "edit" ? dialog.doc.id : dialog.kind}
          mode={dialog}
          classes={active}
          defaultClassId={classId}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void refresh();
          }}
        />
      )}

      {placing && <PlaceDocDialog doc={placing} onClose={() => setPlacing(null)} />}

      {deleting && (
        <ConfirmDelete
          doc={deleting}
          pending={remove.isPending}
          error={remove.isError ? teacherError(remove.error) : null}
          onCancel={() => {
            remove.reset();
            setDeleting(null);
          }}
          onConfirm={() => remove.mutate(deleting)}
        />
      )}
    </>
  );
}
