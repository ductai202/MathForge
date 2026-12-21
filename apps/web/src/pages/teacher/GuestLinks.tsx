import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GuestLinkCreate, GuestLinkKind, GuestLinkStatus, GuestLinkSummary } from "@ttc/core";
import { api, ApiError } from "../../lib/api";
import { formatDayMonth } from "../../lib/format";
import { teacherError } from "../../lib/teacher-errors";
import type { ExamListItem } from "../../lib/types";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { ExposedDialog, exposedReason } from "../../components/teacher/ExposedDialog";
import { QrDialog } from "../../components/teacher/QrDialog";
import { TableScroll } from "../../components/TableScroll";

const LINKS = ["guest-links"] as const;
const TZ = "Asia/Ho_Chi_Minh";

const ERRORS: Record<string, string> = {
  exam_no_duration: "Đề chưa có thời gian làm bài. Đặt thời gian ở trang xem trước đề.",
  exam_not_published: "Đề chưa xuất bản.",
};

const STATUS: Record<GuestLinkStatus, { label: string; cls: string }> = {
  open: { label: "Đang mở", cls: "text-[#1E6B45] bg-[#E3F2EA]" },
  used: { label: "Đã dùng", cls: "text-muted bg-chip" },
  expired: { label: "Hết hạn", cls: "text-[#A3341F] bg-[#FBE7E1]" },
  locked: { label: "Khoá", cls: "text-[#A3341F] bg-[#FBE7E1]" },
};

const KINDS: { kind: GuestLinkKind; title: string; hint: string }[] = [
  { kind: "public", title: "Link công khai", hint: "Đăng lên Facebook, nhóm Zalo. Mỗi số điện thoại làm 1 lần." },
  { kind: "invite", title: "Link mời 1 người", hint: "Gửi riêng cho 1 phụ huynh hoặc học sinh. Dùng xong thì khoá." },
];

/** Hôm nay (giờ Việt Nam) cộng `days` ngày, dạng yyyy-MM-dd. */
function defaultExpiry(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  return new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
}

/** 23:59:59 giờ Việt Nam của ngày đó, dạng ISO UTC. */
function endOfDayVn(date: string): string {
  return new Date(`${date}T23:59:59+07:00`).toISOString();
}

const publicUrl = (code: string) => `${window.location.origin}/k/${code}`;

function LinkBox({ code }: { code: string }) {
  const url = publicUrl(code);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [qr, setQr] = useState(false);
  const codeRef = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    setCopied(false);
    setFailed(false);
  }, [code]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setFailed(false);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
      const el = codeRef.current;
      const sel = window.getSelection?.();
      if (el && sel) {
        const r = document.createRange();
        r.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }
  };
  const btn = "min-h-11 px-3.5 rounded-lg border border-[#8FB3C7] bg-white text-navy text-[13px] font-semibold";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2.5 bg-[#EAF3FB] rounded-[10px] px-3 py-2.5 flex-wrap">
        <code ref={codeRef} className="flex-1 min-w-[200px] text-sm text-navy font-mono break-all">
          {url}
        </code>
        <button type="button" onClick={copy} className={btn}>
          {copied ? "Đã chép" : "Sao chép"}
        </button>
        <button type="button" onClick={() => setQr(true)} className={btn}>
          Mã QR
        </button>
      </div>
      {failed && <span className="text-xs text-bad">Không sao chép tự động được, hãy chọn link ở trên và sao chép thủ công.</span>}
      {qr && <QrDialog url={url} onClose={() => setQr(false)} />}
    </div>
  );
}

export default function GuestLinks() {
  const qc = useQueryClient();
  const exams = useQuery({ queryKey: ["exams"], queryFn: () => api<{ items: ExamListItem[] }>("/exams") });
  const links = useQuery({ queryKey: LINKS, queryFn: () => api<GuestLinkSummary[]>("/guest-links") });

  const published = (exams.data?.items ?? []).filter((e) => e.status === "published");
  const [examId, setExamId] = useState("");
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState(() => defaultExpiry(14));
  const [kind, setKind] = useState<GuestLinkKind>("public");
  const [showAnswers, setShowAnswers] = useState(true);
  const [shownCode, setShownCode] = useState<string | null>(null);
  const [locking, setLocking] = useState<string | null>(null);
  const [nameErr, setNameErr] = useState(false);

  const chosenExam = examId || published[0]?.id || "";

  const create = useMutation({
    mutationFn: (body: GuestLinkCreate & { force?: boolean }) => api<GuestLinkSummary>("/guest-links", { method: "POST", json: body }),
    onSuccess: (l) => {
      setShownCode(l.code);
      setName("");
      qc.invalidateQueries({ queryKey: LINKS });
    },
    // Không để LinkBox của link trước nằm cạnh lỗi tạo link mới (dễ nhầm là link vừa tạo).
    onError: () => setShownCode(null),
  });
  const lock = useMutation({
    mutationFn: (id: string) => api<void>(`/guest-links/${id}/lock`, { method: "POST" }),
    onSettled: () => {
      setLocking(null);
      qc.invalidateQueries({ queryKey: LINKS });
    },
  });

  const exposed = create.isError ? exposedReason(create.error) : null;
  const errText = (e: unknown) => (e instanceof ApiError && ERRORS[e.code]) || teacherError(e);
  const trimmed = name.trim();
  const canCreate = !!trimmed && !!chosenExam && !!expiry && !create.isPending;
  const items = links.data ?? [];

  const submit = () => {
    if (!trimmed) return setNameErr(true);
    if (!canCreate) return;
    create.mutate({ examId: chosenExam, name: trimmed, kind, expiresAt: endOfDayVn(expiry), showAnswers });
  };
  const onLock = (l: GuestLinkSummary) => {
    if (!window.confirm("Khoá link này? Người đang làm dở vẫn nộp được bài.")) return;
    setLocking(l.id);
    lock.mutate(l.id);
  };

  const field = "h-[42px] border border-border rounded-lg px-2.5 text-sm font-normal bg-white";
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Link khách</h1>
        <span className="text-sm text-muted">Cho người chưa có tài khoản làm thử đề, để lại tên và số điện thoại</span>
      </div>

      <section className="bg-white rounded-[14px] p-5 flex flex-col gap-4">
        <h2 className="m-0 text-base text-navy">Tạo link mới</h2>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex gap-3 flex-wrap">
            <label className="flex-[2_1_260px] min-w-0 flex flex-col gap-1.5 text-[13px] font-semibold">
              Đề
              <select value={chosenExam} onChange={(e) => setExamId(e.target.value)} className={`${field} w-full min-w-0 max-w-full`}>
                {published.length === 0 && <option value="">Chưa có đề đã xuất bản</option>}
                {published.map((e) => (
                  <option key={e.id} value={e.id}>{`${e.title} (${e.questionCount} câu)`}</option>
                ))}
              </select>
            </label>
            <div className="flex-[2_1_220px] flex flex-col gap-1.5">
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              Tên link
              <input
                value={name}
                maxLength={80}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameErr(false);
                }}
                aria-invalid={nameErr || undefined}
                placeholder="Ví dụ: Test HSA tháng 12"
                className={field}
              />
            </label>
              {nameErr && (
                <span role="alert" className="text-xs text-bad">
                  Nhập tên link.
                </span>
              )}
            </div>
            <label className="flex-[1_1_160px] flex flex-col gap-1.5 text-[13px] font-semibold">
              Hết hạn
              <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className={field} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-1">
            {KINDS.map((k) => {
              const on = kind === k.kind;
              return (
                <button
                  key={k.kind}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setKind(k.kind)}
                  className={`text-left px-3.5 py-3 rounded-[10px] border-2 flex flex-col gap-[3px] min-h-11 ${
                    on ? "border-[#1F6FB2] bg-[#EAF3FB]" : "border-line bg-white"
                  }`}
                >
                  <b className="text-sm text-navy">{k.title}</b>
                  <span className="text-xs text-muted">{k.hint}</span>
                </button>
              );
            })}
          </div>
          <div className="flex gap-3 items-center flex-wrap">
            <label className="flex gap-2.5 items-center text-sm min-h-11">
              <input type="checkbox" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} className="w-[18px] h-[18px]" />
              Hiện đáp án sau khi nộp
            </label>
            <span className="flex-1" />
            <button
              type="submit"
              aria-disabled={!canCreate}
              className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold aria-disabled:opacity-60"
            >
              Tạo link
            </button>
          </div>
        </form>
        {create.isError && !exposed && <ErrorBox>{errText(create.error)}</ErrorBox>}
        {shownCode && <LinkBox code={shownCode} />}
      </section>

      {links.isError && <ErrorBox>Không tải được danh sách link. {teacherError(links.error)}</ErrorBox>}
      {lock.isError && <ErrorBox>Không khoá được link. {teacherError(lock.error)}</ErrorBox>}
      {links.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {links.data && items.length === 0 && <span className="text-sm text-muted">Chưa có link nào.</span>}
      {items.length > 0 && (
        <TableScroll className="bg-white rounded-xl" label="Danh sách link khách">
          <table className="w-full min-w-[760px] text-sm text-left border-separate border-spacing-0">
            <thead>
              <tr className="text-xs text-muted">
                {[
                  ["Link", ""],
                  ["Loại", ""],
                  ["Lượt mở", "text-right"],
                  ["Đã làm", "text-right"],
                  ["Hết hạn", ""],
                  ["Trạng thái", ""],
                ].map(([h, cls]) => (
                  <th key={h} scope="col" className={`px-3.5 py-3 font-semibold border-b border-line ${cls}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((l) => {
                const st = STATUS[l.status];
                const cell = "px-3.5 py-3 border-b border-line-soft";
                return (
                  <tr key={l.id}>
                    <th scope="row" className={`${cell} font-semibold text-left`}>
                      <button
                        type="button"
                        onClick={() => setShownCode(l.code)}
                        className="bg-transparent border-none p-0 min-h-11 text-left font-semibold text-blue cursor-pointer"
                      >
                        {l.name}
                      </button>
                    </th>
                    <td className={cell}>{l.kind === "public" ? "Công khai" : "Mời 1 người"}</td>
                    <td className={`${cell} text-right`}>{l.openCount}</td>
                    <td className={`${cell} text-right`}>
                      <Link to={`/teacher/guests?link=${l.id}`}>{l.attemptCount}</Link>
                    </td>
                    <td className={`${cell} text-muted`}>{formatDayMonth(l.expiresAt)}</td>
                    <td className={cell}>
                      <span className={`text-xs font-bold rounded-md px-2 py-[3px] ${st.cls}`}>{st.label}</span>
                      {l.status === "open" && (
                        <button
                          type="button"
                          aria-label={`Khoá link ${l.name}`}
                          disabled={locking === l.id}
                          onClick={() => onLock(l)}
                          className="ml-1.5 min-h-11 px-1 bg-transparent border-none text-[13px] text-blue"
                        >
                          Khoá
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
      {exposed && create.variables && (
        <ExposedDialog reason={exposed} onCancel={() => create.reset()} onConfirm={() => create.mutate({ ...create.variables!, force: true })} />
      )}
    </>
  );
}
