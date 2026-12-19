import { Link, useLocation } from "react-router";
import { MobileFrame, PRIMARY, SECONDARY } from "../../components/student/Frame";
import { useZaloUrl } from "../../lib/auth";
import { classLabel } from "../../lib/format";

export default function Pending() {
  const state = useLocation().state as { className?: string } | null;
  const className = state?.className;
  const zalo = useZaloUrl();
  return (
    <MobileFrame className="px-6 pt-16 pb-7 gap-6">
      <div className="flex flex-col items-center gap-3.5 text-center">
        <div className="w-22 h-22 rounded-full bg-tab flex items-center justify-center text-navy-2">
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </div>
        <h1 className="m-0 text-2xl font-extrabold text-navy">Đã gửi yêu cầu</h1>
        <span className="text-[15px] text-ink-2 leading-[1.55]">
          {className ? (
            <>
              Thầy Long sẽ duyệt bạn vào {classLabel(className) === className ? "" : "lớp "}<b>{className}</b>.
            </>
          ) : (
            <>Thầy Long sẽ duyệt bạn vào lớp.</>
          )}{" "}
          Khi được duyệt, bạn đăng nhập bằng số điện thoại vừa đăng ký.
        </span>
      </div>

      <ol className="m-0 p-[18px] list-none bg-bg rounded-xl flex flex-col gap-3.5">
        <li className="flex gap-3 items-center text-sm">
          <span className="flex-none w-7 h-7 rounded-full bg-ok text-white flex items-center justify-center">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
              <path d="M5 12l5 5L20 7" />
            </svg>
          </span>
          Gửi thông tin đăng ký
        </li>
        <li className="flex gap-3 items-center text-sm font-semibold">
          <span className="flex-none w-7 h-7 rounded-full border-2 border-blue text-blue flex items-center justify-center text-[13px] box-border">2</span>
          Thầy duyệt vào lớp (thường trong ngày)
        </li>
        <li className="flex gap-3 items-center text-sm text-muted">
          <span className="flex-none w-7 h-7 rounded-full border-2 border-border flex items-center justify-center text-[13px] box-border">3</span>
          Đăng nhập và làm bài được giao
        </li>
      </ol>

      <div className="flex-1" />
      <div className="flex flex-col gap-2.5">
        {zalo && (
          <a href={zalo} target="_blank" rel="noreferrer" className={`${SECONDARY} no-underline`}>
            Nhắn thầy qua Zalo
          </a>
        )}
        <Link to="/login" className={`${PRIMARY} no-underline`}>
          Về trang đăng nhập
        </Link>
      </div>
    </MobileFrame>
  );
}
