import { API_BASE, ApiError } from "./api";
import { teacherError } from "./teacher-errors";

/** Tên file từ Content-Disposition: ưu tiên `filename*=UTF-8''…`, rồi `filename="…"`. */
export function filenameFromDisposition(header: string | null | undefined, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      const n = decodeURIComponent(star[1]!.trim());
      if (n) return n;
    } catch {
      /* rơi xuống filename= */
    }
  }
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i.exec(header);
  const n = (plain?.[1] ?? plain?.[2] ?? "").trim();
  return n || fallback;
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Một số trình duyệt bắt đầu tải chậm sau click: giữ URL thêm 10 giây rồi mới thu hồi.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Tải file qua GET có cookie. `path` tính từ `API_BASE` (ví dụ `/assignments/a1/export?format=xlsx`), không phải URL đầy đủ. Chỉ lưu khi 2xx và không phải JSON (lỗi dạng JSON không bao giờ thành file).
 * Lỗi thì throw `ApiError` (hoặc TypeError khi mất mạng) để `teacherError` dịch ra tiếng Việt.
 */
export async function downloadFile(path: string, fallbackName: string): Promise<string> {
  const res = await fetch(`${API_BASE}${path}`, { credentials: "include" });
  const type = res.headers.get("Content-Type") ?? "";
  if (!res.ok || /json/i.test(type)) {
    let code = "download_failed";
    try {
      const body = (await res.json()) as { error?: unknown };
      if (typeof body.error === "string") code = body.error;
    } catch {
      /* không phải JSON */
    }
    throw new ApiError(res.ok ? 500 : res.status, code, null);
  }
  const blob = await res.blob();
  const name = filenameFromDisposition(res.headers.get("Content-Disposition"), fallbackName);
  saveBlob(blob, name);
  return name;
}

export function downloadErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 401) return "Không tải được file. Phiên đăng nhập đã hết. Hãy đăng nhập lại.";
  if (e instanceof ApiError && e.status === 403) return "Không tải được file. Bạn không có quyền tải file này.";
  if (e instanceof ApiError && e.status === 429) return "Không tải được file. Bạn thao tác quá nhanh, đợi một lát rồi thử lại.";
  return `Không tải được file. ${teacherError(e)}`;
}
