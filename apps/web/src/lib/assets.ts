import { ApiError, api } from "./api";
import { teacherError } from "./teacher-errors";

export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/svg+xml"]);

const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/** Lỗi đã có thông báo tiếng Việt từ phía trình duyệt (không phải lỗi API). */
export class LocalError extends Error {}

function resolveImageMime(file: File): string | null {
  const raw = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (raw) return ALLOWED_IMAGE_MIME.has(raw) ? raw : null;
  const dot = file.name.lastIndexOf(".");
  if (dot < 0) return null;
  return EXT_TO_MIME[file.name.slice(dot).toLowerCase()] ?? null;
}

export async function uploadImage(file: File): Promise<string> {
  const mime = resolveImageMime(file);
  if (!mime) throw new LocalError("Chỉ nhận ảnh PNG, JPG, WebP hoặc SVG.");
  if (file.size === 0) throw new LocalError("Ảnh trống, hãy chọn ảnh khác.");
  if (file.size > MAX_IMAGE_BYTES) throw new LocalError("Ảnh lớn hơn 15 MB.");

  const res = await api<{ id: string; url: string }>("/assets", {
    method: "PUT",
    headers: { "Content-Type": mime },
    body: file,
  });
  return `asset:${res.id}`;
}

/** Thông báo tiếng Việt cho lỗi tải ảnh (cả lỗi phía máy người dùng lẫn lỗi API). */
export function imageUploadError(e: unknown): string {
  if (e instanceof LocalError) return e.message;
  if (e instanceof ApiError) {
    if (e.code === "too_large" || e.status === 413) return "Ảnh lớn hơn 15 MB.";
    if (e.code === "unsupported_type" || e.status === 415) return "Chỉ nhận ảnh PNG, JPG, WebP hoặc SVG.";
  }
  return teacherError(e);
}
