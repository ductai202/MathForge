import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import type { ApiKeyItem } from "../../lib/types";
import { TableScroll } from "../../components/TableScroll";

const KEYS = ["api-keys"] as const;
const MONO = "font-mono";

function CreatedKey({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="bg-warn-bg border border-warn-line rounded-[10px] p-3.5 flex flex-col gap-2.5">
      <b className="text-sm text-warn-text">Sao chép khoá ngay. Khoá chỉ hiện một lần này.</b>
      <div className="flex gap-2.5 items-center flex-wrap">
        <code className={`flex-1 min-w-[260px] bg-white rounded-lg px-3 py-2.5 text-sm ${MONO} text-navy break-all`}>{value}</code>
        <button
          type="button"
          onClick={copy}
          className="min-h-11 px-3.5 rounded-lg border border-border bg-white text-navy text-[13px] font-semibold"
        >
          {copied ? "Đã sao chép" : "Sao chép"}
        </button>
      </div>
      {failed && <span className="text-xs text-bad">Không sao chép tự động được, hãy chọn và sao chép khoá ở trên.</span>}
      <code className={`text-[13px] ${MONO} text-ink-2`}>{`$env:TTC_API_KEY = "${value.slice(0, 8)}…"`}</code>
    </div>
  );
}

export default function ApiKeys() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const list = useQuery({ queryKey: KEYS, queryFn: () => api<{ items: ApiKeyItem[] }>("/api-keys") });

  const create = useMutation({
    mutationFn: (n: string) => api<{ id: string; key: string }>("/api-keys", { method: "POST", json: { name: n } }),
    onSuccess: (r) => {
      setCreated(r.key);
      setName("");
      qc.invalidateQueries({ queryKey: KEYS });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api<void>(`/api-keys/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirming(null);
      qc.invalidateQueries({ queryKey: KEYS });
    },
  });

  const trimmed = name.trim();
  const items = list.data?.items ?? [];

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Khoá API</h1>
        <span className="text-sm text-muted">
          Cho công cụ <code>ttc push</code> trên máy thầy hoặc AI đẩy đề lên. Đề đẩy lên luôn vào nháp.{" "}
          <Link to="/teacher/huong-dan">Cách dùng ›</Link>
        </span>
      </div>

      <section className="bg-white rounded-[14px] p-5 flex flex-col gap-3.5">
        <h2 className="m-0 text-base text-navy">Tạo khoá mới</h2>
        <form
          className="flex gap-3 items-end flex-wrap"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed && !create.isPending) create.mutate(trimmed);
          }}
        >
          <label className="flex-[1_1_280px] flex flex-col gap-1.5 text-[13px] font-semibold">
            Tên gợi nhớ
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Laptop ở nhà"
              className="h-[42px] border border-border rounded-lg px-3 text-sm font-normal"
            />
          </label>
          <button
            type="submit"
            disabled={!trimmed || create.isPending}
            className="min-h-11 px-[18px] rounded-[10px] border-none bg-blue text-white text-sm font-semibold"
          >
            Tạo khoá
          </button>
        </form>
        {create.isError && (
          <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
            Không tạo được khoá. Thử lại sau.
          </div>
        )}
        {created && <CreatedKey value={created} />}
      </section>

      {list.isError && (
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
          Không tải được danh sách khoá.
        </div>
      )}
      {list.isPending && <span className="text-sm text-muted">Đang tải…</span>}
      {list.data && items.length === 0 && <span className="text-sm text-muted">Chưa có khoá nào.</span>}
      {items.length > 0 && (
        <TableScroll className="bg-white rounded-xl" label="Danh sách khoá API">
          <table className="w-full min-w-[700px] text-sm text-left border-separate border-spacing-0">
            <thead>
              <tr className="text-xs text-muted">
                {["Tên", "Khoá", "Tạo lúc", "Dùng lần cuối", "Thao tác"].map((h) => (
                  <th key={h} scope="col" className="px-3.5 py-3 font-semibold border-b border-line">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((k) => {
                const dead = !!k.revokedAt;
                return (
                  <tr key={k.id}>
                    <th scope="row" className={`px-3.5 py-3 font-semibold text-left border-b border-line-soft ${dead ? "text-muted" : ""}`}>
                      {k.name}
                    </th>
                    <td className="px-3.5 py-3 border-b border-line-soft">
                      <code className={`${MONO} ${dead ? "text-muted" : ""}`}>{`${k.prefix}…`}</code>
                    </td>
                    <td className="px-3.5 py-3 border-b border-line-soft text-muted">{formatDate(k.createdAt)}</td>
                    <td className="px-3.5 py-3 border-b border-line-soft text-muted">
                      {dead ? "—" : k.lastUsedAt ? formatDate(k.lastUsedAt) : "Chưa dùng"}
                    </td>
                    <td className="px-3.5 py-3 border-b border-line-soft">
                      {dead ? (
                        <span className="text-xs font-bold text-muted bg-chip rounded-md px-2 py-[3px]">Đã thu hồi</span>
                      ) : confirming === k.id ? (
                        <span className="flex gap-2 items-center">
                          <button
                            type="button"
                            aria-label={`Xác nhận thu hồi ${k.name}`}
                            disabled={revoke.isPending}
                            onClick={() => revoke.mutate(k.id)}
                            className="min-h-11 px-3 rounded-lg border-none bg-bad text-white text-[13px] font-semibold"
                          >
                            Thu hồi
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming(null)}
                            className="min-h-11 px-3 rounded-lg border border-border bg-white text-[13px]"
                          >
                            Huỷ
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Thu hồi ${k.name}`}
                          onClick={() => setConfirming(k.id)}
                          className="min-h-11 px-1 bg-transparent border-none text-[13px] text-bad"
                        >
                          Thu hồi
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
      {revoke.isError && (
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
          Không thu hồi được khoá.
        </div>
      )}
    </>
  );
}
