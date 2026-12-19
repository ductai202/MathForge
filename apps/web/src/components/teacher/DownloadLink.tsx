import { useState, type ReactNode } from "react";
import { API_BASE } from "../../lib/api";
import { downloadErrorMessage, downloadFile } from "../../lib/download";

/**
 * Link tải file xuất. Có `href` thật (mở tab mới, kéo thả, chuột giữa vẫn chạy), còn click thường
 * thì tải bằng fetch để lỗi 404/400/429/500 hiện thành thông báo thay vì lưu file lỗi.
 */
export function DownloadLink({
  path,
  fallbackName,
  className,
  children,
  onError,
}: {
  path: string;
  fallbackName: string;
  className: string;
  children: ReactNode;
  /** Có thì thông báo lỗi giao cho cha hiển thị; không thì hiện ngay dưới link. */
  onError?: (message: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const report = (m: string | null) => (onError ? onError(m) : setError(m));
  return (
    <>
      <a
        href={`${API_BASE}${path}`}
        download
        aria-busy={busy || undefined}
        className={className}
        onClick={(e) => {
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          report(null);
          downloadFile(path, fallbackName)
            .catch((err) => report(downloadErrorMessage(err)))
            .finally(() => setBusy(false));
        }}
      >
        {children}
      </a>
      {!onError && error && (
        <span role="alert" className="basis-full text-xs text-bad">{error}</span>
      )}
    </>
  );
}
