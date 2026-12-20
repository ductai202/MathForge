import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizePhone, type GuestAlreadySubmitted, type GuestStartBody } from "@ttc/core";
import { CAPTCHA_WAIT, TurnstileBox, useTurnstile } from "../../components/Turnstile";
import { MobileFrame, PRIMARY } from "../../components/student/Frame";
import { ApiError } from "../../lib/api";
import { guestApi, guestError, guestKey, guestTooMany } from "../../lib/guest";
import { hasGuestStarted, markGuestStarted } from "../../lib/guest-storage";
import LinkUsed from "./LinkUsed";

const INPUT =
  "h-12 rounded-[10px] border border-border px-3.5 text-[15px] text-ink bg-white box-border w-full min-w-0 focus:outline-none focus:border-2 focus:border-blue focus:px-[13px]";
const LABEL = "text-[13px] font-semibold text-ink";
const BAD_INPUT = "Kiểm tra lại họ tên và số điện thoại.";
const ERROR_ID = "g-form-error";
const STARTED_WARNING =
  "Trình duyệt này đã bắt đầu đề này rồi. Mỗi số điện thoại chỉ làm được 1 lần — nếu bạn đã làm, hãy nhập đúng số điện thoại cũ để làm tiếp hoặc xem lại.";

export function Centered({ children }: { children: React.ReactNode }) {
  return (
    <MobileFrame>
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{children}</div>
    </MobileFrame>
  );
}

type Blocked = { kind: "used"; info: GuestAlreadySubmitted; phone: string } | { kind: "expired" };

/** Design `KhachVao`: `/k/:code`. Không bao giờ đưa tên hay SĐT vào URL. */
export default function Entry() {
  const { code = "" } = useParams();
  const [params] = useSearchParams();
  // `src` lấy một lần lúc vào trang (máy chủ tự bỏ giá trị sai định dạng).
  const [src] = useState(() => params.get("src") ?? "");
  const navigate = useNavigate();
  const qc = useQueryClient();

  const state = useQuery({
    queryKey: guestKey(code),
    queryFn: () => guestApi.state(code),
    // Mỗi lần tải là một lượt mở link ở máy chủ: không tải lại khi đổi tab.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [grade, setGrade] = useState("");
  const [school, setSchool] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<Blocked | null>(null);
  const captcha = useTurnstile();
  const [startedBefore] = useState(() => hasGuestStarted(code));

  const start = useMutation({
    mutationFn: (body: GuestStartBody) => guestApi.start(code, body),
    onSuccess: () => {
      markGuestStarted(code);
      qc.removeQueries({ queryKey: guestKey(code), exact: true });
      navigate(`/k/${encodeURIComponent(code)}/test`, { replace: true });
    },
    onError: (e, body) => {
      captcha.reset();
      if (e instanceof ApiError && e.status === 409 && e.code === "already_submitted") {
        setBlocked({ kind: "used", info: e.body as GuestAlreadySubmitted, phone: body.phone });
      } else if (e instanceof ApiError && e.status === 410) {
        setBlocked({ kind: "expired" });
      } else if (e instanceof ApiError && e.status === 400) {
        setFormError(BAD_INPUT);
      } else {
        setFormError(guestTooMany(e) ?? guestError(e));
      }
    },
  });

  if (state.isPending) {
    return (
      <Centered>
        <span>Đang tải…</span>
      </Centered>
    );
  }
  if (state.error instanceof ApiError && state.error.status === 410) {
    // Không có dữ liệu link: hiện đúng nội dung "hết hiệu lực" của KhachLinkDaDung, không có khung tư vấn.
    return (
      <MobileFrame className="p-6 gap-[22px]">
        <img src="/logo-ttc.png" alt="Toán Thực Chiến" className="w-[88px] h-[88px] object-contain self-center mt-6" />
        <div className="flex flex-col gap-3 text-center">
          <h1 className="m-0 text-[22px] font-extrabold text-navy">Link này không còn hiệu lực</h1>
          <p className="m-0 text-[15px] text-ink-2 leading-[1.55]">
            Link mời đã được dùng hoặc đã quá hạn. Nếu bạn chưa làm bài, hãy nhắn thầy để nhận link mới.
          </p>
        </div>
      </MobileFrame>
    );
  }
  if (state.error instanceof ApiError && state.error.status === 404) {
    return (
      <Centered>
        <span role="alert" className="text-bad">
          {guestError(state.error)}
        </span>
      </Centered>
    );
  }
  if (state.error || !state.data) {
    return (
      <Centered>
        <span role="alert" className="text-bad">
          {guestError(state.error)}
        </span>
        <button
          type="button"
          onClick={() => state.refetch()}
          className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none"
        >
          Thử lại
        </button>
      </Centered>
    );
  }

  const { link, mine } = state.data;
  if (blocked?.kind === "used") {
    return <LinkUsed variant="used" link={link} maskedPhone={blocked.info.maskedPhone} submittedAt={blocked.info.submittedAt} phone={blocked.phone} />;
  }
  if (blocked?.kind === "expired") return <LinkUsed variant="expired" link={link} />;
  if (mine?.state === "in_progress") return <Navigate to={`/k/${encodeURIComponent(code)}/test`} replace />;
  if (mine?.state === "submitted") {
    return (
      <LinkUsed
        variant="used"
        link={link}
        maskedPhone={mine.maskedPhone}
        submittedAt={mine.submittedAt}
        resultPath={`/k/${encodeURIComponent(code)}/result`}
      />
    );
  }
  if (link.status !== "open") return <LinkUsed variant="expired" link={link} />;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (start.isPending) return;
    const n = name.normalize("NFC").trim();
    if ([...n].length < 2 || [...n].length > 80 || !normalizePhone(phone)) {
      setFormError(BAD_INPUT);
      return;
    }
    if (captcha.required && !captcha.token) {
      setFormError(CAPTCHA_WAIT);
      return;
    }
    setFormError(null);
    const body: GuestStartBody = { name: n, phone: phone.trim() };
    if (grade.trim()) body.grade = grade.trim();
    if (school.trim()) body.school = school.trim();
    if (src) body.src = src;
    if (captcha.token) body.turnstileToken = captcha.token;
    start.mutate(body);
  };

  return (
    <MobileFrame>
      <header className="bg-navy text-white px-5 pt-[22px] pb-6 flex flex-col gap-3.5 sm:rounded-t-2xl">
        <div className="flex items-center gap-2.5">
          <img src={link.logoUrl ?? "/logo-ttc.png"} alt="" className="w-11 h-11 object-contain bg-white rounded-[10px]" />
          <span className="text-sm font-bold tracking-[0.02em]">TOÁN THỰC CHIẾN</span>
        </div>
        <h1 className="m-0 text-2xl leading-tight font-extrabold">{link.examTitle}</h1>
        <div className="flex gap-2 flex-wrap text-xs">
          <span className="bg-navy-2 rounded-full px-2.5 py-[5px]">{link.questionCount} câu</span>
          <span className="bg-navy-2 rounded-full px-2.5 py-[5px]">{link.durationMinutes} phút</span>
          <span className="bg-navy-2 rounded-full px-2.5 py-[5px]">Có điểm ngay</span>
        </div>
      </header>

      <form noValidate onSubmit={onSubmit} className="flex-1 p-5 flex flex-col gap-3.5">
        <span className="text-sm text-muted">Điền thông tin để lưu kết quả và nhận nhận xét từ thầy.</span>
        {link.kind === "public" && startedBefore && (
          <div role="note" className="bg-info-bg rounded-[10px] px-3.5 py-3 text-[13px] leading-normal text-navy">
            {STARTED_WARNING}
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="g-name" className={LABEL}>
            Họ và tên
          </label>
          <input
            id="g-name"
            name="name"
            autoComplete="name"
            maxLength={80}
            aria-invalid={formError === BAD_INPUT || undefined}
            aria-describedby={formError ? ERROR_ID : undefined}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INPUT}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="g-phone" className={LABEL}>
            Số điện thoại
          </label>
          <input
            id="g-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="09xx xxx xxx"
            maxLength={32}
            aria-invalid={formError === BAD_INPUT || undefined}
            aria-describedby={[link.kind === "public" ? "g-phone-note" : "", formError ? ERROR_ID : ""].filter(Boolean).join(" ") || undefined}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={INPUT}
          />
          {link.kind === "public" && <span id="g-phone-note" className="text-xs text-muted">Mỗi số điện thoại làm được 1 lần với đề này.</span>}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1.5 min-w-0">
            <label htmlFor="g-grade" className={LABEL}>
              Lớp
            </label>
            <input id="g-grade" name="grade" maxLength={20} value={grade} onChange={(e) => setGrade(e.target.value)} className={INPUT} />
          </div>
          <div className="flex flex-col gap-1.5 min-w-0">
            <label htmlFor="g-school" className={LABEL}>
              Trường
            </label>
            <input
              id="g-school"
              name="school"
              placeholder="THPT…"
              maxLength={120}
              value={school}
              onChange={(e) => setSchool(e.target.value)}
              className={INPUT}
            />
          </div>
        </div>

        <div className="bg-warn-bg rounded-[10px] px-3.5 py-3 flex gap-2.5 text-[13px] leading-normal text-warn-text">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#6B4300"
            strokeWidth="2"
            aria-hidden="true"
            className="flex-none mt-px"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16v.5" />
          </svg>
          <span>
            Đồng hồ chạy ngay khi bấm bắt đầu và <b>không dừng</b> khi thoát. Bài được tự lưu, mở lại link là làm tiếp.
          </span>
        </div>

        <TurnstileBox {...captcha} />
        <div className="flex-1" />
        {formError && (
          <span id={ERROR_ID} role="alert" className="text-[13px] text-bad text-center">
            {formError}
          </span>
        )}
        <button type="submit" disabled={start.isPending} className={`${PRIMARY} disabled:opacity-70`}>
          Bắt đầu làm bài
        </button>
        <span className="text-[11px] text-muted text-center">{link.consentText}</span>
      </form>
    </MobileFrame>
  );
}
