import { useEffect, useRef, useState } from "react";
import { qrSvg } from "../../lib/qr";

const QUIET = 4;

/** Hộp thoại mã QR 240px của một URL đầy đủ. */
export function QrDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const [qr, setQr] = useState<{ size: number; path: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    qrSvg(url).then(
      (r) => live && setQr(r),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [url]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mã QR của link"
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-[14px] p-6 flex flex-col items-center gap-3.5 max-w-[360px] w-full"
      >
        <h2 className="m-0 text-base text-navy">Mã QR</h2>
        <div className="w-60 h-60 flex items-center justify-center">
          {qr ? (
            <svg
              role="img"
              aria-label="Mã QR dẫn tới link khách"
              viewBox={`${-QUIET} ${-QUIET} ${qr.size + QUIET * 2} ${qr.size + QUIET * 2}`}
              width={240}
              height={240}
              shapeRendering="crispEdges"
            >
              <rect x={-QUIET} y={-QUIET} width={qr.size + QUIET * 2} height={qr.size + QUIET * 2} fill="#fff" />
              <path d={qr.path} fill="#000" />
            </svg>
          ) : failed ? (
            <span role="alert" className="text-[13px] text-bad text-center">Không tạo được mã QR. Hãy dùng nút Sao chép.</span>
          ) : (
            <span className="text-sm text-muted">Đang tạo mã…</span>
          )}
        </div>
        <code className="font-mono text-[13px] text-navy break-all text-center">{url}</code>
        <button ref={closeRef} type="button" onClick={onClose} className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold">
          Đóng
        </button>
      </div>
    </div>
  );
}
