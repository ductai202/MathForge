import { useRef, useState } from "react";
import { ESSAY_MAX_IMAGES, ESSAY_TEXT_MAX, type EssayImage } from "@ttc/core";
import { api, ApiError } from "../../lib/api";
import { toEssayJpeg, uploadEssayImage } from "../../lib/essay-image";
import { studentError } from "../../lib/student-errors";

const isClosed = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "attempt_closed";

/** Ô trả lời câu tự luận: 1-4 ảnh (thu nhỏ ở trình duyệt) và/hoặc chữ gõ (HsNopTuLuan, HsNopTuLuanMayTinh). */
export function EssayAnswer(p: {
  attemptId: string;
  number: number;
  images: EssayImage[];
  text: string;
  disabled: boolean;
  onText(t: string): void;
  /** Danh sách ảnh mới sau khi tải lên hoặc xoá. */
  onImagesChange(next: EssayImage[]): void;
  /** Bài đã đóng (hết giờ / đã nộp) khi đang tải hoặc xoá ảnh. */
  onClosed?(): void;
}) {
  const [progress, setProgress] = useState<{ k: number; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const imagesRef = useRef(p.images);
  imagesRef.current = p.images;
  const full = p.images.length >= ESSAY_MAX_IMAGES;

  const fail = (e: unknown) => {
    if (isClosed(e)) {
      p.onClosed?.();
      return;
    }
    setError(studentError(e));
  };

  const onFiles = async (list: FileList | null) => {
    const room = ESSAY_MAX_IMAGES - imagesRef.current.length;
    const files = Array.from(list ?? []).slice(0, Math.max(0, room));
    if (files.length === 0 || busy.current) return;
    busy.current = true;
    setError(null);
    try {
      for (const [i, f] of files.entries()) {
        setProgress({ k: i + 1, n: files.length });
        try {
          const jpeg = await toEssayJpeg(f);
          const r = await uploadEssayImage(p.attemptId, p.number, jpeg);
          imagesRef.current = [...imagesRef.current, { id: r.id, url: r.url }];
          p.onImagesChange(imagesRef.current);
        } catch (e) {
          fail(e);
          break;
        }
      }
    } finally {
      busy.current = false;
      setProgress(null);
    }
  };

  const remove = async (img: EssayImage) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    try {
      await api(`/attempts/${p.attemptId}/essay-images/${img.id}`, { method: "DELETE" });
      imagesRef.current = imagesRef.current.filter((x) => x.id !== img.id);
      p.onImagesChange(imagesRef.current);
    } catch (e) {
      fail(e);
    } finally {
      busy.current = false;
    }
  };

  const textId = `essay-${p.number}`;
  return (
    <div className="flex flex-col gap-3">
      <span className="text-[13px] font-bold text-navy">Ảnh bài làm (tối đa {ESSAY_MAX_IMAGES})</span>
      <div className="grid grid-cols-2 gap-2.5">
        {p.images.map((img, i) => (
          <div key={img.id} className="relative aspect-[3/4] rounded-[10px] border border-border bg-white overflow-hidden min-w-0">
            <img src={img.url} alt={`Ảnh bài làm trang ${i + 1}`} className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 p-1.5 flex items-end justify-between">
              <span className="text-xs font-bold bg-white rounded-md px-2 py-0.5 text-navy">Trang {i + 1}</span>
              {!p.disabled && (
                <button
                  type="button"
                  aria-label={`Xoá ảnh trang ${i + 1}`}
                  disabled={progress !== null}
                  onClick={() => void remove(img)}
                  className="w-11 h-11 rounded-lg border border-border bg-white text-bad text-lg disabled:opacity-60"
                >
                  ×
                </button>
              )}
            </div>
          </div>
        ))}
        {!full && !p.disabled && (
          <label
            className={`aspect-[3/4] min-h-11 rounded-[10px] border-2 border-dashed border-border bg-white text-blue text-[13px] font-semibold flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer focus-within:outline-2 focus-within:outline-blue ${
              progress ? "opacity-60" : ""
            }`}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />
            </svg>
            Chụp hoặc chọn ảnh
            <input
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              disabled={progress !== null}
              className="sr-only"
              onChange={(e) => {
                const input = e.currentTarget;
                const files = input.files;
                void onFiles(files).finally(() => {
                  input.value = "";
                });
              }}
            />
          </label>
        )}
      </div>
      {progress && (
        <p role="status" className="m-0 text-[13px] text-muted">
          Đang tải ảnh {progress.k}/{progress.n}…
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-[13px] text-bad">
          {error}
        </p>
      )}
      <label htmlFor={textId} className="text-[13px] font-bold text-navy">
        Hoặc gõ lời giải (không bắt buộc)
      </label>
      <textarea
        id={textId}
        rows={4}
        value={p.text}
        disabled={p.disabled}
        maxLength={ESSAY_TEXT_MAX}
        placeholder="Gõ lời giải ở đây"
        onChange={(e) => p.onText(e.target.value)}
        className="border border-border rounded-[10px] p-3 text-sm resize-y bg-white text-ink box-border w-full disabled:opacity-70"
      />
    </div>
  );
}
