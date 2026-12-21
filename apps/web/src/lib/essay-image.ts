import { ESSAY_IMAGE_MAX_BYTES, ESSAY_IMAGE_MAX_EDGE, type EssayImage } from "@ttc/core";
import { api } from "./api";

/** Thu nhỏ vừa khung `max` x `max`, giữ tỉ lệ, không phóng to, làm tròn, mỗi cạnh tối thiểu 1. */
export function fitWithin(w: number, h: number, max = ESSAY_IMAGE_MAX_EDGE): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

type CanvasLike = {
  getContext(t: "2d"): CanvasRenderingContext2D | null;
  toBlob(cb: (b: Blob | null) => void, type: string, q: number): void;
};
export type EssayImageDeps = {
  createImageBitmap?: typeof createImageBitmap;
  makeCanvas?: (w: number, h: number) => CanvasLike;
};

const QUALITIES = [0.85, 0.7, 0.55];

function defaultCanvas(w: number, h: number): CanvasLike {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Đọc ảnh (xoay theo EXIF), thu nhỏ cạnh dài về ≤ 1600 px, nền trắng, mã hoá JPEG.
 * Thử chất lượng 0,85 rồi 0,7 rồi 0,55 cho tới khi ≤ 1,5 MB.
 */
export async function toEssayJpeg(file: Blob, deps: EssayImageDeps = {}): Promise<Blob> {
  const decode = deps.createImageBitmap ?? globalThis.createImageBitmap?.bind(globalThis);
  if (!decode) throw new Error("image_unreadable");
  let bmp: ImageBitmap;
  try {
    bmp = await decode(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("image_unreadable");
  }
  try {
    const { width, height } = fitWithin(bmp.width, bmp.height);
    const canvas = (deps.makeCanvas ?? defaultCanvas)(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("image_unreadable");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bmp, 0, 0, width, height);
    for (const q of QUALITIES) {
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
      if (!blob) throw new Error("image_unreadable");
      if (blob.size <= ESSAY_IMAGE_MAX_BYTES) return blob;
    }
    throw new Error("image_too_large");
  } finally {
    bmp.close?.();
  }
}

export function uploadEssayImage(attemptId: string, number: number, jpeg: Blob): Promise<EssayImage & { position: number }> {
  return api<EssayImage & { position: number }>(`/attempts/${attemptId}/essay-images?number=${number}`, {
    method: "PUT",
    body: jpeg,
    headers: { "Content-Type": "image/jpeg" },
  });
}
