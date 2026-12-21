import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { isTopicTag, MAX_QUESTIONS } from "@ttc/core";
import type { BankFacets, BankPage, BankQuestion, BankQuestionDetail, QuestionType } from "@ttc/core";
import { QuestionView } from "../../components/QuestionView";
import { RichContent } from "../../components/RichContent";
import { ComposeDialog } from "../../components/teacher/ComposeDialog";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { formatNumber } from "../../lib/format";
import { teacherError } from "../../lib/teacher-errors";

const STORAGE_KEY = "ttc:bank:selected";
const TAGS_SHOWN = 12;
/** Máy chủ nhận tối đa 100 cách viết nhãn mỗi lần lọc. */
const MAX_SENT_TAGS = 100;
const LEVELS = ["NB", "TH", "VD", "VDC"] as const;
const TYPES: { key: QuestionType; label: string }[] = [
  { key: "mcq", label: "Trắc nghiệm" },
  { key: "true_false", label: "Đúng / Sai" },
  { key: "short_answer", label: "Trả lời ngắn" },
  { key: "essay", label: "Tự luận" },
];
const TYPE_LABEL: Record<QuestionType, string> = { mcq: "Trắc nghiệm", true_false: "Đúng / Sai", short_answer: "Trả lời ngắn", essay: "Tự luận" };
const CHIP = "bg-tab text-navy-2 rounded-md px-2 py-[3px]";
const LEGEND = "text-xs font-bold text-muted pb-1.5 p-0";

/** Lựa chọn mới khi bấm câu `q`. Câu lẻ: thêm/bỏ một id. Câu trong cụm: đang có bất kỳ id nào của cụm thì bỏ cả cụm,
 *  chưa có thì nối các id còn thiếu theo `groupMemberIds`. Vượt `max` thì trả "too_many" và không đổi gì. */
export function toggleSelection(selected: string[], q: Pick<BankQuestion, "id" | "groupMemberIds">, max: number): string[] | "too_many" {
  const members = q.groupMemberIds ?? [q.id];
  if (members.some((id) => selected.includes(id))) return selected.filter((id) => !members.includes(id));
  const next = [...selected, ...members];
  return next.length > max ? "too_many" : next;
}

function loadSelected(): string[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))].slice(0, MAX_QUESTIONS) : [];
  } catch {
    return [];
  }
}

function Detail({ id, fallback }: { id: string; fallback: React.ReactNode }) {
  const d = useQuery({ queryKey: ["bank-question", id], queryFn: () => api<BankQuestionDetail>(`/bank/questions/${id}`) });
  if (d.isError) return <><ErrorBox>Không tải được đáp án. {teacherError(d.error)}</ErrorBox>{fallback}</>;
  if (!d.data) return <>{fallback}<span className="text-[13px] text-muted" role="status">Đang tải đáp án…</span></>;
  return <QuestionView q={d.data.question} group={d.data.group ?? undefined} showAnswer />;
}

function Card({
  q,
  selected,
  onToggle,
}: {
  q: BankQuestion;
  selected: boolean;
  onToggle: () => void;
}) {
  const [open, setOpen] = useState(false);
  const topics = q.tags.filter(isTopicTag).slice(0, 2);
  const content = <RichContent blocks={q.content} />;
  return (
    <article className={`bg-white rounded-xl px-4 py-3.5 flex gap-3 border-2 ${selected ? "border-blue" : "border-transparent"}`}>
      <input type="checkbox" checked={selected} onChange={onToggle} aria-label={q.groupMemberIds && q.groupRange ? `Chọn cả nhóm câu ${q.groupRange[0]}–${q.groupRange[1]}` : `Chọn câu ${q.number}`} className="w-[18px] h-[18px] mt-0.5 flex-none" />
      <div className="flex flex-col gap-2 min-w-0 flex-1">
        {/* Bấm vào nội dung để xem đáp án; nút "Xem đáp án" bên dưới cho bàn phím. Đã mở thì chỉ nút "Thu gọn" mới đóng,
            để bôi đen chữ trong đáp án không làm thẻ co lại. */}
        <div
          data-testid="bank-card-content"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a, button, input, summary")) return;
            setOpen(true);
          }}
          className="text-sm leading-[1.55] cursor-pointer min-w-0 overflow-x-auto overflow-y-hidden py-1 -my-1"
        >
          {open ? <Detail id={q.id} fallback={content} /> : content}
        </div>
        <div className="flex gap-1.5 flex-wrap items-center text-xs">
          <span className={CHIP}>{TYPE_LABEL[q.type]}</span>
          {topics.map((t) => (
            <span key={t} className={CHIP}>
              {t}
            </span>
          ))}
          {q.level && <span className={CHIP}>{q.level}</span>}
          {q.flagged && <span className="bg-warn-bg text-warn-ink rounded-md px-2 py-[3px] font-semibold">Cần kiểm tra</span>}
          <span className="text-muted py-[3px]">
            <Link to={`/teacher/exams/${q.examId}#q-${q.number}`} aria-label={`Xem ở đề gốc: ${q.examTitle}, câu ${q.number}`}>
              {`${q.examTitle} · câu ${q.number}`}
            </Link>
            {q.pctCorrect != null && ` · ${q.pctCorrect}% làm đúng`}
            {q.groupRange && ` · nhóm câu ${q.groupRange[0]}–${q.groupRange[1]}`}
          </span>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="bg-transparent border-none p-0 text-blue text-xs underline-offset-2 hover:underline"
          >
            {open ? "Thu gọn" : "Xem đáp án"}
          </button>
        </div>
      </div>
    </article>
  );
}

/** Ngân hàng câu hỏi (GvNganHang.dc.html). Bộ lọc nằm trên query string; câu đã chọn giữ ở sessionStorage. */
export default function Bank() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = params.get("q") ?? "";
  const tagKeys = params.getAll("tag");
  const levels = (params.get("levels") ?? "").split(",").filter((l) => (LEVELS as readonly string[]).includes(l));
  const typesParam = (params.get("types") ?? "").split(",").filter((t) => TYPES.some((x) => x.key === t));
  const types = typesParam.length ? typesParam : TYPES.map((t) => t.key);

  // Timer debounce chạy sau khi render đã cũ: luôn đọc params mới nhất qua ref để không ghi đè bộ lọc vừa đổi.
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => update({ q: text }, true), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  /** `replace`: chỉ dùng khi gõ tìm kiếm (mỗi lần gõ không tạo một mục lịch sử); đổi bộ lọc đã chốt thì push để Back quay lại được. */
  function update(patch: Record<string, string | string[]>, replace = false) {
    const next = new URLSearchParams(paramsRef.current);
    for (const [k, v] of Object.entries(patch)) {
      next.delete(k);
      for (const x of Array.isArray(v) ? v : v ? [v] : []) next.append(k, x);
    }
    setParams(next, { replace });
  }

  const facets = useQuery({ queryKey: ["bank-facets"], queryFn: () => api<BankFacets>("/bank/facets") });
  const [showAllTags, setShowAllTags] = useState(false);

  // Mỗi nhãn đã chọn gửi mọi cách viết (variants) để lọc khớp hết. Bỏ trùng; quá 100 thì cắt và báo.
  // Khi chưa có facets (đang tải hoặc lỗi) thì không lọc theo nhãn: danh sách vẫn tải được.
  const { variants, tooManyVariants } = useMemo(() => {
    if (!facets.data) return { variants: [] as string[], tooManyVariants: false };
    const byKey = new Map(facets.data.tags.map((t) => [t.key, t.variants]));
    const all = [...new Set(tagKeys.flatMap((k) => byKey.get(k) ?? [k]))];
    return { variants: all.slice(0, MAX_SENT_TAGS), tooManyVariants: all.length > MAX_SENT_TAGS };
  }, [facets.data, tagKeys.join("\n")]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nhãn trên URL không có trong ngân hàng: hiện chip bỏ được, để không bị lọc bởi một nhãn vô hình.
  const unknownKeys = facets.data ? tagKeys.filter((k) => !facets.data.tags.some((t) => t.key === k)) : [];

  const parts: string[] = [];
  if (q) parts.push(`q=${encodeURIComponent(q)}`);
  // Tham số lặp `tags=a&tags=b` (nhãn có thể chứa dấu phẩy); một nhãn có dấu phẩy thì lặp hai lần để không bị hiểu là dạng cũ.
  const sentTags = variants.length === 1 && variants[0]!.includes(",") ? [variants[0]!, variants[0]!] : variants;
  for (const v of sentTags) parts.push(`tags=${encodeURIComponent(v)}`);
  if (levels.length) parts.push(`levels=${levels.join(",")}`);
  if (types.length < TYPES.length) parts.push(`types=${types.join(",")}`);
  const filterQs = parts.join("&");

  const list = useInfiniteQuery({
    queryKey: ["bank-questions", filterQs],
    queryFn: ({ pageParam }) =>
      api<BankPage>(`/bank/questions?${[filterQs, pageParam ? `offset=${pageParam}` : ""].filter(Boolean).join("&")}`),
    initialPageParam: 0,
    getNextPageParam: (p) => p.nextOffset ?? undefined,
    // Nhãn đã chọn cần biết variants trước khi gọi; nếu facets lỗi thì vẫn tải (không lọc nhãn) thay vì kẹt "Đang tải…".
    enabled: tagKeys.length === 0 || facets.isSuccess || facets.isError,
    placeholderData: keepPreviousData,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  const [selected, setSelected] = useState<string[]>(loadSelected);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(selected));
    } catch {
      /* sessionStorage bị chặn: chỉ mất khả năng giữ qua tải lại */
    }
  }, [selected]);
  const toggle = (q: BankQuestion) => {
    const next = toggleSelection(selected, q, MAX_QUESTIONS);
    if (next === "too_many") {
      setNotice(`Tối đa ${MAX_QUESTIONS} câu mỗi đề`);
    } else {
      setNotice(null);
      setSelected(next);
    }
  };
  const [composing, setComposing] = useState(false);

  const tags = facets.data?.tags ?? [];
  const shownTags = showAllTags
    ? tags
    : tags.filter((t, i) => i < TAGS_SHOWN || tagKeys.includes(t.key));
  const setLevel = (l: string) => update({ levels: levels.includes(l) ? levels.filter((x) => x !== l).join(",") : [...levels, l].join(",") });
  const setType = (t: QuestionType) => {
    const next = types.includes(t) ? types.filter((x) => x !== t) : [...types, t];
    if (next.length === 0) return;
    update({ types: next.length === TYPES.length ? "" : next.join(",") });
  };
  const emptyBank = facets.isSuccess && facets.data.totalQuestions === 0;

  return (
    <>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[26px] text-navy">Ngân hàng câu hỏi</h1>
          <span className="text-sm text-muted">
            {facets.data
              ? `${formatNumber(facets.data.totalQuestions)} câu từ ${formatNumber(facets.data.totalExams)} đề · lọc theo nhãn để ra đề mới`
              : "Lọc theo nhãn để ra đề mới"}
          </span>
        </div>
        <label className="flex items-center gap-2 h-[42px] w-[320px] max-w-full border border-line rounded-[10px] px-3 bg-white box-border">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#52646F" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input
            aria-label="Tìm câu hỏi"
            value={text}
            maxLength={100}
            onChange={(e) => setText(e.target.value)}
            className="border-none outline-none text-sm flex-1 min-w-0"
          />
        </label>
      </div>

      {facets.isError && (
        <ErrorBox>
          Không tải được bộ lọc. {teacherError(facets.error)}
          {tagKeys.length > 0 && " Danh sách bên dưới tạm thời chưa lọc theo nhãn."}{" "}
          <button type="button" onClick={() => void facets.refetch()} className="bg-transparent border-none p-0 text-bad underline">
            Thử lại
          </button>
        </ErrorBox>
      )}
      {tooManyVariants && (
        <ErrorBox>{`Chỉ lọc theo ${MAX_SENT_TAGS} cách viết nhãn đầu tiên. Hãy bỏ bớt nhãn đã chọn.`}</ErrorBox>
      )}

      <div className="flex gap-5 flex-wrap items-start">
        <aside className="flex-[1_1_220px] max-w-none min-[640px]:max-w-[250px] bg-white rounded-xl p-4 flex flex-col gap-4 text-sm">
          <fieldset className="border-none m-0 p-0 flex flex-col gap-2">
            <legend className={LEGEND}>CHUYÊN ĐỀ</legend>
            {facets.isSuccess && tags.length === 0 && <span className="text-[13px] text-muted">Chưa có nhãn chuyên đề nào.</span>}
            {shownTags.map((t) => (
              <label key={t.key} className="flex gap-2 items-center min-h-8">
                <input
                  type="checkbox"
                  checked={tagKeys.includes(t.key)}
                  onChange={() => update({ tag: tagKeys.includes(t.key) ? tagKeys.filter((k) => k !== t.key) : [...tagKeys, t.key] })}
                  className="w-4 h-4"
                />
                <span className="min-w-0">{t.label}</span>
                <span className="ml-auto text-muted">{formatNumber(t.count)}</span>
              </label>
            ))}
            {unknownKeys.map((k) => (
              <span key={k} className={`${CHIP} flex items-center gap-1.5 self-start`}>
                {`${k} (không còn trong ngân hàng)`}
                <button
                  type="button"
                  aria-label={`Bỏ nhãn ${k}`}
                  onClick={() => update({ tag: tagKeys.filter((x) => x !== k) })}
                  className="bg-transparent border-none p-0 text-navy-2 font-bold"
                >
                  ×
                </button>
              </span>
            ))}
            {!showAllTags && tags.length > shownTags.length && (
              <button type="button" onClick={() => setShowAllTags(true)} className="self-start min-h-8 bg-transparent border-none p-0 text-blue text-[13px]">
                Xem thêm
              </button>
            )}
          </fieldset>
          <fieldset className="border-none m-0 p-0 flex flex-col gap-2">
            <legend className={LEGEND}>MỨC ĐỘ</legend>
            <div className="flex gap-1.5 flex-wrap">
              {LEVELS.map((l) => {
                const on = levels.includes(l);
                return (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setLevel(l)}
                    className={`min-h-8 px-2.5 rounded-lg text-[13px] ${on ? "bg-navy text-white border-none" : "bg-white border border-line"}`}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset className="border-none m-0 p-0 flex flex-col gap-2">
            <legend className={LEGEND}>LOẠI CÂU</legend>
            {TYPES.map((t) => (
              <label key={t.key} className="flex gap-2 items-center min-h-8">
                <input
                  type="checkbox"
                  checked={types.includes(t.key)}
                  // Không cho bỏ chọn ô cuối cùng.
                  disabled={types.length === 1 && types[0] === t.key}
                  onChange={() => setType(t.key)}
                  className="w-4 h-4"
                />
                {t.label}
              </label>
            ))}
          </fieldset>
        </aside>

        <div className="flex-[999_1_420px] min-w-0 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 bg-navy text-white rounded-xl py-2.5 pr-2.5 pl-4 flex-wrap">
            <span className="text-sm">
              <b>{`${formatNumber(selected.length)} câu đã chọn`}</b>
              {list.data && ` · ${formatNumber(total)} câu khớp bộ lọc`}
            </span>
            <span className="flex gap-2 items-center">
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelected([]);
                    setNotice(null);
                  }}
                  className="min-h-10 px-2.5 bg-transparent border-none text-white text-[13px] underline"
                >
                  Bỏ chọn hết
                </button>
              )}
              <button
                type="button"
                disabled={selected.length === 0}
                onClick={() => setComposing(true)}
                className="min-h-10 px-3.5 rounded-lg bg-white text-navy text-[13px] font-bold border-none disabled:opacity-50"
              >
                Tạo đề từ câu đã chọn
              </button>
            </span>
          </div>
          {notice && <ErrorBox>{notice}</ErrorBox>}

          {!list.data && !list.isError && <span className="text-sm text-muted">Đang tải…</span>}
          {list.isError && (
            <ErrorBox>
              Không tải được danh sách câu hỏi. {teacherError(list.error)}{" "}
              <button type="button" onClick={() => void list.refetch()} className="bg-transparent border-none p-0 text-bad underline">
                Thử lại
              </button>
            </ErrorBox>
          )}
          {list.data && items.length === 0 && (
            <div className="bg-white rounded-xl px-4 py-8 text-center text-sm text-muted">
              {emptyBank ? "Ngân hàng chưa có câu nào. Nhập đề để có câu hỏi." : "Không có câu nào khớp bộ lọc. Thử bỏ bớt nhãn hoặc đổi từ khoá."}
            </div>
          )}
          {items.map((it) => (
            <Card key={it.id} q={it} selected={(it.groupMemberIds ?? [it.id]).every((id) => selected.includes(id))} onToggle={() => toggle(it)} />
          ))}
          {list.hasNextPage && (
            <button
              type="button"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
              className="self-center min-h-11 px-[18px] rounded-[10px] border border-line bg-white text-navy text-sm font-semibold"
            >
              {list.isFetchingNextPage ? "Đang tải…" : "Tải thêm"}
            </button>
          )}
        </div>
      </div>

      {composing && (
        <ComposeDialog
          questionIds={selected}
          onClose={() => setComposing(false)}
          onCreated={(examId) => {
            setSelected([]);
            void qc.invalidateQueries({ queryKey: ["exams"] });
            navigate(`/teacher/exams/${examId}`);
          }}
        />
      )}
    </>
  );
}
