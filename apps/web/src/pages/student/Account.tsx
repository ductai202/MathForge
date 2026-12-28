import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatPhone } from "@ttc/core";
import { api } from "../../lib/api";
import { useMe, useZaloUrl } from "../../lib/auth";
import { studentError } from "../../lib/student-errors";
import { initials } from "./Home";

type MyClass = { id: string; name: string; teacherName: string; status: "pending" | "active" | "rejected"; studentCount: number };

const STATUS = {
  active: { label: "Đang học", cls: "text-ok bg-ok-bg" },
  pending: { label: "Chờ duyệt", cls: "text-warn-ink bg-warn-bg" },
  rejected: { label: "Chưa được nhận", cls: "text-bad bg-bad-bg" },
} as const;

const ROW = "flex justify-between items-center min-h-13 text-sm text-ink no-underline w-full bg-transparent border-none p-0 text-left";

export default function Account() {
  const me = useMe();
  const zalo = useZaloUrl();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const classes = useQuery({ queryKey: ["me", "classes"], queryFn: () => api<MyClass[]>("/me/classes") });
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");

  const join = useMutation({
    mutationFn: () => api<{ status: string }>("/me/classes/join", { method: "POST", json: { code: code.trim() } }),
    onSuccess: async () => {
      setCode("");
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ["me", "classes"] });
      await qc.invalidateQueries({ queryKey: ["me", "assignments"] });
    },
  });
  const logout = useMutation({
    mutationFn: () => api<void>("/auth/logout", { method: "POST" }),
    onSettled: () => {
      qc.clear();
      navigate("/login", { replace: true });
    },
  });

  const user = me.data?.user;
  if (!user) return null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim() && !join.isPending) join.mutate();
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 lg:w-full lg:mx-auto lg:max-w-[760px]">
      <header className="bg-navy text-white px-4 pt-7 pb-[22px] flex items-center gap-3.5">
        <span className="w-16 h-16 rounded-full bg-white text-navy text-[22px] font-extrabold flex items-center justify-center">{initials(user.displayName)}</span>
        <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
          <h1 className="m-0 text-[19px] font-extrabold">{user.displayName}</h1>
          <span className="text-[13px] text-side-sub">
            {user.phone ? `${formatPhone(user.phone)} · ` : ""}Mã HS: {user.username}
          </span>
        </div>
        <button
          type="button"
          onClick={() => logout.mutate()}
          className="flex-none min-h-11 px-3.5 rounded-[10px] bg-transparent border border-side-sub text-white text-sm font-semibold"
        >
          Đăng xuất
        </button>
      </header>
      <div className="flex-1 overflow-auto px-4 py-3.5 flex flex-col gap-3.5 bg-bg">
        <section className="bg-white rounded-xl px-3.5 py-1" aria-label="Lớp đang học">
          <span className="block text-xs font-bold text-muted pt-2.5 pb-1">LỚP ĐANG HỌC</span>
          {classes.isPending ? (
            <p className="text-[13px] text-muted py-2.5 m-0">Đang tải…</p>
          ) : classes.error ? (
            <p role="alert" className="text-[13px] text-bad py-2.5 m-0">{studentError(classes.error)}</p>
          ) : classes.data.length === 0 ? (
            <p className="text-[13px] text-muted py-2.5 m-0">Bạn chưa tham gia lớp nào.</p>
          ) : (
            classes.data.map((c, i) => {
              const st = STATUS[c.status];
              return (
                <div key={c.id} className={`flex justify-between items-center py-2.5 gap-2 ${i < classes.data.length - 1 ? "border-b border-line-soft" : ""}`}>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold">{c.name}</span>
                    <span className="text-xs text-muted">{c.teacherName}{c.status === "active" ? ` · ${c.studentCount} học sinh` : ""}</span>
                  </span>
                  <span className={`text-xs font-bold rounded-md px-2 py-[3px] whitespace-nowrap ${st.cls}`}>{st.label}</span>
                </div>
              );
            })
          )}
        </section>

        <section className="bg-white rounded-xl px-3.5 flex flex-col">
          <Link to="/change-password" className={`${ROW} border-b border-line-soft`}>
            Đổi mật khẩu<span className="text-muted">›</span>
          </Link>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`${ROW} ${open || zalo ? "border-b border-line-soft" : ""} cursor-pointer font-[inherit]`}>
            Tham gia lớp khác bằng mã<span className="text-muted">›</span>
          </button>
          {open && (
            <form onSubmit={submit} className="flex flex-col gap-2 py-3 border-b border-line-soft">
              <label htmlFor="join-code" className="text-[13px] text-muted">Mã lớp</label>
              <div className="flex gap-2">
                <input
                  id="join-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  autoCapitalize="characters"
                  autoComplete="off"
                  className="flex-1 min-w-0 h-11 rounded-[10px] border border-border px-3 text-[15px] box-border"
                />
                <button type="submit" disabled={!code.trim() || join.isPending} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none disabled:opacity-60">
                  Tham gia
                </button>
              </div>
              {join.error && <p role="alert" className="m-0 text-[13px] text-bad">{studentError(join.error)}</p>}
            </form>
          )}
          {zalo && (
            <a href={zalo} target="_blank" rel="noreferrer" className={ROW}>
              Liên hệ thầy (Zalo)<span className="text-muted">›</span>
            </a>
          )}
        </section>
      </div>
    </div>
  );
}
