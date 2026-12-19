import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router";
import { api, ApiError, errorMessage, tooManyMessage } from "../../lib/api";
import { ME_KEY, useMe } from "../../lib/auth";
import { MobileFrame, PRIMARY } from "../../components/student/Frame";

const BOX = "h-12 rounded-[10px] border border-border px-3.5 text-[15px] text-ink box-border bg-white";

function strength(pw: string): { level: number; label: string } {
  if (pw.length < 8) return { level: pw.length ? 1 : 0, label: "Quá ngắn · tối thiểu 8 ký tự" };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const level = Math.min(4, Math.max(2, kinds + (pw.length >= 12 ? 1 : 0)));
  return { level, label: level >= 4 ? "Mạnh · tối thiểu 8 ký tự" : level === 3 ? "Khá mạnh · tối thiểu 8 ký tự" : "Trung bình · tối thiểu 8 ký tự" };
}

export default function ChangePassword() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [localErr, setLocalErr] = useState<string | null>(null);

  const mustChange = me.data?.user.mustChangePassword ?? false;

  const save = useMutation({
    mutationFn: () =>
      api<void>("/auth/change-password", {
        method: "POST",
        json: mustChange ? { newPassword: pw1 } : { currentPassword: current, newPassword: pw1 },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ME_KEY });
      navigate("/", { replace: true });
    },
  });

  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />;
  if (me.error || !me.data)
    return me.isPending ? (
      <div className="min-h-dvh flex items-center justify-center text-muted text-sm">Đang tải…</div>
    ) : (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-3 text-muted text-sm p-6 text-center">
        <span role="alert">Không tải được thông tin tài khoản. {errorMessage(me.error)}</span>
        <button type="button" onClick={() => me.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
          Thử lại
        </button>
      </div>
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (save.isPending) return;
    if (pw1.length < 8) return setLocalErr("Mật khẩu mới tối thiểu 8 ký tự");
    if (pw1 !== pw2) return setLocalErr("Hai mật khẩu không khớp");
    if (!mustChange && !current) return setLocalErr("Nhập mật khẩu hiện tại");
    setLocalErr(null);
    save.mutate();
  };

  const s = strength(pw1);
  const apiErr =
    tooManyMessage(save.error) ??
    (save.error instanceof ApiError && save.error.code === "invalid_credentials"
      ? "Mật khẩu hiện tại không đúng"
      : save.error instanceof ApiError && save.error.code === "weak_password"
        ? "Mật khẩu cần từ 8 đến 128 ký tự."
        : save.error
        ? `Không đổi được mật khẩu. ${errorMessage(save.error)}`
        : null);
  const err = localErr ?? apiErr;

  return (
    <MobileFrame className="px-6 pt-12 pb-7">
      <form onSubmit={submit} className="flex-1 flex flex-col gap-[18px]" noValidate>
        <div className="w-16 h-16 rounded-2xl bg-tab text-navy-2 flex items-center justify-center">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="4" y="10" width="16" height="11" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          </svg>
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-2xl font-extrabold text-navy">{mustChange ? "Đặt mật khẩu của bạn" : "Đổi mật khẩu"}</h1>
          {mustChange && (
            <span className="text-sm text-muted leading-[1.55]">
              Bạn đang dùng mật khẩu tạm thầy cấp. Hãy đổi sang mật khẩu riêng trước khi tiếp tục.
            </span>
          )}
        </div>

        {!mustChange && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="n0" className="text-[13px] font-semibold">
              Mật khẩu hiện tại
            </label>
            <input id="n0" type="password" maxLength={128} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={BOX} />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="n1" className="text-[13px] font-semibold">
            Mật khẩu mới
          </label>
          <input
            id="n1"
            type="password"
            autoComplete="new-password"
            value={pw1}
            onChange={(e) => setPw1(e.target.value)}
            className="h-12 rounded-[10px] border-2 border-blue px-[13px] text-[15px] text-ink box-border"
          />
          <div className="flex gap-1 mt-0.5" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={`flex-1 h-1 rounded-sm ${i <= s.level ? (s.level === 1 ? "bg-bad" : "bg-ok") : "bg-line"}`} />
            ))}
          </div>
          <span className={`text-xs font-semibold ${s.level >= 2 ? "text-ok" : "text-muted"}`}>
            {pw1 ? s.label : "Tối thiểu 8 ký tự"}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="n2" className="text-[13px] font-semibold">
            Nhập lại mật khẩu mới
          </label>
          <input id="n2" type="password" maxLength={128} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className={BOX} />
        </div>

        {err && (
          <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
            {err}
          </div>
        )}

        <div className="flex-1" />
        <button type="submit" disabled={save.isPending} className={PRIMARY}>
          {save.isPending ? "Đang lưu…" : "Lưu và tiếp tục"}
        </button>
      </form>
    </MobileFrame>
  );
}
