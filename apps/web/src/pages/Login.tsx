import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router";
import { api, ApiError, errorMessage, tooManyMessage } from "../lib/api";
import { ME_KEY, type AuthUser } from "../lib/auth";

const INPUT = "h-12 rounded-[10px] border border-border px-3.5 text-[15px] text-ink bg-white box-border";

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  // Giữ thông báo trong state của component rồi xoá khỏi history, để tải lại/quay lại không hiện lại.
  const [notice] = useState(() => (location.state as { notice?: unknown } | null)?.notice);
  useEffect(() => {
    if ((location.state as { notice?: unknown } | null)?.notice !== undefined) {
      navigate(location.pathname + location.search, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const qc = useQueryClient();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [missing, setMissing] = useState(false);

  const login = useMutation({
    mutationFn: () => api<{ user: AuthUser }>("/auth/login", { method: "POST", json: { username: username.trim(), password } }),
    onSuccess: (data) => {
      qc.setQueryData(ME_KEY, data);
      const u = data.user;
      navigate(u.role === "teacher" ? "/teacher" : u.mustChangePassword ? "/change-password" : "/", { replace: true });
    },
  });

  const pending = login.error instanceof ApiError && login.error.status === 403 && login.error.code === "pending_approval";
  useEffect(() => {
    if (pending) navigate("/pending", { replace: true });
  }, [pending, navigate]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (login.isPending) return;
    if (!username.trim() || !password) return setMissing(true);
    setMissing(false);
    login.mutate();
  };

  const err = login.error;
  const errText = missing
    ? "Nhập số điện thoại (hoặc mã học sinh) và mật khẩu"
    : tooManyMessage(err) ??
    (err instanceof ApiError && (err.status === 401 || err.code === "invalid_credentials")
      ? "Sai tên đăng nhập hoặc mật khẩu"
      : err
        ? `Không đăng nhập được. ${errorMessage(err)}`
        : null);

  return (
    <div className="min-h-dvh bg-bg sm:flex sm:items-center sm:justify-center sm:p-6">
      <div className="w-full sm:max-w-[390px] min-h-dvh sm:min-h-[760px] box-border bg-white sm:rounded-2xl sm:shadow-[0_2px_16px_rgba(7,59,82,0.12)] px-6 pt-10 pb-7 flex flex-col gap-[22px]">
        <div className="flex flex-col items-center gap-2.5">
          <img src="/logo-ttc.png" alt="Toán Thực Chiến" className="w-[120px] h-[120px] object-contain" />
          <h1 className="m-0 text-2xl font-extrabold text-navy">Đăng nhập</h1>
          <span className="text-sm text-muted text-center">Dành cho học sinh và giáo viên Toán Thực Chiến</span>
        </div>

        {typeof notice === "string" && (
          <div role="status" className="bg-ok-bg text-ok rounded-lg px-3 py-2.5 text-[13px] text-center">
            {notice}
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-3.5" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="u" className="text-[13px] font-semibold">
              Số điện thoại hoặc mã học sinh
            </label>
            <input
              id="u"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={INPUT}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-baseline">
              <label htmlFor="p" className="text-[13px] font-semibold">
                Mật khẩu
              </label>
              <Link to="/forgot" className="text-[13px] font-semibold text-blue no-underline">
                Quên mật khẩu?
              </Link>
            </div>
            <div className="flex items-center h-12 rounded-[10px] border border-border pl-3.5 pr-1 focus-within:border-2 focus-within:border-blue focus-within:pl-[13px] bg-white box-border">
              <input
                id="p"
                name="password"
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="flex-1 min-w-0 border-none outline-none text-[15px] text-ink bg-transparent"
                required
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="w-11 h-11 border-none bg-transparent text-muted flex items-center justify-center"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" />
                  {showPw && <path d="M4 4l16 16" />}
                </svg>
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm min-h-8">
            <input type="checkbox" defaultChecked className="w-[18px] h-[18px]" />
            Ghi nhớ đăng nhập 30 ngày
          </label>

          {errText && (
            <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
              {errText}
            </div>
          )}

          <button
            type="submit"
            disabled={login.isPending}
            className="flex items-center justify-center min-h-13 rounded-xl bg-blue text-white text-base font-bold border-none"
          >
            {login.isPending ? "Đang đăng nhập…" : "Đăng nhập"}
          </button>
        </form>

        <div className="flex-1" />
        <div className="flex flex-col gap-3 items-center">
          <span className="text-sm text-ink-2">
            Chưa có tài khoản?{" "}
            <Link to="/register" className="font-bold text-blue no-underline">
              Đăng ký vào lớp
            </Link>
          </span>
          <div className="bg-bg rounded-[10px] px-3.5 py-3 text-[13px] text-ink-2 leading-normal text-center">
            Được gửi link làm bài thử? Mở thẳng link đó, <b>không cần tài khoản</b>.
          </div>
        </div>
      </div>
    </div>
  );
}
