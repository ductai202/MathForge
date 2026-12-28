import { useRef, useState, type JSX } from "react";
import {
  hasVariationArrows,
  variationFromTable,
  type Block,
  type VariationBlock,
} from "@ttc/core";
import { IMAGE_ACCEPT, imageUploadError, uploadImage } from "../../lib/assets";
import { RichContent } from "../RichContent";
import { TableScroll } from "../TableScroll";
import { VariationForm } from "./VariationForm";

const AREA = "w-full border border-border rounded-lg px-2.5 py-2 text-sm leading-[1.6] font-[inherit] box-border resize-y";
const TOOL_BTN = "min-h-11 px-3 rounded-lg border border-border bg-white text-xs font-semibold text-navy disabled:opacity-45";
const DEL_BTN = "min-h-11 px-3 rounded-lg border border-border bg-white text-xs font-semibold text-bad disabled:opacity-45";

const DEFAULT_VARIATION: VariationBlock = {
  type: "variation",
  points: [
    { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } },
    { x: "$0$", d: "0", f: { text: "$0$", at: "high" } },
    { x: "$+\\infty$", f: { text: "$-\\infty$", at: "low" } },
  ],
  signs: ["+", "-"],
};

export function BlocksField({
  label,
  blocks,
  onChange,
  rows = 2,
  onUploadingChange,
}: {
  label: string;
  blocks: Block[];
  onChange: (b: Block[]) => void;
  rows?: number;
  onUploadingChange?: (uploading: boolean) => void;
}): JSX.Element {
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const addImageInput = useRef<HTMLInputElement>(null);
  const replaceInputs = useRef<Map<number, HTMLInputElement | null>>(new Map());
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

  const set = (i: number, b: Block) => {
    setError(null);
    onChange(blocks.map((x, k) => (k === i ? b : x)));
  };

  const remove = (i: number) => {
    setError(null);
    onChange(blocks.filter((_, k) => k !== i));
  };

  const move = (i: number, dir: -1 | 1) => {
    const target = i + dir;
    if (target < 0 || target >= blocks.length) return;
    setError(null);
    const next = [...blocks];
    const tmp = next[i]!;
    next[i] = next[target]!;
    next[target] = tmp;
    onChange(next);
  };

  const handleUpload = async (file: File, replaceIndex?: number) => {
    setError(null);
    setUploading(true);
    onUploadingChange?.(true);
    try {
      const src = await uploadImage(file);
      const current = blocksRef.current;
      if (replaceIndex !== undefined) {
        onChange(current.map((x, k) => (k === replaceIndex ? { type: "image", src } : x)));
      } else {
        onChange([...current, { type: "image", src }]);
      }
    } catch (e) {
      setError(imageUploadError(e));
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  };

  let texts = 0;
  let tables = 0;
  let variations = 0;

  return (
    <div className="flex flex-col gap-2">
      <span aria-hidden="true" className="text-xs font-semibold">{label}</span>
      {blocks.map((b, i) => {
        const isFirst = i === 0;
        const isLast = i === blocks.length - 1;

        if (b.type === "text") {
          const n = ++texts;
          return (
            <textarea
              key={i}
              aria-label={n === 1 ? label : `${label} (đoạn ${n})`}
              rows={rows}
              value={b.text}
              onChange={(e) => set(i, { ...b, text: e.target.value })}
              className={AREA}
            />
          );
        }

        if (b.type === "table") {
          const n = ++tables;
          const name = n === 1 ? label : `${label} (bảng ${n})`;
          const hasArrows = hasVariationArrows(b);
          return (
            <div key={i} className="border border-border rounded-lg p-2.5 bg-bg/50 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button type="button" disabled={isFirst || uploading} onClick={() => move(i, -1)} className={TOOL_BTN}>
                  Đưa lên
                </button>
                <button type="button" disabled={isLast || uploading} onClick={() => move(i, 1)} className={TOOL_BTN}>
                  Đưa xuống
                </button>
                <input
                  ref={(el) => {
                    replaceInputs.current.set(i, el);
                  }}
                  type="file"
                  accept={IMAGE_ACCEPT}
                  aria-label={`Thay bằng ảnh – ${label} (bảng ${n})`}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void handleUpload(f, i);
                  }}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => replaceInputs.current.get(i)?.click()}
                  className={TOOL_BTN}
                >
                  Thay bằng ảnh
                </button>
                {hasArrows && (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      const converted = variationFromTable(b);
                      if (converted) set(i, converted);
                      else setError("Không đọc được bảng này, hãy thay bằng ảnh");
                    }}
                    className={TOOL_BTN}
                  >
                    Đổi sang bảng biến thiên
                  </button>
                )}
                <button type="button" disabled={uploading} onClick={() => remove(i)} className={DEL_BTN}>
                  Xoá bảng
                </button>
              </div>
              <TableScroll>
                <table className="border-collapse">
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, k) => (
                          <td key={k} colSpan={cell.colSpan} rowSpan={cell.rowSpan} className="p-0.5">
                            <input
                              aria-label={`${name} – ô hàng ${r + 1}, cột ${k + 1}`}
                              value={cell.text}
                              onChange={(e) =>
                                set(i, {
                                  ...b,
                                  rows: b.rows.map((x, rr) =>
                                    rr === r ? x.map((c, kk) => (kk === k ? { ...c, text: e.target.value } : c)) : x,
                                  ),
                                })
                              }
                              className="h-9 w-full min-w-[70px] border border-border rounded-md px-2 text-sm bg-white box-border"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          );
        }

        if (b.type === "variation") {
          const n = ++variations;
          return (
            <div key={i} className="border border-border rounded-lg p-2.5 bg-bg/50 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button type="button" disabled={isFirst || uploading} onClick={() => move(i, -1)} className={TOOL_BTN}>
                  Đưa lên
                </button>
                <button type="button" disabled={isLast || uploading} onClick={() => move(i, 1)} className={TOOL_BTN}>
                  Đưa xuống
                </button>
                <button type="button" disabled={uploading} onClick={() => remove(i)} className={DEL_BTN}>
                  Xoá bảng biến thiên
                </button>
              </div>
              <VariationForm
                name={`${label} (bảng biến thiên ${n})`}
                block={b}
                onChange={(next) => set(i, next)}
              />
            </div>
          );
        }

        return (
          <div key={i} className="border border-border rounded-lg p-2.5 bg-bg/50 flex flex-col gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button type="button" disabled={isFirst || uploading} onClick={() => move(i, -1)} className={TOOL_BTN}>
                Đưa lên
              </button>
              <button type="button" disabled={isLast || uploading} onClick={() => move(i, 1)} className={TOOL_BTN}>
                Đưa xuống
              </button>
              <button type="button" disabled={uploading} onClick={() => remove(i)} className={DEL_BTN}>
                Xoá hình
              </button>
            </div>
            <div className="flex items-start gap-3 flex-wrap">
              <div className="w-24 shrink-0 bg-white rounded-md p-1 border border-border">
                <RichContent blocks={[{ ...b, widthPct: undefined }]} />
              </div>
              <div className="flex-1 min-w-[180px] flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-xs font-semibold text-navy">
                  Mô tả hình
                  <input
                    value={b.alt ?? ""}
                    onChange={(e) => {
                      const alt = e.target.value;
                      if (alt === "") {
                        const { alt: _, ...rest } = b;
                        set(i, rest);
                      } else {
                        set(i, { ...b, alt });
                      }
                    }}
                    className="h-10 w-full border border-border rounded-md px-2 text-sm font-normal bg-white box-border"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-navy">
                  Độ rộng (%)
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={b.widthPct ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === "") {
                        const { widthPct: _, ...rest } = b;
                        set(i, rest);
                      } else {
                        const num = Number(raw);
                        if (Number.isFinite(num)) set(i, { ...b, widthPct: num });
                      }
                    }}
                    className="h-10 w-28 border border-border rounded-md px-2 text-sm font-normal bg-white box-border"
                  />
                </label>
              </div>
            </div>
          </div>
        );
      })}

      {uploading && (
        <span role="status" className="text-xs text-muted">
          Đang tải ảnh…
        </span>
      )}

      {error && (
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2 text-xs">
          {error}
        </div>
      )}

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          disabled={uploading}
          onClick={() => {
            setError(null);
            onChange([...blocks, { type: "text", text: "" }]);
          }}
          className={TOOL_BTN}
        >
          Thêm đoạn chữ
        </button>
        <input
          ref={addImageInput}
          type="file"
          accept={IMAGE_ACCEPT}
          aria-label={`Thêm hình vào ${label}`}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void handleUpload(f);
          }}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => addImageInput.current?.click()}
          className={TOOL_BTN}
        >
          Thêm hình
        </button>
        <button
          type="button"
          disabled={uploading}
          onClick={() => {
            setError(null);
            onChange([...blocks, DEFAULT_VARIATION]);
          }}
          className={TOOL_BTN}
        >
          Thêm bảng biến thiên
        </button>
      </div>
    </div>
  );
}
