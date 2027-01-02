import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { formatDate, formatNumber, SOURCE_LABEL } from "../../lib/format";
import type { ExamListItem } from "../../lib/types";
import { TableScroll } from "../../components/TableScroll";

type Filter = "all" | "draft" | "published";

export function StatusChip({ status }: { status: string }) {
  if (status === "published")
    return <span className="bg-ok-bg text-ok rounded-md px-2 py-[3px] text-xs font-semibold">Đã xuất bản</span>;
  if (status === "draft") return <span className="bg-chip text-ink-2 rounded-md px-2 py-[3px] text-xs font-semibold">Nháp</span>;
  return <span className="bg-chip text-ink-2 rounded-md px-2 py-[3px] text-xs font-semibold">Lưu trữ</span>;
}

const TH = "px-4 py-3 border-b border-line text-xs text-muted font-semibold";
const TD = "px-4 py-3.5 border-b border-line-soft";

function norm(s: string) {
  // Không phân biệt hoa/thường và dấu: gõ "de so 01" vẫn ra "Đề số 01".
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
}

export default function Exams() {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["exams"], queryFn: () => api<{ items: ExamListItem[] }>("/exams") });
  const items = list.data?.items ?? [];

  const counts = useMemo(
    () => ({
      all: items.length,
      draft: items.filter((e) => e.status === "draft").length,
      published: items.filter((e) => e.status === "published").length,
    }),
    [items],
  );
  const totalQuestions = items.reduce((n, e) => n + e.questionCount, 0);

  const shown = useMemo(() => {
    const needle = norm(q.trim());
    return items.filter(
      (e) => (filter === "all" || e.status === filter) && (!needle || norm(e.title).includes(needle) || norm(e.code).includes(needle)),
    );
  }, [items, filter, q]);

  const tabs: { key: Filter; label: string }[] = [
    { key: "all", label: `Tất cả · ${counts.all}` },
    { key: "draft", label: `Nháp · ${counts.draft}` },
    { key: "published", label: `Đã xuất bản · ${counts.published}` },
  ];

  return (
    <>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[26px] text-navy">Đề thi</h1>
          <span className="text-sm text-muted">{list.data ? `${items.length} đề · ${formatNumber(totalQuestions)} câu hỏi` : " "}</span>
        </div>
        <Link
          to="/teacher/import"
          className="flex items-center gap-2 min-h-11 px-[18px] rounded-[10px] bg-blue text-white hover:text-white text-sm font-semibold"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 4v12M6 10l6 6 6-6M4 20h16" />
          </svg>
          Nhập đề
        </Link>
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex gap-1 bg-tab rounded-[10px] p-1">
          {tabs.map((t) => {
            const on = filter === t.key;
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(t.key)}
                className={`min-h-11 px-3.5 border-none rounded-lg text-[13px] ${on ? "bg-white text-navy font-semibold" : "bg-transparent text-ink-2"}`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-2 h-11 w-[280px] max-w-full border border-border rounded-[10px] px-3 bg-white box-border">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#52646F" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input
            aria-label="Tìm đề"
            placeholder="Tìm theo tên hoặc mã đề"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="border-none outline-none text-[13px] flex-1 min-w-0 bg-transparent"
          />
        </label>
      </div>

      {list.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {list.isError && (
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
          Không tải được danh sách đề.{" "}
          <button type="button" onClick={() => list.refetch()} className="underline bg-transparent border-none text-bad min-h-11">
            Thử lại
          </button>
        </div>
      )}
      {list.data && items.length === 0 && (
        <div className="bg-white rounded-xl p-6 text-sm text-muted flex flex-col gap-2 items-start">
          <span>Chưa có đề nào. Hãy nhập đề đầu tiên từ file zip.</span>
          <Link to="/teacher/import" className="font-semibold">
            Đi tới Nhập đề ›
          </Link>
        </div>
      )}
      {list.data && items.length > 0 && shown.length === 0 && (
        <div className="bg-white rounded-xl p-6 text-sm text-muted">Không có đề nào khớp.</div>
      )}
      {shown.length > 0 && (
        <>
          <div className="md:hidden flex flex-col gap-2.5" aria-label="Danh sách đề trên điện thoại">
            {shown.map((e) => (
              <article key={e.id} className="bg-white rounded-xl p-3.5 shadow-[0_1px_2px_rgba(7,59,82,0.08)] flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/teacher/exams/${e.id}`} className="text-[15px] font-bold text-navy hover:text-navy-2 break-words min-w-0 flex-1 no-underline">
                    {e.title}
                  </Link>
                  <StatusChip status={e.status} />
                </div>
                <div className="text-xs text-muted flex flex-wrap gap-x-2 gap-y-1">
                  <span className="font-mono">{e.code}</span>
                  <span>· {e.questionCount} câu</span>
                  <span>· {SOURCE_LABEL[e.source] ?? e.source}</span>
                  <span>· {formatDate(e.createdAt)}</span>
                  {e.flaggedCount > 0 && (
                    <span className="bg-warn-bg text-warn-ink rounded px-1.5 py-0.5 font-semibold">{`${e.flaggedCount} câu cần kiểm tra`}</span>
                  )}
                </div>
                <div className="flex gap-2 flex-wrap pt-1">
                  <Link to={`/teacher/exams/${e.id}`} className="min-h-11 px-3.5 rounded-[10px] border border-border bg-white text-navy text-[13px] font-semibold inline-flex items-center no-underline">
                    Xem đề
                  </Link>
                  <Link to={`/teacher/exams/${e.id}?edit=1`} className="min-h-11 px-3.5 rounded-[10px] border border-border bg-white text-blue text-[13px] font-semibold inline-flex items-center no-underline">
                    Sửa đề
                  </Link>
                  {e.status === "published" && (
                    <Link to={`/teacher/assign?exam=${e.id}`} className="min-h-11 px-3.5 rounded-[10px] border border-border bg-white text-ok text-[13px] font-semibold inline-flex items-center no-underline">
                      Giao đề
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
          <TableScroll className="hidden md:block bg-white rounded-xl shadow-[0_1px_2px_rgba(7,59,82,0.08)]" label="Danh sách đề">
            <table className="w-full min-w-[820px] text-sm text-left border-separate border-spacing-0">
              <thead>
                <tr>
                  <th scope="col" className={`${TH} w-[30%]`}>Tên đề</th>
                  <th scope="col" className={`${TH} w-[14%]`}>Mã</th>
                  <th scope="col" className={`${TH} w-[8%] text-right`}>Số câu</th>
                  <th scope="col" className={`${TH} w-[14%]`}>Cần kiểm tra</th>
                  <th scope="col" className={`${TH} w-[10%]`}>Nguồn</th>
                  <th scope="col" className={`${TH} w-[12%]`}>Trạng thái</th>
                  <th scope="col" className={`${TH} w-[12%]`}>Ngày tạo</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id}>
                    <th scope="row" className={`${TD} font-semibold text-left`}>
                      <Link to={`/teacher/exams/${e.id}`} className="text-navy hover:text-navy-2">
                        {e.title}
                      </Link>
                    </th>
                    <td className={`${TD} text-muted font-mono text-[13px]`}>{e.code}</td>
                    <td className={`${TD} text-right`}>{e.questionCount}</td>
                    <td className={TD}>
                      {e.flaggedCount > 0 ? (
                        <span className="bg-warn-bg text-warn-ink rounded-md px-2 py-[3px] text-xs font-semibold">{`${e.flaggedCount} câu`}</span>
                      ) : (
                        <span className="text-ok">—</span>
                      )}
                    </td>
                    <td className={`${TD} text-muted`}>{SOURCE_LABEL[e.source] ?? e.source}</td>
                    <td className={TD}>
                      <span className="inline-flex items-center gap-3 flex-wrap">
                        <StatusChip status={e.status} />
                        {e.status === "published" && (
                          <Link to={`/teacher/assign?exam=${e.id}`} className="text-[13px] font-semibold">
                            Giao đề
                          </Link>
                        )}
                      </span>
                    </td>
                    <td className={`${TD} text-muted`}>{formatDate(e.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </>
      )}
    </>
  );
}
