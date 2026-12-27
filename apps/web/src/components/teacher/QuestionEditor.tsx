import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FLAG_TAG, hasVisibleContent, variationText, type Block, type QuestionInput } from "@ttc/core";
import { api } from "../../lib/api";
import { questionSaveError } from "../../lib/question-errors";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { QuestionView, isFlagged } from "../QuestionView";
import { RichContent } from "../RichContent";
import { RichText } from "../RichText";
import { AnswerFields, CHOICES, STATEMENTS, answerDraft, answerPatch, splitList, type AnswerDraft } from "./AnswerFields";
import { TableScroll } from "../TableScroll";

const LEVELS = ["NB", "TH", "VD", "VDC"];
const KEEP_ORDER = "Không đổi thứ tự phương án/ý: bài đã làm lưu theo chữ A–D / a–d";

/** Mỗi ô soạn luôn có ít nhất một đoạn chữ để gõ vào (câu chưa có lời giải, phương án chỉ có hình). */
const editable = (blocks: Block[]): Block[] => (blocks.some((b) => b.type === "text") ? blocks : [...blocks, { type: "text", text: "" }]);
/** Bỏ đoạn chữ trống; hình và bảng giữ nguyên. */
const cleaned = (blocks: Block[]): Block[] => blocks.filter((b) => b.type !== "text" || hasVisibleContent([b]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Draft = {
  content: Block[];
  /** Phương án (trắc nghiệm) hoặc ý (đúng/sai); rỗng với câu trả lời ngắn. */
  parts: Block[][];
  solution: Block[];
  tags: string;
  level: string;
  answer: AnswerDraft;
  unflag: boolean;
};

const partsOf = (q: QuestionInput): Block[][] => (q.type === "mcq" ? q.choices : q.type === "true_false" ? q.statements : []);

function toDraft(q: QuestionInput): Draft {
  return {
    content: editable(q.content),
    parts: partsOf(q).map(editable),
    solution: editable(q.solution ?? []),
    tags: (q.tags ?? []).filter((t) => t !== FLAG_TAG).join("; "),
    level: q.level ?? "",
    answer: answerDraft(q),
    // Mặc định giữ cờ: sửa lỗi chính tả không có nghĩa là đã kiểm tra xong câu.
    unflag: false,
  };
}

const tagsTouched = (before: Draft, d: Draft) => d.tags !== before.tags || d.unflag !== before.unflag;

function draftTags(q: QuestionInput, before: Draft, d: Draft): string[] {
  // Ô nhãn không đổi thì giữ nguyên nhãn đang lưu, không tách lại từ chữ.
  const tags = (d.tags === before.tags ? (q.tags ?? []) : splitList(d.tags)).filter((t) => t !== FLAG_TAG);
  return isFlagged(q) && !d.unflag ? [...tags, FLAG_TAG] : tags;
}

/** Body PATCH chỉ gồm trường đã đổi, kèm tên các ô bị để trống. */
function buildPatch(q: QuestionInput, before: Draft, d: Draft) {
  const patch: Record<string, unknown> = {};
  const blank: string[] = [];
  const changed = (a: Block[], b: Block[]) => !same(cleaned(a), cleaned(b));

  if (changed(before.content, d.content)) {
    patch.content = cleaned(d.content);
    if (!hasVisibleContent(d.content)) blank.push("đề bài");
  }
  const partsChanged = d.parts.some((p, i) => changed(before.parts[i]!, p));
  if (partsChanged) {
    patch[q.type === "mcq" ? "choices" : "statements"] = d.parts.map((p, i) => (changed(before.parts[i]!, p) ? cleaned(p) : partsOf(q)[i]!));
    d.parts.forEach((p, i) => {
      if (!hasVisibleContent(p)) blank.push(q.type === "mcq" ? `phương án ${CHOICES[i]}` : `ý ${STATEMENTS[i]}`);
    });
  }
  if (changed(before.solution, d.solution)) {
    const s = cleaned(d.solution);
    patch.solution = s.length ? s : null;
  }

  // Câu tự luận không có đáp án máy chấm; thang chấm sửa ở "Sửa thang chấm".
  if (q.type !== "essay") {
    const was = answerPatch(q.type, before.answer);
    const now = answerPatch(q.type, d.answer);
    if (!same(was.answer, now.answer)) {
      patch.answer = now.answer;
      if (now.answer === "") blank.push("đáp án");
    }
    if (!same(was.accept, now.accept)) patch.accept = now.accept;
  }

  if (tagsTouched(before, d)) patch.tags = draftTags(q, before, d);
  if (d.level !== before.level) patch.level = d.level || null;
  return { patch, blank, partsChanged };
}

/** Câu hỏi như sẽ được lưu, để xem trước. */
function previewQuestion(q: QuestionInput, before: Draft, d: Draft): QuestionInput {
  const { answer, accept } = answerPatch(q.type, d.answer);
  return {
    ...q,
    content: cleaned(d.content),
    solution: cleaned(d.solution),
    tags: draftTags(q, before, d),
    level: d.level || undefined,
    ...(q.type === "essay" ? {} : { answer }),
    ...(q.type === "mcq" ? { choices: d.parts.map(cleaned) } : {}),
    ...(q.type === "true_false" ? { statements: d.parts.map(cleaned) } : {}),
    ...(q.type === "short_answer" ? { accept } : {}),
  } as QuestionInput;
}

const AREA = "w-full border border-border rounded-lg px-2.5 py-2 text-sm leading-[1.6] font-[inherit] box-border resize-y";

/** Một ô soạn: textarea cho đoạn chữ, ô nhỏ cho từng ô bảng, hình chỉ hiển thị (giữ nguyên). */
function BlocksField({ label, blocks, onChange, rows = 2 }: { label: string; blocks: Block[]; onChange: (b: Block[]) => void; rows?: number }) {
  const set = (i: number, b: Block) => onChange(blocks.map((x, k) => (k === i ? b : x)));
  let texts = 0;
  let tables = 0;
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="text-xs font-semibold">{label}</span>
      {blocks.map((b, i) => {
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
          return (
            <TableScroll key={i}>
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
                            className="h-9 w-full min-w-[70px] border border-border rounded-md px-2 text-sm box-border"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          );
        }
        if (b.type === "variation") return <RichText key={i} text={variationText(b)} />;
        return (
          <div key={i} className="flex items-center gap-2 bg-bg rounded-lg p-2">
            <div className="w-24">
              <RichContent blocks={[{ ...b, widthPct: undefined }]} />
            </div>
            <span className="text-xs text-muted">Hình được giữ nguyên</span>
          </div>
        );
      })}
    </div>
  );
}

export function QuestionEditor({
  examId,
  q,
  group,
  published,
  onClose,
}: {
  examId: string;
  q: QuestionInput;
  group?: Block[];
  published: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // Chụp lúc mở: tải lại nền không làm mất chữ đang gõ, và chỉ gửi đúng phần người dùng đã đổi.
  const [original] = useState(q);
  const [before] = useState(() => toDraft(q));
  const [draft, setDraft] = useState(before);
  const [blankError, setBlankError] = useState<string | null>(null);
  const update = (p: Partial<Draft>) => {
    setBlankError(null);
    setDraft((d) => ({ ...d, ...p }));
  };

  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api<unknown>(`/exams/${examId}/questions/${q.number}`, { method: "PATCH", json: patch }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["exam", examId] }), qc.invalidateQueries({ queryKey: ["exams"] })]);
      onClose();
    },
  });

  const close = () => {
    // Đang lưu thì không đóng: đóng lúc này người dùng không biết lưu được hay không.
    if (save.isPending) return;
    if (!same(before, draft) && !window.confirm("Bỏ các thay đổi chưa lưu?")) return;
    onClose();
  };
  const ref = useDialogFocus<HTMLDivElement>(close);

  const submit = () => {
    const { patch, blank, partsChanged } = buildPatch(original, before, draft);
    if (blank.length) return setBlankError(`Không được để trống: ${blank.join(", ")}.`);
    if (Object.keys(patch).length === 0) return onClose();
    if (published && partsChanged && !window.confirm(`${KEEP_ORDER}. Lưu câu này?`)) return;
    save.mutate(patch);
  };

  const error = blankError ?? (save.isError ? `Không lưu được. ${questionSaveError(save.error)}` : null);
  const id = `edit${q.number}`;
  const title = `Sửa câu ${q.number}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white rounded-[14px] p-6 w-full max-w-[1100px] max-h-full overflow-auto flex flex-col gap-4 box-border text-ink"
      >
        <h2 className="m-0 text-lg text-navy">{title}</h2>
        {published && (
          <div className="bg-warn-bg text-warn-ink rounded-lg px-3 py-2.5 text-[13px]">
            Đề đã xuất bản: học sinh thấy nội dung mới ngay, kể cả bài đang làm và bài đã nộp. Điểm chỉ được chấm lại khi đổi đáp án.
          </div>
        )}
        <div className="flex gap-5 flex-wrap items-start">
          <form
            id={`${id}-form`}
            aria-label={title}
            onSubmit={(e) => {
              e.preventDefault();
              if (!save.isPending) submit();
            }}
            className="flex-[1_1_380px] min-w-0 flex flex-col gap-3.5"
          >
            <span className="text-xs text-muted">Công thức viết theo LaTeX giữa hai dấu $…$; **đậm**, *nghiêng*.</span>
            <BlocksField label="Đề bài" rows={4} blocks={draft.content} onChange={(content) => update({ content })} />
            {draft.parts.map((p, i) => (
              <BlocksField
                key={i}
                label={q.type === "mcq" ? `Phương án ${CHOICES[i]}` : `Ý ${STATEMENTS[i]}`}
                blocks={p}
                onChange={(b) => update({ parts: draft.parts.map((x, k) => (k === i ? b : x)) })}
              />
            ))}
            {q.type !== "essay" && (
              <div className="flex items-end gap-2.5 flex-wrap bg-bg rounded-[10px] p-3">
                <AnswerFields id={id} type={q.type} value={draft.answer} onChange={(answer) => update({ answer })} />
              </div>
            )}
            <BlocksField label="Lời giải" rows={4} blocks={draft.solution} onChange={(solution) => update({ solution })} />
            <div className="flex gap-2.5 flex-wrap">
              <div className="flex flex-col gap-1 flex-[1_1_220px]">
                <label htmlFor={`${id}-tags`} className="text-xs font-semibold">Nhãn (cách nhau bằng dấu ;)</label>
                <input
                  id={`${id}-tags`}
                  value={draft.tags}
                  onChange={(e) => update({ tags: e.target.value })}
                  className="h-11 border border-border rounded-lg px-2.5 text-sm box-border"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-level`} className="text-xs font-semibold">Mức độ</label>
                <select
                  id={`${id}-level`}
                  value={draft.level}
                  onChange={(e) => update({ level: e.target.value })}
                  className="h-11 max-w-full border border-border rounded-lg px-2.5 text-sm bg-white box-border"
                >
                  <option value="">Chưa đặt</option>
                  {(!before.level || LEVELS.includes(before.level) ? LEVELS : [...LEVELS, before.level]).map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {isFlagged(original) && (
              <label className="min-h-11 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={draft.unflag} onChange={(e) => update({ unflag: e.target.checked })} className="w-[18px] h-[18px]" />
                Bỏ cờ “Cần kiểm tra”
              </label>
            )}
          </form>
          <section aria-label="Xem trước" className="flex-[1_1_380px] min-w-0 bg-bg rounded-xl p-3 flex flex-col gap-2 lg:sticky lg:top-0">
            <h3 className="m-0 text-sm text-navy">Xem trước</h3>
            <QuestionView q={previewQuestion(original, before, draft)} group={group} showAnswer preview />
          </section>
        </div>
        {error && (
          <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} disabled={save.isPending} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-sm font-semibold text-navy">
            Huỷ
          </button>
          <button
            type="submit"
            form={`${id}-form`}
            disabled={save.isPending}
            className="min-h-11 px-4 rounded-[10px] border-none bg-navy text-white text-sm font-semibold"
          >
            {save.isPending ? "Đang lưu…" : "Lưu câu"}
          </button>
        </div>
      </div>
    </div>
  );
}
