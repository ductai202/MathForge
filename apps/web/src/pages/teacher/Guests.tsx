import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GUEST_STATUS_LABEL } from "@ttc/core";
import type { GuestLinkSummary, GuestListView, GuestRow, GuestStatus } from "@ttc/core";
import { DownloadLink } from "../../components/teacher/DownloadLink";
import { ErrorBox } from "../../components/teacher/ErrorBox";
import { api } from "../../lib/api";
import { formatDayMonthHm, formatScore } from "../../lib/format";
import { formatPhone, teacherError } from "../../lib/teacher-errors";
import { TableScroll } from "../../components/TableScroll";

const CHIP: Record<GuestStatus, string> = {
  new: "text-[#6B4300] bg-[#FFF4DC]",
  wants_callback: "text-[#A3341F] bg-[#FBE7E1]",
  called_enrolled: "text-[#1E6B45] bg-[#E3F2EA]",
  called_pending: "text-muted bg-chip",
};

function StatusCell({ g, onMark, busy }: { g: GuestRow; onMark: (s: "called_enrolled" | "called_pending") => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const canMark = g.status === "new" || g.status === "wants_callback";
  return (
    <>
      <span className={`text-xs font-bold rounded-md px-2 py-[3px] ${CHIP[g.status]}`}>{GUEST_STATUS_LABEL[g.status]}</span>
      {canMark && !open && (
        <button type="button" onClick={() => setOpen(true)} className="ml-1.5 text-[13px] text-blue bg-transparent border-none p-0 underline-offset-2 hover:underline">
          Đánh dấu đã gọi
        </button>
      )}
      {canMark && open && (
        <span className="ml-1.5 inline-flex gap-1.5">
          <button type="button" disabled={busy} onClick={() => onMark("called_enrolled")} className="min-h-8 px-2.5 rounded-lg border border-line bg-white text-[13px]">
            Đăng ký lớp
          </button>
          <button type="button" disabled={busy} onClick={() => onMark("called_pending")} className="min-h-8 px-2.5 rounded-lg border border-line bg-white text-[13px]">
            Chưa chốt
          </button>
        </span>
      )}
    </>
  );
}

/** Danh sách khách (GvDanhSachKhach.dc.html). Bộ lọc nằm trên query string. */
export default function Guests() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const q = params.get("q") ?? "";
  const link = params.get("link") ?? "";
  const status = params.get("status") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);

  // Timer debounce chạy sau khi render đã cũ: luôn đọc params mới nhất qua ref để không ghi đè bộ lọc vừa đổi.
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => update({ q: text }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  function update(patch: Record<string, string>) {
    const next = new URLSearchParams(paramsRef.current);
    for (const [k, v] of Object.entries({ page: "", ...patch })) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  }

  const search = new URLSearchParams();
  if (q) search.set("q", q);
  if (link) search.set("link", link);
  if (status) search.set("status", status);
  if (page > 1) search.set("page", String(page));
  const qs = search.toString();
  // File xuất lấy theo bộ lọc đang chọn, không theo trang.
  const exportParams = new URLSearchParams(search);
  exportParams.delete("page");
  exportParams.set("format", "xlsx");
  const [exportError, setExportError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ["teacher-guests", qs],
    queryFn: () => api<GuestListView>(`/teacher/guests${qs ? `?${qs}` : ""}`),
    placeholderData: keepPreviousData,
  });
  const links = useQuery({ queryKey: ["guest-links"], queryFn: () => api<GuestLinkSummary[]>("/guest-links") });

  const mark = useMutation({
    mutationFn: (v: { id: string; status: "called_enrolled" | "called_pending" }) =>
      api<unknown>(`/teacher/guests/${v.id}`, { method: "PATCH", json: { status: v.status } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["teacher-guests"] });
      void qc.invalidateQueries({ queryKey: ["teacher-overview"] });
    },
  });

  const d = list.data;
  const chip = (key: string, label: string) => {
    const on = status === key;
    return (
      <button
        key={key || "all"}
        type="button"
        aria-pressed={on}
        onClick={() => update({ status: key })}
        className={`min-h-9 px-3 rounded-full text-[13px] ${on ? "bg-navy text-white font-semibold border-none" : "border border-line bg-white"}`}
      >
        {label}
      </button>
    );
  };
  const pageSize = d?.pageSize ?? 20;

  return (
    <>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[26px] text-navy">Danh sách khách</h1>
          <span className="text-sm text-muted">{d ? `Người đã làm đề qua link khách · ${d.total} người` : "Người đã làm đề qua link khách"}</span>
        </div>
        <DownloadLink
          path={`/teacher/guests/export?${exportParams.toString()}`}
          fallbackName="khach.xlsx"
          onError={setExportError}
          className="inline-flex items-center min-h-[42px] px-4 rounded-[10px] bg-ok text-white hover:text-white text-sm font-semibold"
        >
          Xuất Excel
        </DownloadLink>
      </div>
      {exportError && <ErrorBox>{exportError}</ErrorBox>}

      <div className="flex gap-2.5 flex-wrap items-center">
        <label className="flex items-center gap-2 h-10 w-[280px] max-w-full border border-line rounded-[10px] px-3 bg-white box-border">
          <input
            aria-label="Tìm theo tên hoặc số điện thoại"
            placeholder="Tên hoặc số điện thoại"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="border-none outline-none text-sm flex-1 min-w-0"
          />
        </label>
        <select
          aria-label="Lọc theo link"
          value={link}
          onChange={(e) => update({ link: e.target.value })}
          className="h-10 min-w-0 max-w-full border border-line rounded-[10px] px-2.5 text-sm bg-white"
        >
          <option value="">Tất cả link</option>
          {links.data?.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        {chip("", "Tất cả")}
        {chip("wants_callback", `Muốn tư vấn (${d?.counts.wants_callback ?? 0})`)}
        {chip("new", `Chưa liên hệ (${d?.counts.new ?? 0})`)}
      </div>

      {list.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {list.isError && <ErrorBox>Không tải được danh sách khách. {teacherError(list.error)}</ErrorBox>}
      {mark.isError && <ErrorBox>Không cập nhật được trạng thái. {teacherError(mark.error)}</ErrorBox>}

      {d && (
        <TableScroll className="bg-white rounded-xl" label="Bảng khách">
          <table className="w-full min-w-[860px] text-sm text-left border-separate border-spacing-0">
            <thead>
              <tr className="text-xs text-muted">
                {["Họ tên", "Số điện thoại", "Trường · lớp", "Điểm", "Làm lúc", "Trạng thái"].map((h, i) => (
                  <th key={h} scope="col" className={`px-3.5 py-3 font-semibold border-b border-line ${i === 3 ? "text-right" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3.5 py-6 text-center text-muted">
                    Chưa có khách nào.
                  </td>
                </tr>
              )}
              {d.rows.map((g) => (
                <tr key={g.id} className="[&>*]:border-b [&>*]:border-line-soft">
                  <th scope="row" className="px-3.5 py-3 font-semibold">
                    {g.attemptId && g.submittedAt ? <Link to={`/teacher/attempts/${g.attemptId}`}>{g.name}</Link> : g.name}
                  </th>
                  <td className="px-3.5 py-3">{formatPhone(g.phone)}</td>
                  <td className="px-3.5 py-3 text-muted">{[g.school, g.grade].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="px-3.5 py-3 text-right font-bold">{g.score != null && g.submittedAt ? formatScore(g.score) : "Đang làm"}</td>
                  <td className="px-3.5 py-3 text-muted">{formatDayMonthHm(g.submittedAt ?? g.startedAt)}</td>
                  <td className="px-3.5 py-3">
                    <StatusCell g={g} busy={mark.isPending} onMark={(s) => mark.mutate({ id: g.id, status: s })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}

      {d && d.total > pageSize && (
        <div className="flex gap-3 items-center text-sm">
          {page > 1 && (
            <button type="button" onClick={() => update({ page: String(page - 1) })} className="text-blue bg-transparent border-none">
              ‹ Trang trước
            </button>
          )}
          {page * pageSize < d.total && (
            <button type="button" onClick={() => update({ page: String(page + 1) })} className="text-blue bg-transparent border-none">
              Trang sau ›
            </button>
          )}
        </div>
      )}

      <span className="text-xs text-muted">Số điện thoại chỉ thầy xem được. Khách đồng ý cho liên hệ khi bắt đầu làm bài.</span>
    </>
  );
}
