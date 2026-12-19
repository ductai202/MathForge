import { useEffect } from "react";
import { useRouteError } from "react-router";

const CHUNK_RE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;
const FLAG = "ttc:chunk-reload";

const isChunkError = (e: unknown) => CHUNK_RE.test(e instanceof Error ? e.message : String(e));

/** Chưa tải lại lần nào trong phiên này (đọc thuần, không ghi, để render lặp không đổi kết quả). */
function canAutoReload(e: unknown): boolean {
  if (!isChunkError(e)) return false;
  try {
    return !sessionStorage.getItem(FLAG);
  } catch {
    return false;
  }
}

/** Màn lỗi gốc: sau khi triển khai bản mới, tab cũ xin chunk cũ đã bị thay -> tải lại trang một lần để lấy bản mới. */
export default function RootError() {
  const error = useRouteError();
  const auto = canAutoReload(error);
  useEffect(() => {
    if (!auto) return;
    try {
      sessionStorage.setItem(FLAG, "1"); // chỉ một lần mỗi phiên, tránh vòng lặp reload vô hạn
    } catch {
      return;
    }
    window.location.reload();
  }, [auto]);
  if (auto) return <p role="status" className="p-6 text-sm text-muted text-center">Đang cập nhật phiên bản mới…</p>;
  return (
    <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="m-0 text-lg font-bold">Đã có lỗi xảy ra</h1>
      <p className="m-0 text-sm text-muted">Trang không tải được. Bạn thử tải lại trang nhé.</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="min-h-11 px-5 rounded-xl bg-blue text-white text-sm font-bold border-none"
      >
        Tải lại trang
      </button>
      <a href="/" className="text-blue text-sm">Về trang chủ</a>
    </div>
  );
}
