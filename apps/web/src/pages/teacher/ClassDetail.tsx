import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import {
  CLASS_GRADES, GRADE_LABELS, GRADE_TRACKS, TRACK_LABELS,
  type AssignmentSummary, type ClassCatalogEntry, type ClassDetail as ClassDetailData, type ClassGrade, type ClassMember,
} from "@ttc/core";
import { DownloadLink } from "../../components/teacher/DownloadLink";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { ImportStudentsDialog } from "../../components/teacher/ImportStudentsDialog";
import { TempPasswordDialog } from "../../components/teacher/TempPasswordDialog";
import { api } from "../../lib/api";
import { formatDayMonth, formatScore } from "../../lib/format";
import { formatAvg10, formatPhone, maskPhone, teacherError } from "../../lib/teacher-errors";
import { TableScroll } from "../../components/TableScroll";

const TH = "px-4 py-3 border-b border-line text-xs text-muted font-semibold";
const TD = "px-4 py-3 border-b border-line-soft";
const BTN_LINK = "bg-transparent border-none p-0 min-h-11 text-[13px] font-semibold text-blue hover:text-navy-2";

const VN_OFFSET_MS = 7 * 3_600_000;
const dayIndex = (ms: number) => Math.floor((ms + VN_OFFSET_MS) / 86_400_000);

/** Hôm nay / Hôm qua / k ngày trước (theo ngày giờ Việt Nam). `stale` khi từ 7 ngày trở lên. */
function activity(iso: string | null, now = Date.now()): { text: string; stale: boolean } {
  if (!iso) return { text: "Chưa đăng nhập", stale: false };
  const d = dayIndex(now) - dayIndex(new Date(iso).getTime());
  if (d <= 0) return { text: "Hôm nay", stale: false };
  if (d === 1) return { text: "Hôm qua", stale: false };
  return { text: `${d} ngày trước`, stale: d >= 7 };
}

type Issued = { name: string; username?: string; tempPassword: string };

function IssueForm({ classId, onDone, onCancel }: { classId: string; onDone: (i: Issued) => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: "", phone: "", school: "", grade: "" });
  const create = useMutation({
    gcTime: 0, // mật khẩu tạm không nằm lại trong cache sau khi form đóng
    mutationFn: () =>
      api<{ userId: string; username: string; tempPassword: string }>(`/classes/${classId}/students`, {
        method: "POST",
        json: { name: f.name.trim(), phone: f.phone.trim(), school: f.school.trim(), grade: f.grade.trim() },
      }),
    onSuccess: (r) => onDone({ name: f.name.trim(), username: r.username, tempPassword: r.tempPassword }),
  });
  const field = (key: keyof typeof f, label: string, grow = "flex-[1_1_180px]") => (
    <label className={`${grow} flex flex-col gap-1.5 text-[13px] font-semibold`}>
      {label}
      <input
        value={f[key]}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
        className="h-[42px] border border-border rounded-lg px-3 text-sm font-normal"
      />
    </label>
  );
  return (
    <form
      className="bg-white rounded-[14px] p-5 flex flex-col gap-3.5 border-2 border-dashed border-[#8FB3C7]"
      onSubmit={(e) => {
        e.preventDefault();
        if (f.name.trim() && !create.isPending) create.mutate();
      }}
    >
      <h2 className="m-0 text-base text-navy">Cấp tài khoản học sinh</h2>
      <div className="flex gap-3 flex-wrap">
        {field("name", "Họ tên", "flex-[2_1_220px]")}
        {field("phone", "SĐT")}
        {field("school", "Trường")}
        {field("grade", "Lớp", "flex-[0_1_100px]")}
      </div>
      {create.isError && <ErrorBox>{teacherError(create.error)}</ErrorBox>}
      <div className="flex gap-2.5">
        <button
          type="submit"
          disabled={!f.name.trim() || create.isPending}
          className="min-h-[42px] px-[18px] rounded-[10px] border-none bg-navy text-white text-sm font-semibold"
        >
          Cấp tài khoản
        </button>
        <button type="button" onClick={onCancel} className="min-h-[42px] px-4 rounded-[10px] border border-border bg-white text-ink-2 text-sm">
          Huỷ
        </button>
      </div>
    </form>
  );
}

function PendingBlock({ classId, pending }: { classId: string; pending: ClassMember[] }) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["class", classId] });
    qc.invalidateQueries({ queryKey: ["classes"] });
    qc.invalidateQueries({ queryKey: ["teacher-overview"] });
  };
  const decide = useMutation({
    mutationFn: (v: { userId: string; action: "approve" | "reject" }) =>
      api<void>(`/classes/${classId}/members/${v.userId}/${v.action}`, { method: "POST" }),
    onSettled: refresh,
  });
  const approveAll = useMutation({
    mutationFn: () => api<{ approved: number }>(`/classes/${classId}/approve-all`, { method: "POST" }),
    onSettled: refresh,
  });
  const busy = decide.isPending || approveAll.isPending;
  const err = decide.error ?? approveAll.error;
  return (
    <section className="bg-warn-bg border border-warn-line rounded-xl px-[18px] py-3.5 flex flex-col gap-2.5">
      <span className="text-sm font-bold text-warn-text">{pending.length} học sinh xin vào lớp</span>
      {pending.map((m) => (
        <div key={m.userId} className="flex items-center gap-3 flex-wrap text-sm">
          <span className="flex-1 min-w-[240px]">
            <b>{m.name}</b>
            {[m.phone ? maskPhone(m.phone) : null, m.school, m.grade ? `lớp ${m.grade}` : null]
              .filter(Boolean)
              .map((x) => ` · ${x}`)
              .join("")}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => decide.mutate({ userId: m.userId, action: "approve" })}
            className="min-h-11 px-3.5 rounded-lg border-none bg-ok text-white text-[13px] font-semibold"
          >
            Duyệt
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => decide.mutate({ userId: m.userId, action: "reject" })}
            className="min-h-11 px-3.5 rounded-lg border border-border bg-white text-ink-2 text-[13px]"
          >
            Từ chối
          </button>
        </div>
      ))}
      {err != null && <ErrorBox>{teacherError(err)}</ErrorBox>}
      {pending.length > 1 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => approveAll.mutate()}
          className="self-start bg-transparent border-none p-0 min-h-11 text-[13px] font-semibold text-warn-ink"
        >
          {`Duyệt tất cả ${pending.length} ›`}
        </button>
      )}
    </section>
  );
}

function StudentTable({ members, onReset, busyId }: { members: ClassMember[]; onReset: (m: ClassMember) => void; busyId: string | null }) {
  if (members.length === 0) return <span className="text-sm text-muted">Lớp chưa có học sinh nào.</span>;
  return (
    <TableScroll className="bg-white rounded-xl" label="Danh sách học sinh">
      <table className="w-full min-w-[820px] text-sm text-left border-separate border-spacing-0">
        <thead>
          <tr>
            <th scope="col" className={`${TH} w-[24%]`}>Học sinh</th>
            <th scope="col" className={`${TH} w-[16%]`}>Đăng nhập</th>
            <th scope="col" className={`${TH} w-[12%] text-right`}>Bài đã nộp</th>
            <th scope="col" className={`${TH} w-[12%] text-right`}>Điểm TB</th>
            <th scope="col" className={`${TH} w-[16%]`}>Hoạt động</th>
            <th scope="col" className={`${TH} w-[20%]`}>Thao tác</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const act = activity(m.lastLoginAt);
            const low = m.avg10 != null && m.avg10 < 5.5;
            const label = m.resetRequested ? "Xin đặt lại MK" : m.lastLoginAt ? "Đặt lại mật khẩu" : "Cấp lại mật khẩu tạm";
            return (
              <tr key={m.userId}>
                <th scope="row" className={`${TD} font-semibold text-left`}>
                  <Link to={`/teacher/students/${m.userId}`}>{m.name}</Link>
                </th>
                <td className={`${TD} text-muted`}>{m.phone ? formatPhone(m.phone) : m.username}</td>
                <td className={`${TD} text-right`}>{m.submittedCount}</td>
                <td className={`${TD} text-right font-bold ${low ? "text-bad" : m.avg10 == null ? "text-muted font-normal" : ""}`}>
                  {formatAvg10(m.avg10)}
                </td>
                <td className={`${TD} ${act.stale ? "text-bad" : "text-muted"}`}>{act.text}</td>
                <td className={TD}>
                  <button
                    type="button"
                    disabled={busyId === m.userId}
                    onClick={() => onReset(m)}
                    className={
                      m.resetRequested
                        ? "min-h-11 text-xs font-bold text-warn-ink bg-warn-bg rounded-md px-2 py-[3px] border-none"
                        : BTN_LINK
                    }
                  >
                    {label}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

function AssignedTab({ classId }: { classId: string }) {
  const q = useQuery({ queryKey: ["class", classId, "assignments"], queryFn: () => api<AssignmentSummary[]>(`/classes/${classId}/assignments`) });
  if (q.isPending) return <span className="text-sm text-muted">Đang tải…</span>;
  if (q.isError) return <ErrorBox>Không tải được bài đã giao. {teacherError(q.error)}</ErrorBox>;
  if (q.data.length === 0) return <span className="text-sm text-muted">Lớp chưa được giao bài nào.</span>;
  return (
    <div className="flex flex-col gap-3">
      {q.data.map((a) => (
        <Link
          key={a.id}
          to={`/teacher/scores?assignment=${a.id}`}
          className="bg-white rounded-xl p-4 flex flex-col gap-1.5 text-ink hover:text-ink"
        >
          <div className="flex justify-between gap-3 text-sm">
            <b>{a.examTitle}</b>
            <span className="text-muted whitespace-nowrap">{a.dueAt ? `hạn ${formatDayMonth(a.dueAt)}` : "không hạn"}</span>
          </div>
          <span className="text-xs text-muted">
            {a.mode === "practice" ? `${a.submitted}/${a.targeted} đã hoàn thành` : `${a.submitted}/${a.targeted} đã nộp`}
            {a.avgScore != null && ` · TB ${formatScore(a.avgScore)}/${formatScore(a.maxScore)}`}
          </span>
        </Link>
      ))}
    </div>
  );
}

/** Khối của lớp, mục đã mở và bảng khối → phần xem được (GvLopKhoi.dc.html). */
function GradeBlock({ classId, grade }: { classId: string; grade: ClassGrade | null }) {
  const qc = useQueryClient();
  const [sel, setSel] = useState<ClassGrade | "">(grade ?? "");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const entries = useQuery({ queryKey: ["class-catalog", classId], queryFn: () => api<ClassCatalogEntry[]>(`/classes/${classId}/catalog`) });
  const list = (entries.data ?? []).filter((e) => e.depth <= 2 || e.opened);
  const openedCount = (entries.data ?? []).filter((e) => e.opened).length;

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["class-catalog", classId] }),
      qc.invalidateQueries({ queryKey: ["class", classId] }),
      qc.invalidateQueries({ queryKey: ["classes"] }),
      qc.invalidateQueries({ queryKey: ["catalog"] }),
    ]);
  async function save() {
    setConfirm(false);
    setError(null);
    setSaved(false);
    try {
      await api(`/classes/${classId}`, { method: "PATCH", json: { grade: sel || null } });
      await refresh();
      setSaved(true);
    } catch (e) {
      setError(teacherError(e));
    }
  }
  const shrinks = (): boolean => {
    const next = sel ? new Set<string>(GRADE_TRACKS[sel]) : new Set<string>();
    return (entries.data ?? []).some((e) => e.opened && !next.has(e.track));
  };
  async function toggle(e: ClassCatalogEntry) {
    setError(null);
    try {
      await api<void>(`/catalog/nodes/${e.nodeId}/classes/${classId}`, { method: e.opened ? "DELETE" : "PUT" });
      await refresh();
    } catch (err) {
      setError(teacherError(err));
    }
  }
  return (
    <>
      <section aria-label="Thông tin lớp" className="bg-white rounded-xl p-4 flex flex-col gap-3 min-w-0">
        <h2 className="m-0 text-base text-navy">Thông tin lớp</h2>
        <div className="flex gap-3 items-end flex-wrap">
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold min-w-0 flex-[1_1_200px]">
            Khối
            <select value={sel} onChange={(e) => setSel(e.target.value as ClassGrade | "")} className="h-[42px] border border-border rounded-lg px-2 text-sm font-normal max-w-full min-w-0">
              <option value="">Chưa chọn</option>
              {CLASS_GRADES.map((g) => (
                <option key={g} value={g}>{GRADE_LABELS[g]}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => (shrinks() ? setConfirm(true) : void save())}
            disabled={(sel || null) === grade}
            className="min-h-[42px] px-[18px] rounded-[10px] border-none bg-navy text-white text-sm font-semibold"
          >
            Lưu
          </button>
        </div>
        {confirm && (
          <div role="alertdialog" aria-label="Xác nhận đổi khối" className="bg-warn-bg border border-warn-line rounded-lg px-3 py-2.5 text-sm flex flex-col gap-2">
            <span>Đổi khối sẽ đóng các mục không thuộc khối mới. Tiếp tục?</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => void save()} className="min-h-11 px-4 rounded-[10px] border-none bg-navy text-white text-sm font-semibold">Tiếp tục</button>
              <button type="button" onClick={() => setConfirm(false)} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-sm">Huỷ</button>
            </div>
          </div>
        )}
        {saved && <div role="status" className="text-[13px] text-ok">Đã lưu khối của lớp.</div>}
      </section>

      <section aria-label="Mục đã mở cho lớp" className="bg-white rounded-xl p-4 flex flex-col gap-2 min-w-0">
        <h2 className="m-0 text-base text-navy">Mục đã mở cho lớp</h2>
        {error && <ErrorBox>{error}</ErrorBox>}
        {!grade ? (
          <span className="text-sm text-muted">Chọn khối để mở thư viện cho lớp này.</span>
        ) : entries.isPending ? (
          <span className="text-sm text-muted">Đang tải…</span>
        ) : list.length === 0 ? (
          <span className="text-sm text-muted">Thầy chưa dựng mục nào cho khối này. Vào “Thư viện theo khối” để thêm.</span>
        ) : (
          list.map((e) => (
            <label key={e.nodeId} className="flex items-center gap-2 min-h-11 text-sm break-words">
              <input type="checkbox" checked={e.opened} onChange={() => void toggle(e)} className="w-5 h-5 shrink-0" />
              <span className="min-w-0">{e.path.join(" › ")}</span>
            </label>
          ))
        )}
        {grade && openedCount === 0 && !entries.isPending && list.length > 0 && <span className="text-xs text-muted">Chưa mở mục nào: học sinh của lớp chưa thấy gì trong thư viện.</span>}
      </section>

      <TableScroll className="bg-white rounded-xl" label="Khối của lớp">
        <table className="w-full min-w-[320px] text-sm text-left border-separate border-spacing-0">
          <thead>
            <tr>
              <th scope="col" className={TH}>Khối của lớp</th>
              <th scope="col" className={TH}>Học sinh được xem</th>
            </tr>
          </thead>
          <tbody>
            {CLASS_GRADES.map((g) => (
              <tr key={g}>
                <th scope="row" className={`${TD} text-left font-semibold`}>{GRADE_LABELS[g]}</th>
                <td className={TD}>{GRADE_TRACKS[g].map((t) => TRACK_LABELS[t]).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}

/** Chi tiết lớp (GvChiTietLop.dc.html). */
export default function ClassDetail() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"students" | "assigned">("students");
  const [issuing, setIssuing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [confirming, setConfirming] = useState<ClassMember | null>(null);

  const q = useQuery({ queryKey: ["class", id], queryFn: () => api<ClassDetailData>(`/classes/${id}`) });
  const reset = useMutation({
    gcTime: 0,
    mutationFn: (m: ClassMember) => api<{ tempPassword: string }>(`/students/${m.userId}/reset-password`, { method: "POST" }),
    onSuccess: (r, m) => {
      setIssued({ name: m.name, tempPassword: r.tempPassword });
      qc.invalidateQueries({ queryKey: ["class", id] });
      qc.invalidateQueries({ queryKey: ["teacher-overview"] });
    },
  });

  if (q.isPending) return <span className="text-sm text-muted">Đang tải…</span>;
  if (q.isError) {
    return (
      <>
        <Link to="/teacher/classes" className="text-[13px]">‹ Lớp & học sinh</Link>
        <ErrorBox>Không tải được lớp. {teacherError(q.error)}</ErrorBox>
      </>
    );
  }
  const { class: c, members, pending } = q.data;
  const tabCls = (on: boolean) =>
    `px-3.5 py-2.5 text-sm bg-transparent border-none border-b-[3px] min-h-11 ${on ? "font-bold text-navy border-blue" : "text-muted border-transparent"}`;

  return (
    <>
      <Link to="/teacher/classes" className="text-[13px]">‹ Lớp & học sinh</Link>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl text-navy">{c.name}</h1>
          <span className="text-sm text-muted">
            Mã lớp <b className="text-ink">{c.code}</b>
            {` · ${c.studentCount} học sinh · tự đăng ký: ${c.selfRegister ? "bật" : "tắt"}`}
          </span>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setImporting(true)}
            className="min-h-[42px] px-4 rounded-[10px] border border-border bg-white text-navy text-sm font-semibold"
          >
            Nhập danh sách từ Excel
          </button>
          <DownloadLink
            path={`/classes/${id}/export?format=xlsx`}
            fallbackName="danh-sach-lop.xlsx"
            onError={setExportError}
            className="inline-flex items-center min-h-[42px] px-4 rounded-[10px] border border-border bg-white text-navy hover:text-navy text-sm font-semibold"
          >
            Xuất danh sách
          </DownloadLink>
          <button
            type="button"
            onClick={() => setIssuing(true)}
            className="min-h-[42px] px-4 rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
          >
            + Cấp tài khoản
          </button>
        </div>
      </div>

      {exportError && <ErrorBox>{exportError}</ErrorBox>}

      <GradeBlock key={`${c.id}:${c.grade ?? ""}`} classId={c.id} grade={c.grade} />

      {issuing && (
        <IssueForm
          classId={c.id}
          onCancel={() => setIssuing(false)}
          onDone={(i) => {
            setIssuing(false);
            setIssued(i);
            qc.invalidateQueries({ queryKey: ["class", id] });
            qc.invalidateQueries({ queryKey: ["classes"] });
            qc.invalidateQueries({ queryKey: ["teacher-overview"] });
          }}
        />
      )}

      {pending.length > 0 && <PendingBlock classId={c.id} pending={pending} />}

      <div className="flex gap-1 border-b border-line">
        <div className="flex gap-1" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "students"} className={tabCls(tab === "students")} onClick={() => setTab("students")}>
            Học sinh
          </button>
          <button type="button" role="tab" aria-selected={tab === "assigned"} className={tabCls(tab === "assigned")} onClick={() => setTab("assigned")}>
            Bài đã giao
          </button>
        </div>
        <Link
          to={`/teacher/docs?class=${c.id}`}
          className="px-3.5 py-2.5 text-sm text-muted min-h-11 box-border flex items-center border-b-[3px] border-transparent hover:text-navy-2"
        >
          Tài liệu của lớp
        </Link>
      </div>

      {reset.isError && <ErrorBox>{teacherError(reset.error)}</ErrorBox>}
      {tab === "students" ? (
        <StudentTable members={members} onReset={(m) => setConfirming(m)} busyId={reset.isPending ? (reset.variables?.userId ?? null) : null} />
      ) : (
        <AssignedTab classId={c.id} />
      )}

      {confirming && (
        <div className="fixed inset-0 z-30 bg-navy/60 flex items-center justify-center p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận đặt lại mật khẩu"
            className="bg-white rounded-[14px] p-6 w-full max-w-[440px] flex flex-col gap-4 box-border"
          >
            <p className="m-0 text-sm text-ink">{`Đặt lại mật khẩu cho ${confirming.name}? Mật khẩu cũ sẽ không dùng được và em sẽ bị đăng xuất khỏi mọi thiết bị.`}</p>
            <div className="flex gap-2.5 justify-end">
              <button type="button" onClick={() => setConfirming(null)} className="min-h-11 px-4 rounded-[10px] border border-border bg-white text-ink-2 text-sm">
                Huỷ
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  const m = confirming;
                  setConfirming(null);
                  reset.mutate(m);
                }}
                className="min-h-11 px-[18px] rounded-[10px] border-none bg-navy text-white text-sm font-semibold"
              >
                Đặt lại
              </button>
            </div>
          </section>
        </div>
      )}

      {importing && (
        <ImportStudentsDialog
          classId={c.id}
          classCode={c.code}
          onDone={() => {
            setImporting(false);
            qc.invalidateQueries({ queryKey: ["class", id] });
            qc.invalidateQueries({ queryKey: ["classes"] });
            qc.invalidateQueries({ queryKey: ["teacher-overview"] });
          }}
        />
      )}

      {issued && (
        <TempPasswordDialog
          studentName={issued.name}
          username={issued.username}
          tempPassword={issued.tempPassword}
          onClose={() => {
            setIssued(null);
            reset.reset();
          }}
        />
      )}
    </>
  );
}
