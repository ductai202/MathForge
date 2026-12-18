import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { api, errorMessage, tooManyMessage } from "../../lib/api";
import { useZaloUrl } from "../../lib/auth";
import { BackLink, MobileFrame, PRIMARY } from "../../components/student/Frame";

export default function Forgot() {
  const [phone, setPhone] = useState("");
  const [empty, setEmpty] = useState(false);
  const zalo = useZaloUrl();
  const send = useMutation({ mutationFn: () => api<void>("/auth/forgot", { method: "POST", json: { phone: phone.trim() } }) });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (send.isPending) return;
    if (!phone.trim()) return setEmpty(true);
    setEmpty(false);
    send.mutate();
  };

  return (
    <MobileFrame className="px-6 pt-4 pb-7 gap-[18px]">
      <BackLink />
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-2xl font-extrabold text-navy">Quên mật khẩu</h1>
        <span className="text-sm text-muted leading-[1.55]">
          Hệ thống chưa gửi mã qua SMS. Bạn gửi yêu cầu, thầy sẽ đặt lại mật khẩu tạm và báo cho bạn.
        </span>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-[18px]" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ph" className="text-[13px] font-semibold">
            Số điện thoại đã đăng ký
          </label>
          <input
            id="ph"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="h-12 rounded-[10px] border-2 border-blue px-[13px] text-[15px] text-ink box-border"
          />
        </div>
        {empty && (
          <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
            Nhập số điện thoại đã đăng ký.
          </div>
        )}
        {send.error && (
          <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2.5 text-[13px]">
            {tooManyMessage(send.error) ?? `Không gửi được yêu cầu. ${errorMessage(send.error)}`}
          </div>
        )}
        <button type="submit" disabled={send.isPending} className={PRIMARY}>
          Gửi yêu cầu cho thầy
        </button>
      </form>

      {send.isSuccess && (
        <div role="status" className="bg-ok-bg rounded-xl p-3.5 flex gap-3 text-sm leading-normal text-[#1b3a2a]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1E6B45" strokeWidth="2.4" aria-hidden="true" className="flex-none mt-px">
            <path d="M5 12l5 5L20 7" />
          </svg>
          <span>
            <b>Đã gửi.</b> Khi thầy đặt lại, bạn đăng nhập bằng mật khẩu tạm và sẽ được yêu cầu đổi ngay.
          </span>
        </div>
      )}

      <div className="flex-1" />
      {zalo && (
        <span className="text-[13px] text-muted text-center">
          Cần gấp?{" "}
          <a href={zalo} target="_blank" rel="noreferrer" className="font-semibold text-blue no-underline">
            Nhắn thầy qua Zalo
          </a>
        </span>
      )}
    </MobileFrame>
  );
}
