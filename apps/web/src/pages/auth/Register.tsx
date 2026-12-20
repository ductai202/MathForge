import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { api, ApiError, errorMessage, tooManyMessage } from "../../lib/api";
import { CAPTCHA_WAIT, TurnstileBox, useTurnstile } from "../../components/Turnstile";
import { BackLink, FIELD, MobileFrame, PRIMARY } from "../../components/student/Frame";

type ClassInfo = { name: string; teacherName: string };
type Lookup = { state: "idle" } | { state: "ok"; info: ClassInfo } | { state: "missing" } | { state: "closed" } | { state: "error" };
const CLOSED = "Lớp này đang đóng đăng ký. Hãy nhắn thầy để được thêm vào lớp.";

export default function Register() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [grade, setGrade] = useState("12");
  const [school, setSchool] = useState("");
  const [password, setPassword] = useState("");
  const [localErr, setLocalErr] = useState<string | null>(null);
  const captcha = useTurnstile();

  const check = async () => {
    const c = code.trim().toUpperCase();
    if (!c) return setLookup({ state: "idle" });
    try {
      const info = await api<ClassInfo>(`/public/classes/${encodeURIComponent(c)}`);
      setLookup({ state: "ok", info });
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setLookup({ state: "missing" });
      else if (e instanceof ApiError && e.code === "registration_closed") setLookup({ state: "closed" });
      else setLookup({ state: "error" });
    }
  };

  const register = useMutation({
    mutationFn: () =>
      api<{ status: string }>("/auth/register", {
        method: "POST",
        json: {
          classCode: code.trim().toUpperCase(),
          name: name.trim(),
          phone: phone.trim(),
          grade,
          school: school.trim() || undefined,
          password,
          turnstileToken: captcha.token ?? undefined,
        },
      }),
    onError: () => captcha.reset(),
    onSuccess: (r) =>
      r.status === "active"
        ? navigate("/login", { replace: true, state: { notice: "Đã vào lớp. Đăng nhập để bắt đầu." } })
        : navigate("/pending", { replace: true, state: { className: lookup.state === "ok" ? lookup.info.name : undefined } }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (register.isPending) return;
    if (!code.trim() || !name.trim() || !phone.trim()) return setLocalErr("Nhập đủ mã lớp, họ tên và số điện thoại");
    if (password.length < 8) return setLocalErr("Mật khẩu cần từ 8 đến 128 ký tự.");
    if (captcha.required && !captcha.token) return setLocalErr(CAPTCHA_WAIT);
    setLocalErr(null);
    register.mutate();
  };

  const e = register.error;
  const apiErr = !e
    ? null
    : tooManyMessage(e)
      ? tooManyMessage(e)
      : e instanceof ApiError && e.code === "phone_exists"
      ? "Số điện thoại đã có tài khoản. Hãy đăng nhập rồi tham gia lớp bằng mã trong mục Tài khoản."
      : e instanceof ApiError && e.code === "class_not_found"
        ? "Không tìm thấy lớp với mã này"
        : e instanceof ApiError && e.code === "registration_closed"
          ? CLOSED
          : e instanceof ApiError && e.code === "weak_password"
            ? "Mật khẩu cần từ 8 đến 128 ký tự."
            : e instanceof ApiError && e.code === "captcha_failed"
              ? "Chưa xác minh được bạn không phải robot. Hãy thử lại."
              : e instanceof ApiError && e.code === "captcha_unavailable"
                ? "Chưa kiểm tra được ô xác minh. Thử lại sau ít phút."
                : e instanceof ApiError && e.code === "invalid_body"
              ? "Thông tin chưa hợp lệ. Hãy kiểm tra lại số điện thoại và các ô đã nhập."
              : `Không gửi được yêu cầu. ${errorMessage(e)}`;
  const err = localErr ?? apiErr;

  return (
    <MobileFrame className="px-6 pt-4 pb-6 gap-3.5">
      <BackLink />
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-extrabold text-navy">Đăng ký vào lớp</h1>
        <span className="text-sm text-muted leading-normal">
          Thầy sẽ duyệt trước khi bạn làm bài. Đã được thầy cấp tài khoản thì{" "}
          <Link to="/login" className="font-semibold text-blue no-underline">
            đăng nhập
          </Link>
          .
        </span>
      </div>

      <form onSubmit={submit} className="flex-1 flex flex-col gap-3" noValidate>
        <div className="flex flex-col gap-[5px]">
          <label htmlFor="code" className="text-[13px] font-semibold">
            Mã lớp
          </label>
          <input
            id="code"
            value={code}
            autoCapitalize="characters"
            onChange={(ev) => {
              setCode(ev.target.value);
              setLookup({ state: "idle" });
            }}
            onBlur={check}
            className={`h-[46px] rounded-[10px] px-[13px] text-[15px] tracking-[0.06em] font-semibold text-ink box-border ${
              lookup.state === "ok" ? "border-2 border-ok" : lookup.state !== "idle" ? "border-2 border-bad" : "border border-border"
            }`}
          />
          <div aria-live="polite">
            {lookup.state === "ok" && (
              <span className="text-xs text-ok font-semibold">
                ✓ {lookup.info.name} · {lookup.info.teacherName}
              </span>
            )}
            {lookup.state === "missing" && <span className="text-xs text-bad font-semibold">Không tìm thấy lớp với mã này</span>}
            {lookup.state === "closed" && <span className="text-xs text-bad font-semibold">{CLOSED}</span>}
            {lookup.state === "error" && <span className="text-xs text-bad font-semibold">Không kiểm tra được mã lớp. Thử lại sau.</span>}
          </div>
        </div>

        <div className="flex flex-col gap-[5px]">
          <label htmlFor="n" className="text-[13px] font-semibold">
            Họ và tên
          </label>
          <input id="n" autoComplete="name" value={name} onChange={(ev) => setName(ev.target.value)} className={FIELD} />
        </div>
        <div className="flex flex-col gap-[5px]">
          <label htmlFor="ph" className="text-[13px] font-semibold">
            Số điện thoại (dùng để đăng nhập)
          </label>
          <input id="ph" type="tel" autoComplete="tel" value={phone} onChange={(ev) => setPhone(ev.target.value)} className={FIELD} />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-[5px]">
            <label htmlFor="g" className="text-[13px] font-semibold">
              Lớp
            </label>
            <select id="g" value={grade} onChange={(ev) => setGrade(ev.target.value)} className={`${FIELD} !px-2.5 w-full min-w-0 max-w-full`}>
              <option>12</option>
              <option>11</option>
              <option>10</option>
            </select>
          </div>
          <div className="flex flex-col gap-[5px]">
            <label htmlFor="s" className="text-[13px] font-semibold">
              Trường
            </label>
            <input id="s" value={school} onChange={(ev) => setSchool(ev.target.value)} className={FIELD} />
          </div>
        </div>
        <div className="flex flex-col gap-[5px]">
          <label htmlFor="pw" className="text-[13px] font-semibold">
            Mật khẩu
          </label>
          <input id="pw" type="password" maxLength={128} autoComplete="new-password" value={password} onChange={(ev) => setPassword(ev.target.value)} className={FIELD} />
          <span className="text-xs text-muted">Tối thiểu 8 ký tự</span>
        </div>

        {err && (
          <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
            {err}
          </div>
        )}
        <TurnstileBox {...captcha} />
        <div className="flex-1" />
        <button type="submit" disabled={register.isPending} className={PRIMARY}>
          {register.isPending ? "Đang gửi…" : "Gửi yêu cầu vào lớp"}
        </button>
      </form>
    </MobileFrame>
  );
}
