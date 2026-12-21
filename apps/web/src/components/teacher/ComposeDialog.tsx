import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api, ApiError } from "../../lib/api";
import { formatDayMonth } from "../../lib/format";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { teacherError } from "../../lib/teacher-errors";
import { ErrorBox } from "./ErrorBox";

const FIELD = "h-[42px] border border-border rounded-lg px-3 text-sm font-normal bg-white box-border w-full";

/** Hộp thoại "Tạo đề từ câu đã chọn": tạo đề nháp từ các câu theo thứ tự đã chọn. */
export function ComposeDialog({
  questionIds,
  onClose,
  onCreated,
}: {
  questionIds: string[];
  onClose: () => void;
  onCreated: (examId: string) => void;
}) {
  const [title, setTitle] = useState(() => `Đề tự tạo ${formatDayMonth(new Date().toISOString())}`);
  const create = useMutation({
    mutationFn: () =>
      api<{ examId: string; questionCount: number }>("/bank/compose", {
        method: "POST",
        json: { title: title.trim(), questionIds },
      }),
    onSuccess: (r) => onCreated(r.examId),
  });
  const busy = create.isPending;
  const ref = useDialogFocus<HTMLFormElement>(() => {
    if (!busy) onClose();
  });
  const err = create.error;
  // Câu đã chọn có thể không còn trong ngân hàng (đề đã lưu trữ hoặc xoá).
  const errText =
    err instanceof ApiError && err.code === "partial_group"
      ? "Có nhóm câu mới chọn một phần. Bỏ chọn rồi chọn lại cả nhóm câu."
      : err instanceof ApiError && err.code === "invalid_body"
      ? "Tên đề chưa hợp lệ hoặc có câu đã chọn không còn trong ngân hàng. Kiểm tra tên đề, hoặc bỏ chọn rồi chọn lại các câu."
      : err
        ? teacherError(err)
        : null;

  return (
    <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
      <form
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Tạo đề từ câu đã chọn"
        className="bg-white rounded-[14px] p-6 w-full max-w-[460px] max-h-full overflow-auto flex flex-col gap-3.5 box-border"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() !== "" && !busy) create.mutate();
        }}
      >
        <h2 className="m-0 text-lg text-navy">Tạo đề từ câu đã chọn</h2>
        <span className="text-[13px] text-muted">{`${questionIds.length} câu sẽ được thêm vào một đề nháp. Thầy xem lại rồi mới xuất bản.`}</span>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
          Tên đề
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={FIELD} />
        </label>
        {busy && (
          <span role="status" className="text-[13px] text-muted">
            Đang tạo đề…
          </span>
        )}
        {errText && <ErrorBox>{errText}</ErrorBox>}
        <div className="flex gap-2.5 justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-ink-2 text-sm">
            Huỷ
          </button>
          <button
            type="submit"
            disabled={busy || title.trim() === ""}
            className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
          >
            Lưu
          </button>
        </div>
      </form>
    </div>
  );
}
