import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RUBRIC_MAX_STEPS, isQuarter, type RubricStep } from "@ttc/core";
import { api } from "../../lib/api";
import { formatScore } from "../../lib/format";
import { questionSaveError } from "../../lib/question-errors";

type Row = { text: string; points: string };

const toRows = (r: RubricStep[]): Row[] => r.map((s) => ({ text: s.text, points: String(s.points).replace(".", ",") }));
/** "0,75" hoặc "0.75" -> 0.75; không đọc được -> NaN. */
export const parsePoints = (s: string): number => Number(s.trim().replace(",", "."));

/** Lỗi đầu tiên của danh sách bước; null nếu hợp lệ. */
function validate(rows: Row[]): string | null {
  if (rows.length === 0) return "Cần ít nhất một bước.";
  for (const [i, r] of rows.entries()) {
    if (r.text.trim() === "") return `Bước ${i + 1} chưa có nội dung.`;
    const p = parsePoints(r.points);
    if (!Number.isFinite(p) || p <= 0 || p > 100 || !isQuarter(p)) return `Điểm bước ${i + 1} phải là bội của 0,25 và lớn hơn 0.`;
  }
  return null;
}

/** "Sửa thang chấm" của câu tự luận: danh sách bước và điểm (bội của 0,25), gửi PATCH { rubric }. */
export function RubricEditor({ examId, number, rubric }: { examId: string; number: number; rubric: RubricStep[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => toRows(rubric));
  const [localError, setLocalError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: RubricStep[]) => api<unknown>(`/exams/${examId}/questions/${number}`, { method: "PATCH", json: { rubric: body } }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["exam", examId] }), qc.invalidateQueries({ queryKey: ["exams"] })]);
      setOpen(false);
    },
  });

  if (!open) {
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setRows(toRows(rubric));
            setLocalError(null);
            save.reset();
            setOpen(true);
          }}
          className="min-h-11 px-3 rounded-lg border border-border bg-white text-[13px] font-semibold text-navy"
          aria-label={`Sửa thang chấm câu ${number}`}
        >
          Sửa thang chấm
        </button>
      </div>
    );
  }

  const total = rows.reduce((s, r) => s + (Number.isFinite(parsePoints(r.points)) ? parsePoints(r.points) : 0), 0);
  const setRow = (i: number, p: Partial<Row>) => {
    setLocalError(null);
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  };
  const error = localError ?? (save.isError ? questionSaveError(save.error) : null);

  return (
    <form
      aria-label={`Thang chấm câu ${number}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (save.isPending) return;
        const bad = validate(rows);
        if (bad) return setLocalError(bad);
        save.mutate(rows.map((r) => ({ text: r.text.trim(), points: parsePoints(r.points) })));
      }}
      className="flex flex-col gap-2.5 bg-bg rounded-[10px] p-3"
    >
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2 items-start flex-wrap">
          <input
            aria-label={`Nội dung bước ${i + 1}`}
            value={r.text}
            maxLength={500}
            onChange={(e) => setRow(i, { text: e.target.value })}
            className="flex-[1_1_220px] min-w-0 h-11 border border-border rounded-lg px-2.5 text-sm box-border bg-white"
          />
          <input
            aria-label={`Điểm bước ${i + 1}`}
            inputMode="decimal"
            value={r.points}
            onChange={(e) => setRow(i, { points: e.target.value })}
            className="w-20 h-11 border border-border rounded-lg px-2.5 text-sm text-center box-border bg-white"
          />
          <button
            type="button"
            aria-label={`Xoá bước ${i + 1}`}
            disabled={rows.length === 1}
            onClick={() => {
              setLocalError(null);
              setRows((rs) => rs.filter((_, k) => k !== i));
            }}
            className="w-11 h-11 rounded-lg border border-border bg-white text-bad text-lg disabled:opacity-50"
          >
            ×
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2.5 flex-wrap">
        <button
          type="button"
          disabled={rows.length >= RUBRIC_MAX_STEPS}
          onClick={() => setRows((rs) => [...rs, { text: "", points: "0,25" }])}
          className="min-h-11 px-3 rounded-lg border border-border bg-white text-[13px] font-semibold text-navy disabled:opacity-50"
        >
          Thêm bước
        </button>
        <span className="text-[13px] text-muted">Tổng {formatScore(total)} điểm</span>
      </div>
      {error && (
        <span role="alert" className="text-[13px] text-bad">
          {error}
        </span>
      )}
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={() => setOpen(false)} disabled={save.isPending} className="min-h-11 px-3.5 rounded-lg border border-border bg-white text-[13px] font-semibold text-navy">
          Huỷ
        </button>
        <button type="submit" disabled={save.isPending} className="min-h-11 px-3.5 rounded-lg border-none bg-navy text-white text-[13px] font-semibold">
          {save.isPending ? "Đang lưu…" : "Lưu thang chấm"}
        </button>
      </div>
    </form>
  );
}
