import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FLAG_TAG, VariationBlockSchema, hasVisibleContent, type Block, type QuestionEditResult, type QuestionInput } from "@ttc/core";
import { api, ApiError } from "../../lib/api";
import { questionSaveError } from "../../lib/question-errors";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { QuestionView, isFlagged } from "../QuestionView";
import { AnswerFields, CHOICES, STATEMENTS, answerDraft, answerPatch, splitList, type AnswerDraft } from "./AnswerFields";
import { BlocksField } from "./BlocksField";
import { PublishCheck, RegradeChoice, countKatexErrors, formatRegradeSummary } from "./PublishCheck";

const LEVELS = ["NB", "TH", "VD", "VDC"];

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

const hasInvalidVariation = (blocks: Block[]) =>
  blocks.some((b) => b.type === "variation" && !VariationBlockSchema.safeParse(b).success);

/** Tên các ô có bảng biến thiên không hợp lệ. */
function invalidVariationFields(q: QuestionInput, d: Draft): string[] {
  const bad: string[] = [];
  if (hasInvalidVariation(d.content)) bad.push("đề bài");
  d.parts.forEach((p, i) => {
    if (hasInvalidVariation(p)) bad.push(q.type === "mcq" ? `phương án ${CHOICES[i]}` : `ý ${STATEMENTS[i]}`);
  });
  if (hasInvalidVariation(d.solution)) bad.push("lời giải");
  return bad;
}

export function QuestionEditor({
  examId,
  q,
  group,
  published,
  onClose,
  onNotice,
}: {
  examId: string;
  q: QuestionInput;
  group?: Block[];
  published: boolean;
  onClose: () => void;
  onNotice?: (message: string) => void;
}) {
  const qc = useQueryClient();
  // Chụp lúc mở: tải lại nền không làm mất chữ đang gõ, và chỉ gửi đúng phần người dùng đã đổi.
  const [original] = useState(q);
  const [before] = useState(() => toDraft(q));
  const [draft, setDraft] = useState(before);
  const [blankError, setBlankError] = useState<string | null>(null);
  const [uploadingFields, setUploadingFields] = useState<Set<string>>(() => new Set());
  const [check, setCheck] = useState<{
    patch: Record<string, unknown>;
    keyChanged: boolean;
    result: QuestionEditResult;
  } | null>(null);
  const [regradePrompt, setRegradePrompt] = useState<{ patch: Record<string, unknown>; attempts: number } | null>(null);
  const [regradeChoice, setRegradeChoice] = useState<boolean | null>(null);
  const [katexErrors, setKatexErrors] = useState(0);
  const previewRef = useRef<HTMLElement>(null);

  const setFieldUploading = (key: string, busy: boolean) =>
    setUploadingFields((prev) => {
      if (busy === prev.has(key)) return prev;
      const next = new Set(prev);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });
  const uploading = uploadingFields.size > 0;
  const update = (p: Partial<Draft>) => {
    setBlankError(null);
    setRegradePrompt(null);
    setRegradeChoice(null);
    setDraft((d) => ({ ...d, ...p }));
  };

  useEffect(() => {
    if (check) return;
    setKatexErrors(countKatexErrors(previewRef.current));
  }, [draft, check]);

  const dryRun = useMutation({
    mutationFn: (vars: { patch: Record<string, unknown>; keyChanged: boolean }) =>
      api<QuestionEditResult>(`/exams/${examId}/questions/${q.number}?dryRun=true`, { method: "PATCH", json: vars.patch }),
    onSuccess: (result, vars) => {
      save.reset();
      setCheck({ patch: vars.patch, keyChanged: vars.keyChanged, result });
    },
  });

  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api<QuestionEditResult>(`/exams/${examId}/questions/${q.number}`, { method: "PATCH", json: patch }),
    onSuccess: async (res) => {
      const msg = res && typeof res.regraded === "number" && typeof res.skipped === "number"
        ? formatRegradeSummary(res.regraded, res.skipped)
        : null;
      if (msg) onNotice?.(msg);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["exam", examId] }),
        qc.invalidateQueries({ queryKey: ["exams"] }),
        qc.invalidateQueries({ queryKey: ["question-revisions", examId, q.number] }),
      ]);
      onClose();
    },
    onError: (e, vars) => {
      if (e instanceof ApiError && e.status === 409 && e.code === "regrade_choice_required") {
        const raw = (e.body as { attempts?: number } | null)?.attempts;
        const attempts = typeof raw === "number" && raw > 0 ? raw : 1;
        save.reset();
        if (check) {
          setCheck((prev) =>
            prev
              ? {
                  ...prev,
                  keyChanged: true,
                  result: { ...prev.result, impact: { ...prev.result.impact, attempts } },
                }
              : prev,
          );
        } else {
          setRegradePrompt({ patch: vars, attempts });
          setRegradeChoice(null);
        }
      }
    },
  });

  const busy = save.isPending || dryRun.isPending;

  const close = () => {
    // Đang lưu, đang kiểm tra hoặc đang tải ảnh thì không đóng: tránh mất trạng thái.
    if (busy || uploading) return;
    if (!same(before, draft) && !window.confirm("Bỏ các thay đổi chưa lưu?")) return;
    onClose();
  };
  const ref = useDialogFocus<HTMLDivElement>(close);

  const submit = () => {
    if (uploading || busy) return;
    const { patch, blank } = buildPatch(original, before, draft);
    if (blank.length) return setBlankError(`Không được để trống: ${blank.join(", ")}.`);
    const badVar = invalidVariationFields(original, draft);
    if (badVar.length) return setBlankError(`Bảng biến thiên chưa hợp lệ ở: ${badVar.join(", ")}.`);
    if (Object.keys(patch).length === 0) return onClose();
    if (published) {
      dryRun.mutate({ patch, keyChanged: "answer" in patch || "accept" in patch });
    } else {
      save.mutate(patch);
    }
  };

  const apiError = dryRun.isError ? dryRun.error : save.isError ? save.error : null;
  const error = blankError ?? (apiError ? `Không lưu được. ${questionSaveError(apiError)}` : null);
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
        {published && !check && (
          <div className="bg-warn-bg text-warn-ink rounded-lg px-3 py-2.5 text-[13px]">
            Đề đã xuất bản: bản sửa chỉ áp dụng cho lượt làm mới. Bài đã làm và đang làm giữ câu cũ.
          </div>
        )}
        {check ? (
          <PublishCheck
            before={original}
            group={group}
            result={check.result}
            keyChanged={check.keyChanged}
            pending={save.isPending}
            error={save.isError ? `Không xuất bản được bản sửa. ${questionSaveError(save.error)}` : null}
            onBack={() => {
              save.reset();
              setCheck(null);
            }}
            onPublish={(regrade) => save.mutate(regrade === undefined ? check.patch : { ...check.patch, regrade })}
          />
        ) : (
          <>
            <div className="flex gap-5 flex-wrap items-start">
              <form
                id={`${id}-form`}
                aria-label={title}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) submit();
                }}
                className="flex-[1_1_380px] min-w-0 flex flex-col gap-3.5"
              >
                <span className="text-xs text-muted">Công thức viết theo LaTeX giữa hai dấu $…$; **đậm**, *nghiêng*.</span>
                <BlocksField
                  label="Đề bài"
                  rows={4}
                  blocks={draft.content}
                  onChange={(content) => update({ content })}
                  onUploadingChange={(busy) => setFieldUploading("content", busy)}
                />
                {draft.parts.map((p, i) => (
                  <BlocksField
                    key={i}
                    label={q.type === "mcq" ? `Phương án ${CHOICES[i]}` : `Ý ${STATEMENTS[i]}`}
                    blocks={p}
                    onChange={(b) => update({ parts: draft.parts.map((x, k) => (k === i ? b : x)) })}
                    onUploadingChange={(busy) => setFieldUploading(`part-${i}`, busy)}
                  />
                ))}
                {q.type !== "essay" && (
                  <div className="flex items-end gap-2.5 flex-wrap bg-bg rounded-[10px] p-3">
                    <AnswerFields id={id} type={q.type} value={draft.answer} onChange={(answer) => update({ answer })} />
                  </div>
                )}
                <BlocksField
                  label="Lời giải"
                  rows={4}
                  blocks={draft.solution}
                  onChange={(solution) => update({ solution })}
                  onUploadingChange={(busy) => setFieldUploading("solution", busy)}
                />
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
              <section ref={previewRef} aria-label="Xem trước" className="flex-[1_1_380px] min-w-0 bg-bg rounded-xl p-3 flex flex-col gap-2 lg:sticky lg:top-0">
                <h3 className="m-0 text-sm text-navy">Xem trước</h3>
                {katexErrors > 0 && (
                  <div role="status" className="bg-warn-bg border border-warn-line text-warn-ink rounded-lg px-2.5 py-2 text-xs font-semibold">
                    {`Có công thức không hiển thị được (${katexErrors} chỗ).`}
                  </div>
                )}
                <QuestionView q={previewQuestion(original, before, draft)} group={group} showAnswer preview />
              </section>
            </div>
            {regradePrompt && (
              <div className="flex flex-col gap-2.5">
                <RegradeChoice
                  attempts={regradePrompt.attempts}
                  value={regradeChoice}
                  onChange={setRegradeChoice}
                  disabled={save.isPending}
                  name={`draft-regrade-${q.number}`}
                />
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    disabled={save.isPending}
                    onClick={() => {
                      setRegradePrompt(null);
                      setRegradeChoice(null);
                      save.reset();
                    }}
                    className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-sm font-semibold text-navy"
                  >
                    Huỷ
                  </button>
                  <button
                    type="button"
                    disabled={save.isPending || regradeChoice === null}
                    onClick={() => save.mutate({ ...regradePrompt.patch, regrade: regradeChoice! })}
                    className="min-h-11 px-4 rounded-[10px] border-none bg-blue text-white text-sm font-semibold disabled:opacity-45"
                  >
                    {save.isPending ? "Đang lưu…" : "Xác nhận"}
                  </button>
                </div>
              </div>
            )}
            {error && (
              <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
                {error}
              </div>
            )}
            {!regradePrompt && (
              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} disabled={busy || uploading} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-sm font-semibold text-navy">
                  Huỷ
                </button>
                <button
                  type="submit"
                  form={`${id}-form`}
                  disabled={busy || uploading}
                  className="min-h-11 px-4 rounded-[10px] border-none bg-navy text-white text-sm font-semibold disabled:opacity-45"
                >
                  {dryRun.isPending
                    ? "Đang kiểm tra…"
                    : save.isPending
                      ? "Đang lưu…"
                      : uploading
                        ? "Đang tải ảnh…"
                        : published
                          ? "Kiểm tra trước khi xuất bản"
                          : "Lưu câu"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
