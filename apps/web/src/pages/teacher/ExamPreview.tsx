import { PlaceInCatalog } from "../../components/teacher/PlaceInCatalog";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { examSections, sectionLabel, type Block, type QuestionEditResult, type QuestionInput, type QuestionStat, type QuestionStatsView } from "@ttc/core";
import { QuestionView, isFlagged } from "../../components/QuestionView";
import { RichContent } from "../../components/RichContent";
import { AnswerFields, CHOICES, STATEMENTS, answerDraft, answerPatch } from "../../components/teacher/AnswerFields";
import { RegradeChoice, formatRegradeSummary } from "../../components/teacher/PublishCheck";
import { QuestionEditor } from "../../components/teacher/QuestionEditor";
import { RevisionHistory } from "../../components/teacher/RevisionHistory";
import { RubricEditor } from "../../components/teacher/RubricEditor";
import { api, ApiError, errorMessage } from "../../lib/api";
import { questionSaveError } from "../../lib/question-errors";
import { teacherError } from "../../lib/teacher-errors";
import { FLAG_TAG, formatDateTime, SOURCE_LABEL } from "../../lib/format";
import type { ExamDetail } from "../../lib/types";
import { StatusChip } from "./Exams";

const isAssigned = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "exam_assigned";

type Patch = { answer?: unknown; accept?: string[]; tags?: string[]; regrade?: boolean };

function QuickEdit({
  q,
  flagged,
  onSave,
  saving,
  error,
}: {
  q: QuestionInput;
  flagged: boolean;
  onSave: (p: Patch) => void;
  saving: boolean;
  error: string | null;
}) {
  const [draft, setDraft] = useState(() => answerDraft(q));
  const id = `q${q.number}`;
  const emptyShort = q.type === "short_answer" && draft.text.trim() === "";

  const submit = () => {
    const patch: Patch = answerPatch(q.type, draft);
    if (flagged) patch.tags = (q.tags ?? []).filter((t) => t !== FLAG_TAG);
    onSave(patch);
  };

  return (
    <form
      aria-label={`Sửa đáp án câu ${q.number}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!emptyShort && !saving) submit();
      }}
      className="flex items-end gap-2.5 flex-wrap bg-bg rounded-[10px] p-3"
    >
      <AnswerFields id={id} type={q.type} value={draft} onChange={setDraft} />
      <button
        type="submit"
        disabled={saving || emptyShort}
        className="min-h-11 px-3.5 rounded-lg border-none bg-navy text-white text-[13px] font-semibold"
      >
        {flagged ? "Lưu & bỏ cờ" : "Lưu"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-bad basis-full">
          {error}
        </span>
      )}
    </form>
  );
}

/** Dòng thống kê dưới mỗi câu khi mở xem trước từ bảng điểm (`?assignment=`). */
function QuestionStatLine({ q, stat }: { q: QuestionInput; stat: QuestionStat }) {
  const head =
    stat.pctCorrect == null ? "Chưa có bài nộp" : `${stat.pctCorrect}% đúng · bỏ trống ${stat.blank}`;
  const wrongTexts = stat.topWrongTexts ?? [];
  const max = Math.max(1, ...CHOICES.map((l) => stat.choices?.[l] ?? 0));
  return (
    <div data-testid={`qstat-${q.number}`} className="bg-bg rounded-[10px] px-3 py-2.5 text-[13px] text-muted flex flex-col gap-1.5">
      <span>
        {head}
        {stat.counted > 0 && stat.type === "mcq" && stat.choices && (
          <>
            {" · "}
            {CHOICES.map((l, i) => (
              <span key={l}>
                {i > 0 && " · "}
                {q.type === "mcq" && q.answer === l ? <b className="text-ink">{`${l} ${stat.choices![l] ?? 0}`}</b> : `${l} ${stat.choices![l] ?? 0}`}
              </span>
            ))}
          </>
        )}
        {stat.counted > 0 && stat.type === "true_false" && stat.statementsWrong && (
          <>{` · Sai theo ý: ${stat.statementsWrong.map((n, i) => `${STATEMENTS[i]} ${n}`).join(" · ")}`}</>
        )}
        {stat.counted > 0 && stat.type === "short_answer" && wrongTexts.length > 0 && (
          <>{` · Hay ghi sai: ${wrongTexts.map((w) => `${w.text} (${w.count})`).join(", ")}`}</>
        )}
      </span>
      {stat.counted > 0 && stat.type === "mcq" && stat.choices && (
        <div aria-hidden="true" className="flex gap-1 items-end h-6">
          {CHOICES.map((l) => {
            const n = stat.choices![l] ?? 0;
            const right = q.type === "mcq" && q.answer === l;
            return (
              <div key={l} className="flex-1 flex flex-col justify-end h-full bg-[#EEF3F6] rounded-sm overflow-hidden">
                <div className={right ? "bg-ok" : "bg-[#C0392B]/60"} style={{ height: `${(n / max) * 100}%` }} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function EditableQuestion({
  examId,
  q,
  stat,
  group,
  published,
}: {
  examId: string;
  q: QuestionInput;
  stat?: QuestionStat;
  group?: Block[];
  published: boolean;
}) {
  const qc = useQueryClient();
  const flagged = isFlagged(q);
  const [open, setOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [regradePrompt, setRegradePrompt] = useState<{ patch: Patch; attempts: number } | null>(null);
  const [regradeChoice, setRegradeChoice] = useState<boolean | null>(null);
  const save = useMutation({
    mutationFn: (p: Patch) => api<QuestionEditResult>(`/exams/${examId}/questions/${q.number}`, { method: "PATCH", json: p }),
    onSuccess: async (res) => {
      setOpen(false);
      setRegradePrompt(null);
      setRegradeChoice(null);
      const msg = res && typeof res.regraded === "number" && typeof res.skipped === "number"
        ? formatRegradeSummary(res.regraded, res.skipped)
        : null;
      if (msg) setNotice(msg);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["exam", examId] }),
        qc.invalidateQueries({ queryKey: ["exams"] }),
        qc.invalidateQueries({ queryKey: ["question-revisions", examId, q.number] }),
      ]);
    },
    onError: (e, vars) => {
      if (e instanceof ApiError && e.status === 409 && e.code === "regrade_choice_required") {
        const attempts = (e.body as { attempts?: number } | null)?.attempts;
        setRegradePrompt({ patch: vars, attempts: typeof attempts === "number" ? attempts : 0 });
        setRegradeChoice(null);
      }
    },
  });
  const editing = flagged || open;
  const isRegrade409 = save.error instanceof ApiError && save.error.status === 409 && save.error.code === "regrade_choice_required";
  const saveError = save.isError && !isRegrade409 ? `Không lưu được. ${questionSaveError(save.error)}` : null;
  return (
    <>
      <QuestionView
        q={q}
        showAnswer
        footer={
          <>
            {stat && <QuestionStatLine q={q} stat={stat} />}
            {notice && (
              <div role="status" className="bg-ok-soft text-ok rounded-lg px-3 py-2 text-[13px] font-medium">
                {notice}
              </div>
            )}
            {q.type === "essay" && <RubricEditor key={JSON.stringify(q.rubric)} examId={examId} number={q.number} rubric={q.rubric} />}
            {q.type !== "essay" && editing && (
              // key: đáp án đổi từ hộp "Sửa câu" thì form nhanh nạp lại, không giữ giá trị cũ.
              <QuickEdit
                key={JSON.stringify(answerDraft(q))}
                q={q}
                flagged={flagged}
                saving={save.isPending}
                error={regradePrompt ? null : saveError}
                onSave={(p) => {
                  setRegradePrompt(null);
                  setNotice(null);
                  save.mutate(p);
                }}
              />
            )}
            {regradePrompt && (
              <div className="flex flex-col gap-2.5">
                <RegradeChoice
                  attempts={regradePrompt.attempts}
                  value={regradeChoice}
                  onChange={setRegradeChoice}
                  disabled={save.isPending}
                  name={`quick-regrade-${q.number}`}
                />
                {saveError && (
                  <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2 text-[13px]">
                    {saveError}
                  </div>
                )}
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    disabled={save.isPending}
                    onClick={() => {
                      setRegradePrompt(null);
                      setRegradeChoice(null);
                      save.reset();
                    }}
                    className="min-h-11 px-3.5 rounded-lg border border-border bg-white text-[13px] font-semibold text-navy"
                  >
                    Huỷ
                  </button>
                  <button
                    type="button"
                    disabled={save.isPending || regradeChoice === null}
                    onClick={() => save.mutate({ ...regradePrompt.patch, regrade: regradeChoice! })}
                    className="min-h-11 px-3.5 rounded-lg border-none bg-blue text-white text-[13px] font-semibold disabled:opacity-45"
                  >
                    {save.isPending ? "Đang lưu…" : "Xác nhận"}
                  </button>
                </div>
              </div>
            )}
            <div className="flex gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setEditorOpen(true)}
                className="min-h-11 px-3 rounded-lg border border-border bg-white text-[13px] font-semibold text-navy"
                aria-label={`Sửa câu ${q.number}`}
              >
                Sửa câu
              </button>
              {q.type !== "essay" && !editing && (
                <button
                  type="button"
                  onClick={() => setOpen(true)}
                  className="min-h-11 px-3 rounded-lg border border-border bg-white text-[13px] font-semibold text-navy"
                  aria-label={`Sửa đáp án câu ${q.number}`}
                >
                  Sửa đáp án
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="min-h-11 px-3 rounded-lg border border-border bg-white text-[13px] font-semibold text-navy"
                aria-label={`Lịch sử câu ${q.number}`}
              >
                Lịch sử
              </button>
            </div>
          </>
        }
      />
      {editorOpen && (
        <QuestionEditor
          examId={examId}
          q={q}
          group={group}
          published={published}
          onClose={() => setEditorOpen(false)}
          onNotice={setNotice}
        />
      )}
      {historyOpen && <RevisionHistory examId={examId} number={q.number} onClose={() => setHistoryOpen(false)} />}
    </>
  );
}

const TYPE_COUNT_LABEL = { mcq: "trắc nghiệm", true_false: "đúng/sai", short_answer: "trả lời ngắn", essay: "tự luận" } as const;

export default function ExamPreview() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [blocked, setBlocked] = useState<{ count: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [duration, setDuration] = useState<string | null>(null);

  const [params] = useSearchParams();
  const assignmentId = params.get("assignment") ?? "";
  const qstats = useQuery({
    queryKey: ["question-stats", assignmentId],
    enabled: !!assignmentId,
    retry: false,
    queryFn: () => api<QuestionStatsView>(`/assignments/${assignmentId}/question-stats`),
  });
  const statBy = useMemo(() => new Map((qstats.data?.questions ?? []).map((s) => [s.number, s])), [qstats.data]);

  const detail = useQuery({ queryKey: ["exam", id], queryFn: () => api<ExamDetail>(`/exams/${id}`) });

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["exam", id] }), qc.invalidateQueries({ queryKey: ["exams"] })]);

  const publish = useMutation({
    mutationFn: (force: boolean) => api<{ status: string }>(`/exams/${id}/publish${force ? "?force=true" : ""}`, { method: "POST" }),
    onSuccess: () => {
      setBlocked(null);
      setActionError(null);
      return refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && e.code === "has_flagged_questions") {
        const n = (e.body as { count?: number } | null)?.count;
        setBlocked({ count: typeof n === "number" ? n : 0 });
        setActionError(null);
      } else setActionError(`Không xuất bản được. ${errorMessage(e)}`);
    },
  });
  const unpublish = useMutation({
    mutationFn: () => api<{ status: string }>(`/exams/${id}/unpublish`, { method: "POST" }),
    onSuccess: () => {
      setActionError(null);
      return refresh();
    },
    onError: (e) => setActionError(isAssigned(e) ? teacherError(e) : `Không gỡ xuất bản được. ${errorMessage(e)}`),
  });
  const remove = useMutation({
    mutationFn: () => api<void>(`/exams/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["exams"] });
      navigate("/teacher/exams", { replace: true });
    },
    onError: (e) => {
      setConfirmDelete(false);
      setActionError(isAssigned(e) ? teacherError(e) : `Không xoá được. ${errorMessage(e)}`);
    },
  });
  const patchMeta = useMutation({
    mutationFn: (body: { durationMinutes: number }) => api<unknown>(`/exams/${id}`, { method: "PATCH", json: body }),
    onSuccess: () => refresh(),
    onError: (e) => setActionError(`Không lưu được thời gian. ${errorMessage(e)}`),
  });

  const data = detail.data;
  const flagged = useMemo(() => (data?.questions ?? []).filter(isFlagged), [data]);
  const groupFirst = useMemo(() => {
    const first = new Map<string, number>();
    const members = new Map<string, number[]>();
    for (const q of data?.questions ?? []) {
      if (!q.groupId) continue;
      if (!first.has(q.groupId)) first.set(q.groupId, q.number);
      members.set(q.groupId, [...(members.get(q.groupId) ?? []), q.number]);
    }
    return { first, members };
  }, [data]);
  /** Số câu mở đầu mỗi phần -> tên phần; cùng cách chia phần với bài làm của học sinh. */
  const sectionStart = useMemo(() => {
    const qs = data?.questions ?? [];
    const sections = examSections(qs.map((q) => ({ number: q.number, type: q.type, groupKey: q.groupId ?? null })));
    const out = new Map<number, string>();
    if (sections) qs.forEach((q, i) => {
      const s = sections.get(q.number)!;
      if (i === 0 || sections.get(qs[i - 1]!.number) !== s) out.set(q.number, sectionLabel(s, q.type));
    });
    return out;
  }, [data]);

  if (detail.isPending) return <span className="text-sm text-muted">Đang tải…</span>;
  if (detail.isError || !data) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <>
        <Link to="/teacher/exams" className="text-[13px]">‹ Đề thi</Link>
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
          {notFound ? "Không tìm thấy đề này." : "Không tải được đề."}
        </div>
      </>
    );
  }

  const { exam, questions } = data;
  const status = exam.status ?? "draft";
  const isDraft = status === "draft";
  const flaggedCount = blocked ? blocked.count : flagged.length;
  const filterActive = onlyFlagged && flagged.length > 0;
  const visible = filterActive ? questions.filter(isFlagged) : questions;
  const groups = new Map(data.groups.map((g) => [g.id, g.content]));
  const counts = { mcq: 0, true_false: 0, short_answer: 0, essay: 0 };
  for (const q of questions) counts[q.type]++;
  const busy = publish.isPending || unpublish.isPending;
  const durationShown = duration ?? (exam.durationMinutes != null ? String(exam.durationMinutes) : "");

  const meta = [
    exam.code,
    `${questions.length} câu`,
    exam.source ? `nhập qua ${SOURCE_LABEL[exam.source] ?? exam.source}` : null,
    exam.createdAt ? formatDateTime(exam.createdAt) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <Link to="/teacher/exams" className="text-[13px]">‹ Đề thi</Link>

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="m-0 text-2xl text-navy">{exam.title}</h1>
            <StatusChip status={status} />
          </div>
          <span className="text-[13px] text-muted">{meta}</span>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          {isDraft && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-bad text-sm font-semibold"
            >
              Xoá nháp
            </button>
          )}
          {isDraft && confirmDelete && (
            <span className="flex items-center gap-2 text-[13px]">
              Xoá bản nháp này?
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
                className="min-h-11 px-3.5 rounded-[10px] border-none bg-bad text-white text-sm font-semibold"
              >
                Xoá hẳn
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-11 px-3.5 rounded-[10px] border border-border bg-white text-sm"
              >
                Huỷ
              </button>
            </span>
          )}
          {isDraft ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => publish.mutate(false)}
              className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
            >
              Xuất bản
            </button>
          ) : (
            <>
            <Link
              to={`/teacher/assign?exam=${id}`}
              className="flex items-center min-h-11 px-[18px] rounded-[10px] bg-blue text-white hover:text-white text-sm font-semibold"
            >
              Giao đề
            </Link>
            <button
              type="button"
              disabled={busy}
              onClick={() => unpublish.mutate()}
              className="min-h-11 px-[18px] rounded-[10px] border border-border bg-white text-navy text-sm font-semibold"
            >
              Gỡ xuất bản
            </button>
            </>
          )}
        </div>
      </div>

      {assignmentId && qstats.data && (
        <div role="status" className="bg-white border-l-4 border-blue rounded-[10px] px-4 py-2.5 text-sm text-navy font-semibold">
          {`Thống kê theo bài giao · ${qstats.data.assignment.targetsLabel} · ${qstats.data.counted} bài`}
        </div>
      )}

      {actionError && (
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
          {actionError}
        </div>
      )}

      {flaggedCount > 0 && (
        <div className="flex items-center gap-3 bg-warn-bg border border-warn-line rounded-[10px] px-4 py-3 text-sm text-warn-text flex-wrap">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6B4300" strokeWidth="2" aria-hidden="true">
            <path d="M12 3l10 18H2z" />
            <path d="M12 10v4M12 17v.5" />
          </svg>
          <span className="flex-1 min-w-[240px]">
            <b>{`Còn ${flaggedCount} câu cần kiểm tra`}</b>
            {flagged.length > 0 && ` (câu ${flagged.map((q) => q.number).join(", ")})`}. Sửa xong rồi hãy xuất bản.
          </span>
          {flagged.length > 0 && (
            <button
              type="button"
              onClick={() => setOnlyFlagged((v) => !v)}
              className="min-h-11 px-2 bg-transparent border-none font-semibold text-warn-ink"
            >
              {onlyFlagged ? "Xem tất cả câu" : `Chỉ xem ${flagged.length} câu này`}
            </button>
          )}
          {blocked && (
            <button
              type="button"
              disabled={publish.isPending}
              onClick={() => publish.mutate(true)}
              className="min-h-11 px-3.5 rounded-lg border border-warn-border bg-white text-warn-ink text-[13px] font-semibold"
            >
              Vẫn xuất bản
            </button>
          )}
        </div>
      )}

      <div className="flex gap-5 flex-wrap items-start">
        <div className="flex-[999_1_520px] min-w-0 flex flex-col gap-3.5">
          {visible.map((q) => {
            const g = q.groupId ?? null;
            const showGroup = g && groupFirst.first.get(g) === q.number && !filterActive;
            const nums = g ? (groupFirst.members.get(g) ?? []) : [];
            return (
              <div key={q.number} className="flex flex-col gap-3.5">
                {!filterActive && sectionStart.has(q.number) && <h2 className="m-0 text-base text-navy">{sectionStart.get(q.number)}</h2>}
                {showGroup && (
                  <section
                    aria-label="Đoạn dẫn chung"
                    className="bg-white rounded-xl px-5 py-[18px] flex flex-col gap-2 border-l-4 border-blue text-[15px]"
                  >
                    <span className="text-[13px] font-bold text-navy">
                      {nums.length > 1 ? `Đoạn dẫn chung · câu ${nums[0]}–${nums[nums.length - 1]}` : `Đoạn dẫn chung · câu ${nums[0]}`}
                    </span>
                    <RichContent blocks={groups.get(g!) ?? []} />
                  </section>
                )}
                <EditableQuestion
                  examId={id}
                  q={q}
                  stat={statBy.get(q.number)}
                  group={g ? groups.get(g) : undefined}
                  published={status === "published"}
                />
              </div>
            );
          })}
        </div>

        <aside className="flex-[1_1_260px] max-w-[300px] min-w-0 flex flex-col gap-3.5">
          <PlaceInCatalog
            target={{ examId: id }}
            suggestedPath={exam.catalogPath}
            published={status === "published"}
            onPublish={async (force) => void (await publish.mutateAsync(force))}
          />
          <section className="bg-white rounded-xl p-4 flex flex-col gap-2.5">
            <h2 className="m-0 text-sm text-navy">Câu hỏi</h2>
            <div className="grid grid-cols-[repeat(10,minmax(0,1fr))] gap-1 text-[11px] font-semibold text-center">
              {questions.map((q) => (
                <a
                  key={q.number}
                  href={`#q-${q.number}`}
                  aria-label={`Tới câu ${q.number}${isFlagged(q) ? " (cần kiểm tra)" : ""}`}
                  className={`rounded py-[5px] ${isFlagged(q) ? "bg-warn-chip text-warn-ink" : "bg-chip text-ink hover:text-ink"}`}
                >
                  {q.number}
                </a>
              ))}
            </div>
            <span className="text-xs text-muted">
              {(Object.keys(counts) as (keyof typeof counts)[])
                .filter((k) => counts[k] > 0)
                .map((k) => `${counts[k]} ${TYPE_COUNT_LABEL[k]}`)
                .join(" · ")}
            </span>
          </section>
          <section className="bg-white rounded-xl p-4 flex flex-col gap-2.5">
            <h2 className="m-0 text-sm text-navy">Thông tin đề</h2>
            <label htmlFor="dur" className="text-xs font-semibold">Thời gian mặc định (phút)</label>
            <input
              id="dur"
              inputMode="numeric"
              value={durationShown}
              onChange={(e) => setDuration(e.target.value.replace(/[^\d]/g, ""))}
              onBlur={() => {
                const n = Number(duration);
                if (duration !== null && n > 0 && n !== exam.durationMinutes) patchMeta.mutate({ durationMinutes: n });
                setDuration(null);
              }}
              className="h-11 border border-border rounded-lg px-2.5 text-sm"
            />
            {exam.tags && exam.tags.length > 0 && (
              <>
                <span className="text-xs font-semibold">Nhãn</span>
                <div className="flex gap-1.5 flex-wrap text-xs">
                  {exam.tags.map((t) => (
                    <span key={t} className="bg-tab text-navy-2 rounded-md px-2 py-1">
                      {t}
                    </span>
                  ))}
                </div>
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
