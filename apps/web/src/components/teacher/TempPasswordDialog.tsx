import { useEffect, useRef, useState } from "react";

/** Hộp thoại hiện mật khẩu tạm một lần (kèm mã học sinh khi vừa cấp tài khoản). */
export function TempPasswordDialog({
  studentName,
  username,
  tempPassword,
  onClose,
}: {
  studentName?: string;
  username?: string;
  tempPassword: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={username ? "Tài khoản học sinh" : "Mật khẩu tạm"}
        className="bg-white rounded-[14px] p-6 w-full max-w-[440px] flex flex-col gap-3.5 box-border"
      >
        <h2 className="m-0 text-lg text-navy">{username ? "Đã cấp tài khoản" : "Đã đặt lại mật khẩu"}</h2>
        {studentName && <span className="text-sm text-muted">{studentName}</span>}
        {username && (
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Mã học sinh</span>
            <code className="font-mono text-base font-bold text-navy">{username}</code>
          </div>
        )}
        <div className="bg-warn-bg border border-warn-line rounded-[10px] p-3.5 flex flex-col gap-2.5">
          <div className="flex gap-2.5 items-center flex-wrap text-sm">
            <span className="font-semibold text-warn-text">Mật khẩu tạm:</span>
            <code className="font-mono text-lg font-bold text-navy bg-white rounded-lg px-3 py-1.5 tracking-wider">{tempPassword}</code>
            <button
              type="button"
              onClick={copy}
              className="min-h-11 px-3.5 rounded-lg border border-border bg-white text-navy text-[13px] font-semibold"
            >
              {copied ? "Đã sao chép" : "Sao chép"}
            </button>
          </div>
          <span className="text-xs text-warn-text">Chỉ hiện một lần. Hãy gửi cho học sinh ngay; em sẽ phải đổi mật khẩu khi đăng nhập.</span>
          {failed && <span className="text-xs text-bad">Không sao chép tự động được, hãy chọn và sao chép mật khẩu ở trên.</span>}
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="self-end min-h-11 px-[18px] rounded-[10px] border-none bg-navy text-white text-sm font-semibold"
        >
          Đóng
        </button>
      </section>
    </div>
  );
}
