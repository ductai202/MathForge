import { useRef } from "react";
import { ApiError } from "../../lib/api";
import { useDialogFocus } from "../../lib/useDialogFocus";

export type ExposedReason = "guest_link" | "practice" | "test" | "library";

const TEXT: Record<ExposedReason, string> = {
  guest_link:
    "Đề này đang có link khách hiển thị đáp án/câu hỏi cho bất kỳ ai. Học sinh có thể xem đáp án trước khi bài kiểm tra kết thúc.",
  practice: "Đề này đang giao dạng luyện tập, học sinh xem được đáp án ngay.",
  test: "Đề này đang có bài kiểm tra hoặc link khách đang mở, nên người khác có thể xem đáp án sớm.",
  library: "Đề này đang nằm trong thư viện (ôn tập hoặc thi thử), học sinh làm và xem được đáp án bất cứ lúc nào.",
};

/** Lý do khi API trả 409 `exam_answers_exposed`; lỗi khác thì null. */
export function exposedReason(e: unknown): ExposedReason | null {
  if (!(e instanceof ApiError) || e.status !== 409 || e.code !== "exam_answers_exposed") return null;
  const r = (e.body as { reason?: unknown } | null)?.reason;
  return r === "guest_link" || r === "practice" || r === "test" || r === "library" ? r : "test";
}

/** Hộp thoại xác nhận khi đề có thể bị lộ đáp án; "Huỷ" nhận focus mặc định. */
export function ExposedDialog({ reason, onCancel, onConfirm }: { reason: ExposedReason; onCancel: () => void; onConfirm: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const ref = useDialogFocus<HTMLDivElement>(onCancel, cancelRef);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onCancel}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exposed-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-[14px] p-6 flex flex-col gap-3.5 max-w-[420px] w-full"
      >
        <h2 id="exposed-title" className="m-0 text-base text-navy">Đáp án có thể bị lộ</h2>
        <p className="m-0 text-sm leading-[1.55]">{TEXT[reason]}</p>
        <p className="m-0 text-sm text-muted">Bạn vẫn muốn tiếp tục?</p>
        <div className="flex gap-2.5 justify-end">
          <button ref={cancelRef} type="button" onClick={onCancel} className="min-h-11 px-[18px] rounded-[10px] border border-border bg-white text-sm font-semibold">
            Huỷ
          </button>
          <button type="button" onClick={onConfirm} className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold">
            Vẫn tiếp tục
          </button>
        </div>
      </div>
    </div>
  );
}
