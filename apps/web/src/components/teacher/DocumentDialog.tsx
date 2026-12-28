import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { DOC_CATEGORIES, isYoutubeUrl, type ClassSummary, type DocVisibility, type TeacherDocument } from "@ttc/core";
import { api } from "../../lib/api";
import { checkPdfFile } from "../../lib/pdf";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { teacherError } from "../../lib/teacher-errors";
import { ErrorBox } from "./ErrorBox";
import { classLabel } from "../../lib/format";

export type DocDialogMode =
  | { kind: "pdf-new"; file: File; pageCount: number | null }
  | { kind: "video-new" }
  | { kind: "edit"; doc: TeacherDocument };

const FIELD = "h-[42px] border border-border rounded-lg px-3 text-sm font-normal bg-white box-border w-full";
const LABEL = "flex flex-col gap-1.5 text-[13px] font-semibold";

/** Giá trị ô "Ai xem được": `class:<id>`, `students` hoặc `public`. */
function audienceValue(v: DocVisibility, classId: string | null): string {
  return v === "class" ? `class:${classId ?? ""}` : v;
}

function parseAudience(v: string): { visibility: DocVisibility; classId?: string } {
  if (v.startsWith("class:")) return { visibility: "class", classId: v.slice(6) };
  return { visibility: v as DocVisibility };
}

const enc = encodeURIComponent;

/** Lỗi đã có thông báo tiếng Việt từ phía trình duyệt (không phải lỗi API). */
class LocalError extends Error {}

export function DocumentDialog({
  mode,
  classes,
  defaultClassId,
  onClose,
  onSaved,
}: {
  mode: DocDialogMode;
  classes: ClassSummary[];
  defaultClassId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const edit = mode.kind === "edit" ? mode.doc : null;
  const isVideo = mode.kind === "video-new" || edit?.kind === "video";
  const [title, setTitle] = useState(
    edit ? edit.title : mode.kind === "pdf-new" ? mode.file.name.replace(/\.pdf$/i, "") : "",
  );
  const [category, setCategory] = useState<string>(edit?.category ?? DOC_CATEGORIES[0]);
  const firstClass = defaultClassId ?? classes[0]?.id ?? null;
  const editClass = edit?.classes[0] ?? null;
  // Chưa chọn thì suy ra từ danh sách lớp hiện có (lớp có thể tải xong sau khi hộp thoại mở).
  const [picked, setAudience] = useState<string | null>(null);
  const audience =
    picked ?? (edit ? audienceValue(edit.visibility, editClass?.id ?? null) : firstClass ? `class:${firstClass}` : "students");
  const [videoUrl, setVideoUrl] = useState(edit?.videoUrl ?? "");
  const [minutes, setMinutes] = useState(edit?.videoMinutes != null ? String(edit.videoMinutes) : "");
  const replaceInput = useRef<HTMLInputElement>(null);

  // Lớp đang gắn với tài liệu có thể đã lưu trữ: vẫn giữ trong danh sách chọn.
  const options = [...classes];
  if (editClass && !options.some((c) => c.id === editClass.id)) {
    options.unshift({ id: editClass.id, name: editClass.name, code: "" } as ClassSummary);
  }

  const save = useMutation({
    mutationFn: async () => {
      const a = parseAudience(audience);
      const body = { title: title.trim(), category, visibility: a.visibility, ...(a.classId ? { classId: a.classId } : {}) };
      if (edit) {
        return api<TeacherDocument>(`/documents/${edit.id}`, {
          method: "PATCH",
          json: {
            ...body,
            ...(edit.kind === "video"
              ? { videoUrl: videoUrl.trim(), videoMinutes: minutes.trim() === "" ? null : Number(minutes) }
              : {}),
          },
        });
      }
      if (mode.kind === "video-new") {
        return api<TeacherDocument>("/documents/video", {
          method: "POST",
          json: { ...body, videoUrl: videoUrl.trim(), ...(minutes.trim() !== "" ? { videoMinutes: Number(minutes) } : {}) },
        });
      }
      if (mode.kind !== "pdf-new") throw new Error("unreachable");
      const q = [`title=${enc(body.title)}`, `category=${enc(category)}`, `visibility=${a.visibility}`];
      if (a.classId) q.push(`classId=${enc(a.classId)}`);
      if (mode.pageCount != null) q.push(`pageCount=${mode.pageCount}`);
      return api<TeacherDocument>(`/documents/pdf?${q.join("&")}`, {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: mode.file,
      });
    },
    onSuccess: onSaved,
  });

  const replace = useMutation({
    mutationFn: async (file: File) => {
      const chk = await checkPdfFile(file);
      if (!chk.ok) throw new LocalError(chk.error);
      return api<TeacherDocument>(`/documents/${edit!.id}/file${chk.pageCount != null ? `?pageCount=${chk.pageCount}` : ""}`, {
        method: "PUT",
        headers: { "Content-Type": "application/pdf" },
        body: file,
      });
    },
    onSuccess: onSaved,
  });

  const busy = save.isPending || replace.isPending;
  const urlBad = isVideo && videoUrl.trim() !== "" && !isYoutubeUrl(videoUrl.trim());
  const urlOk = !isVideo || (videoUrl.trim() !== "" && !urlBad);
  const minutesOk = minutes.trim() === "" || (Number.isInteger(Number(minutes)) && Number(minutes) >= 1);
  const canSave = title.trim() !== "" && urlOk && minutesOk && !busy && audience !== "class:";
  const heading = edit ? "Sửa tài liệu" : isVideo ? "Thêm link video" : "Đăng tài liệu PDF";
  const err = save.error ?? replace.error;
  const errText = err ? (err instanceof LocalError ? err.message : teacherError(err)) : null;
  const formRef = useDialogFocus<HTMLFormElement>(() => {
    if (!busy) onClose();
  });

  return (
    <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
      <form
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        className="bg-white rounded-[14px] p-6 w-full max-w-[480px] max-h-full overflow-auto flex flex-col gap-3.5 box-border"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) save.mutate();
        }}
      >
        <h2 className="m-0 text-lg text-navy">{heading}</h2>
        {mode.kind === "pdf-new" && <span className="text-xs text-muted">{`Tệp: ${mode.file.name}`}</span>}
        <label className={LABEL}>
          Tên tài liệu
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={FIELD} />
        </label>
        {isVideo && (
          <>
            <label className={LABEL}>
              Link YouTube
              <input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=…"
                inputMode="url"
                className={FIELD}
                aria-invalid={urlBad}
              />
              {urlBad && <span className="text-xs text-bad font-normal">Chỉ nhận link YouTube (https)</span>}
            </label>
            <label className={LABEL}>
              Thời lượng (phút, không bắt buộc)
              <input value={minutes} onChange={(e) => setMinutes(e.target.value)} inputMode="numeric" className={FIELD} />
            </label>
          </>
        )}
        <label className={LABEL}>
          Nhóm
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${FIELD} min-w-0 max-w-full`}>
            {DOC_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Ai xem được
          <select value={audience} onChange={(e) => setAudience(e.target.value)} className={`${FIELD} min-w-0 max-w-full`}>
            {options.map((c) => (
              <option key={c.id} value={`class:${c.id}`}>
                {classLabel(c.name)}
              </option>
            ))}
            <option value="students">Mọi học sinh</option>
            <option value="public">Công khai (cả khách)</option>
          </select>
        </label>
        {edit?.kind === "pdf" && (
          <div className="flex flex-col gap-1.5">
            <input
              ref={replaceInput}
              type="file"
              accept="application/pdf,.pdf"
              aria-label="Chọn file PDF thay thế"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) replace.mutate(f);
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => replaceInput.current?.click()}
              className="self-start min-h-11 px-3.5 rounded-[10px] border border-border bg-white text-navy text-[13px] font-semibold"
            >
              Thay file PDF
            </button>
          </div>
        )}
        {busy && (
          <span role="status" className="text-[13px] text-muted">
            {mode.kind === "pdf-new" || replace.isPending ? "Đang tải lên, đừng đóng trang…" : "Đang lưu…"}
          </span>
        )}
        {errText && <ErrorBox>{errText}</ErrorBox>}
        <div className="flex gap-2.5 justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-ink-2 text-sm">
            Huỷ
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
          >
            Lưu
          </button>
        </div>
      </form>
    </div>
  );
}
