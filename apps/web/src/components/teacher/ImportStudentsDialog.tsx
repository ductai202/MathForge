import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toXlsx, type ClassDetail, type RosterCheck, type RosterRow } from "@ttc/core";
import { ApiError, api } from "../../lib/api";
import { formatPhone, teacherError } from "../../lib/teacher-errors";
import { mapRosterRows, readRosterFile, type RosterCut } from "../../lib/roster";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { ErrorBox } from "./ErrorBox";
import { TableScroll } from "../TableScroll";

const TH = "px-3 py-2 border-b border-line text-xs text-muted font-semibold text-left whitespace-nowrap";
const TD = "px-3 py-2 border-b border-line-soft align-top";
const BTN_MAIN = "min-h-11 px-[18px] rounded-[10px] border-none bg-navy text-white text-sm font-semibold disabled:opacity-60";
const BTN_SEC = "min-h-11 px-4 rounded-[10px] border border-border bg-white text-ink-2 text-sm";
const BTN_LINK = "bg-transparent border-none p-0 min-h-11 text-[13px] font-semibold text-blue hover:text-navy-2";
/** Số request tạo tài khoản chạy song song (mỗi request băm một mật khẩu trên Worker). */
const CONCURRENCY = 2;
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type Checked = { row: RosterRow; check: RosterCheck; cut?: RosterCut };
type Outcome =
  | { kind: "done"; username: string; tempPassword: string }
  /** `conflict`: máy chủ trả 409 `phone_exists`. */
  | { kind: "failed"; message: string; retry: boolean; conflict?: boolean }
  /** Đã tạo trên máy chủ nhưng không nhận được phản hồi (mất mạng): không tạo lại, mật khẩu phải cấp lại. */
  | { kind: "unknown"; username: string };
type Job = { key: number; row: RosterRow; phone: string | null; outcome?: Outcome };

function checkText(c: RosterCheck): string {
  if (c.status === "ok") return "Hợp lệ";
  if (c.status === "already_member") return "Đã trong lớp";
  switch (c.error) {
    case "missing_name":
      return "Thiếu họ tên";
    case "name_too_long":
      return "Họ tên quá dài";
    case "invalid_phone":
      return "SĐT không hợp lệ";
    case "duplicate_in_file":
      return `Trùng SĐT với dòng ${(c.dupOf ?? 0) + 1}`;
    case "phone_exists":
      return c.username ? `SĐT đã có tài khoản (${c.username})` : "SĐT đã có tài khoản";
    default:
      return "Không hợp lệ";
  }
}

function checkError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "too_many_rows") return "Tối đa 300 học sinh mỗi lần";
    if (e.code === "payload_too_large" || e.status === 413) return "Danh sách quá lớn. Hãy chia thành nhiều file nhỏ hơn.";
    if (e.code === "invalid_body") return "Danh sách chưa đúng định dạng. Hãy dùng file mẫu.";
    if (e.status === 404) return "Không tìm thấy lớp này.";
  }
  return teacherError(e);
}

function createError(e: unknown): { message: string; retry: boolean; conflict?: boolean } {
  if (e instanceof ApiError) {
    if (e.code === "phone_exists") return { message: "SĐT đã có tài khoản", retry: false, conflict: true };
    if (e.status === 404) return { message: "Không tìm thấy lớp này", retry: false };
    if (e.status === 401) return { message: "Phiên đăng nhập đã hết. Đăng nhập lại rồi thử lại.", retry: true };
    if (e.status === 400) return { message: "Thông tin chưa hợp lệ", retry: false };
    return { message: "Máy chủ đang bận, chưa tạo được", retry: true };
  }
  return { message: "Mất kết nối, chưa tạo được", retry: true };
}

function saveBytes(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Một số trình duyệt bắt đầu tải chậm sau click: giữ URL thêm 10 giây rồi mới thu hồi.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function ymd(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

function downloadTemplate() {
  const bytes = toXlsx([
    {
      name: "Danh sách",
      rows: [
        ["Họ tên", "SĐT", "Trường", "Lớp"],
        ["Nguyễn Văn A", "0912345678", "THPT Chu Văn An", "12A1"],
      ],
      widths: [28, 16, 28, 10],
    },
  ]);
  saveBytes(bytes, "mau-danh-sach-hoc-sinh.xlsx", XLSX_MIME);
}

/** Chạy `fn` cho từng phần tử, tối đa `limit` lượt cùng lúc. */
async function runPool<T>(items: T[], limit: number, fn: (t: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * Nhập danh sách học sinh từ Excel/CSV: chọn file → xem trước (máy chủ kiểm tra) → tạo từng tài khoản
 * bằng `POST /classes/:id/students`. Mật khẩu tạm chỉ nằm trong state của hộp thoại, không lưu vào storage.
 * `onDone` được gọi khi đóng hộp thoại.
 */
export function ImportStudentsDialog({ classId, classCode, onDone }: { classId: string; classCode?: string; onDone: () => void }) {
  const [step, setStep] = useState<"pick" | "preview" | "create">("pick");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<Checked[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  /** Số tài khoản có trong file đã tải gần nhất (tạo thêm sau đó thì phải tải lại). */
  const [downloadedCount, setDownloadedCount] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  /** Thành viên lớp trước khi tạo, để nhận ra tài khoản đã tạo nhưng mất phản hồi. */
  const before = useRef<Set<string>>(new Set());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const done = jobs.filter((j) => j.outcome?.kind === "done") as (Job & { outcome: Extract<Outcome, { kind: "done" }> })[];
  const retryable = jobs.filter((j) => j.outcome?.kind === "failed" && j.outcome.retry);
  const needsConfirm = done.length > downloadedCount;

  // Rời trang khi đang tạo hoặc chưa tải file thì trình duyệt hỏi lại (mật khẩu tạm sẽ mất).
  const guardUnload = running || needsConfirm;
  // useLayoutEffect: gắn ngay trong lúc commit, để không có khoảng hở giữa lúc mật khẩu tạm hiện ra và lúc bắt đầu chặn rời trang.
  useLayoutEffect(() => {
    if (!guardUnload) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [guardUnload]);

  const requestClose = () => {
    if (running || busy) return;
    if (needsConfirm) return setConfirmClose(true);
    onDone();
  };
  const ref = useDialogFocus<HTMLElement>(requestClose);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    setBusy(true);
    try {
      const mapped = mapRosterRows(await readRosterFile(f));
      if ("error" in mapped) throw new Error(mapped.error);
      let res: RosterCheck[];
      try {
        res = await api<RosterCheck[]>(`/classes/${classId}/students/import-check`, { method: "POST", json: { rows: mapped.rows } });
      } catch (e) {
        throw new Error(checkError(e));
      }
      if (!mounted.current) return;
      setChecked(mapped.rows.map((row, i) => ({ row, check: res[i]!, cut: mapped.cut?.[i] })));
      setStep("preview");
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : "Không đọc được file.");
    } finally {
      if (mounted.current) setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const okRows = checked.filter((c) => c.check.status === "ok");
  const memRows = checked.filter((c) => c.check.status === "already_member");
  const errCount = checked.length - okRows.length - memRows.length;

  const setOutcome = (key: number, outcome: Outcome) =>
    setJobs((js) => js.map((j) => (j.key === key ? { ...j, outcome } : j)));

  /** Tạo tài khoản cho `list`; trả về kết quả từng dòng (theo `key`). */
  async function run(list: Job[]): Promise<Map<number, Outcome>> {
    const results = new Map<number, Outcome>();
    setRunning(true);
    setProgress({ done: 0, total: list.length });
    await runPool(list, CONCURRENCY, async (job) => {
      try {
        const r = await api<{ userId: string; username: string; tempPassword: string }>(`/classes/${classId}/students`, {
          method: "POST",
          json: { name: job.row.name.trim(), phone: job.phone ?? "", school: job.row.school ?? "", grade: job.row.grade ?? "" },
        });
        results.set(job.key, { kind: "done", username: r.username, tempPassword: r.tempPassword });
      } catch (e) {
        results.set(job.key, { kind: "failed", ...createError(e) });
      } finally {
        if (mounted.current) setOutcome(job.key, results.get(job.key)!);
        if (mounted.current) setProgress((p) => ({ ...p, done: p.done + 1 }));
      }
    });
    if (mounted.current) setRunning(false);
    return results;
  }

  const memberIds = async () => {
    const d = await api<ClassDetail>(`/classes/${classId}`);
    return [...d.members, ...d.pending];
  };

  async function startCreate() {
    setError(null);
    setBusy(true);
    try {
      before.current = new Set((await memberIds()).map((m) => m.userId));
    } catch (e) {
      if (mounted.current) {
        setError(teacherError(e));
        setBusy(false);
      }
      return;
    }
    if (!mounted.current) return;
    setBusy(false);
    const list = okRows.map((c, i) => ({ key: i, row: c.row, phone: c.check.phone }));
    setJobs(list);
    setStep("create");
    await run(list);
  }

  /**
   * Thử lại các dòng lỗi mạng/máy chủ. Trước đó đối chiếu danh sách lớp: tài khoản mới xuất hiện khớp SĐT
   * (hoặc họ tên nếu không có SĐT) là đã tạo rồi, không tạo lại để tránh trùng.
   */
  async function retryFailed() {
    setError(null);
    setBusy(true);
    let fresh: { userId: string; username: string; name: string; phone: string | null }[];
    try {
      const known = new Set(done.map((j) => j.outcome.username));
      fresh = (await memberIds()).filter((m) => !before.current.has(m.userId) && !known.has(m.username));
    } catch (e) {
      if (mounted.current) {
        setError(teacherError(e));
        setBusy(false);
      }
      return;
    }
    if (!mounted.current) return;
    setBusy(false);
    const again: Job[] = [];
    const found = new Map<number, string>();
    for (const j of retryable) {
      const i = fresh.findIndex((m) => (j.phone ? m.phone === j.phone : m.name === j.row.name.trim()));
      if (i >= 0) {
        found.set(j.key, fresh[i]!.username);
        fresh.splice(i, 1);
      } else again.push(j);
    }
    setJobs((js) => js.map((j) => (found.has(j.key) ? { ...j, outcome: { kind: "unknown", username: found.get(j.key)! } } : j)));
    if (!again.length) return;
    const results = await run(again);
    // 409 khi thử lại: SĐT có thể thuộc tài khoản lượt trước đã tạo nhưng mất phản hồi. Đối chiếu lại danh sách lớp.
    const conflicts = again.filter((j) => {
      const o = results.get(j.key);
      return j.phone && o?.kind === "failed" && o.conflict;
    });
    if (!conflicts.length || !mounted.current) return;
    let members: { userId: string; username: string; phone: string | null }[];
    try {
      members = (await memberIds()).filter((m) => !before.current.has(m.userId));
    } catch {
      return;
    }
    if (!mounted.current) return;
    const mine = new Map<number, string>();
    for (const j of conflicts) {
      const m = members.find((x) => x.phone === j.phone);
      if (m) mine.set(j.key, m.username);
    }
    if (mine.size) {
      setJobs((js) => js.map((j) => (mine.has(j.key) ? { ...j, outcome: { kind: "unknown", username: mine.get(j.key)! } } : j)));
    }
  }

  function downloadAccounts() {
    const rows = [
      ["Họ tên", "Mã HS", "SĐT", "Mật khẩu tạm"],
      ...done.map((j) => [j.row.name.trim(), j.outcome.username, j.phone ?? "", j.outcome.tempPassword]),
    ];
    const bytes = toXlsx([{ name: "Tài khoản", rows, widths: [28, 12, 14, 14] }]);
    const code = (classCode ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    saveBytes(bytes, `tai-khoan-${code ? `${code}-` : ""}${ymd()}.xlsx`, XLSX_MIME);
    setDownloadedCount(done.length);
  }

  return (
    <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-students-title"
        className="bg-white rounded-[14px] p-6 w-full max-w-[880px] max-h-[calc(100vh-32px)] overflow-y-auto flex flex-col gap-4 box-border"
      >
        <h2 id="import-students-title" className="m-0 text-lg text-navy">
          Nhập danh sách từ Excel
        </h2>

        {step === "pick" && (
          <>
            <p className="m-0 text-sm text-ink-2">
              File .xlsx hoặc .csv, dòng đầu là tiêu đề: Họ tên, SĐT, Trường, Lớp. Tối đa 300 học sinh.
            </p>
            <button type="button" onClick={downloadTemplate} className={`self-start ${BTN_LINK}`}>
              Tải file mẫu
            </button>
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              Chọn file danh sách
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,.csv"
                disabled={busy}
                onChange={(e) => void onFile(e.target.files?.[0])}
                className="text-sm font-normal"
              />
            </label>
            {busy && <span className="text-sm text-muted" role="status">Đang đọc và kiểm tra danh sách…</span>}
          </>
        )}

        {step === "preview" && (
          <>
            <span className="text-sm text-ink-2" role="status">
              {`${okRows.length} hợp lệ · ${errCount} lỗi · ${memRows.length} đã trong lớp`}
            </span>
            <TableScroll className="overflow-auto max-h-[50vh] border border-line rounded-lg">
              <table className="w-full text-sm border-separate border-spacing-0">
                <thead className="sticky top-0 bg-white">
                  <tr>
                    <th scope="col" className={TH}>#</th>
                    <th scope="col" className={TH}>Họ tên</th>
                    <th scope="col" className={TH}>SĐT</th>
                    <th scope="col" className={TH}>Trường</th>
                    <th scope="col" className={TH}>Lớp</th>
                    <th scope="col" className={TH}>Kiểm tra</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.map(({ row, check, cut }, i) => (
                    <tr key={i}>
                      <td className={`${TD} text-muted`}>{i + 1}</td>
                      <td className={TD}>{row.name}</td>
                      <td className={`${TD} whitespace-nowrap`}>{check.phone ? formatPhone(check.phone) : (row.phone ?? "")}</td>
                      <td className={TD}>
                        {row.school ?? ""}
                        {cut?.school && <span className="block text-xs text-warn-text">(đã cắt bớt)</span>}
                      </td>
                      <td className={TD}>
                        {row.grade ?? ""}
                        {cut?.grade && <span className="block text-xs text-warn-text">(đã cắt bớt)</span>}
                      </td>
                      <td
                        className={`${TD} font-semibold ${
                          check.status === "ok" ? "text-ok" : check.status === "already_member" ? "text-muted" : "text-bad"
                        }`}
                      >
                        {checkText(check)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            {errCount > 0 && (
              <span className="text-xs text-muted">Các dòng lỗi và học sinh đã trong lớp sẽ được bỏ qua. Sửa file rồi chọn lại nếu cần.</span>
            )}
            <div className="flex gap-2.5 justify-end flex-wrap">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setChecked([]);
                  setStep("pick");
                }}
                className={BTN_SEC}
              >
                Chọn file khác
              </button>
              <button type="button" disabled={busy || okRows.length === 0} onClick={() => void startCreate()} className={BTN_MAIN}>
                {`Tạo ${okRows.length} tài khoản`}
              </button>
            </div>
          </>
        )}

        {step === "create" && (
          <>
            {running ? (
              <span className="text-sm text-ink-2" role="status">{`Đang tạo ${progress.done}/${progress.total}…`}</span>
            ) : (
              <span className="text-sm text-ink-2" role="status">
                {`Đã tạo ${done.length} tài khoản`}
                {jobs.length > done.length ? ` · ${jobs.length - done.length} dòng chưa tạo được` : ""}
              </span>
            )}
            <TableScroll className="overflow-auto max-h-[50vh] border border-line rounded-lg">
              <table className="w-full text-sm border-separate border-spacing-0">
                <thead className="sticky top-0 bg-white">
                  <tr>
                    <th scope="col" className={TH}>Họ tên</th>
                    <th scope="col" className={TH}>Mã HS</th>
                    <th scope="col" className={TH}>Mật khẩu tạm</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.key}>
                      <td className={TD}>{j.row.name}</td>
                      {j.outcome?.kind === "done" ? (
                        <>
                          <td className={`${TD} font-mono font-bold text-navy`}>{j.outcome.username}</td>
                          <td className={`${TD} font-mono`}>{j.outcome.tempPassword}</td>
                        </>
                      ) : j.outcome?.kind === "failed" ? (
                        <td colSpan={2} className={`${TD} text-bad`}>{j.outcome.message}</td>
                      ) : j.outcome?.kind === "unknown" ? (
                        <td colSpan={2} className={`${TD} text-warn-text`}>
                          {`Đã tạo ${j.outcome.username} nhưng chưa nhận được mật khẩu. Dùng "Cấp lại mật khẩu tạm" trong danh sách lớp.`}
                        </td>
                      ) : (
                        <td colSpan={2} className={`${TD} text-muted`}>Đang chờ…</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            {!running && done.length > 0 && (
              <div className="bg-warn-bg border border-warn-line rounded-[10px] px-3.5 py-2.5 text-[13px] text-warn-text">
                Mật khẩu tạm chỉ hiện một lần. Hãy tải file trước khi đóng.
              </div>
            )}
            {!running && (
              <div className="flex gap-2.5 justify-end flex-wrap">
                {retryable.length > 0 && (
                  <button type="button" disabled={busy} onClick={() => void retryFailed()} className={BTN_SEC}>
                    Thử lại các dòng lỗi
                  </button>
                )}
                {done.length > 0 && (
                  <button type="button" onClick={downloadAccounts} className={BTN_MAIN}>
                    Tải danh sách tài khoản (Excel)
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {error && <ErrorBox>{error}</ErrorBox>}

        {confirmClose ? (
          <div role="alertdialog" aria-label="Xác nhận đóng" className="border border-warn-line bg-warn-bg rounded-[10px] p-3.5 flex flex-col gap-2.5">
            <span className="text-sm text-warn-text">Bạn chưa tải file tài khoản. Đóng lại thì không xem được mật khẩu tạm nữa.</span>
            <div className="flex gap-2.5 justify-end flex-wrap">
              <button type="button" onClick={() => setConfirmClose(false)} className={BTN_SEC}>
                Quay lại
              </button>
              <button type="button" onClick={onDone} className={BTN_MAIN}>
                Vẫn đóng
              </button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={running || busy} onClick={requestClose} className={`self-end ${BTN_SEC}`}>
            Đóng
          </button>
        )}
      </section>
    </div>
  );
}
