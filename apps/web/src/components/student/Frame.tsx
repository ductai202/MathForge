import type { ReactNode } from "react";
import { Link } from "react-router";

export const FRAME_OUTER = "min-h-dvh bg-bg sm:flex sm:items-center sm:justify-center sm:p-6";
export const FRAME_INNER =
  "w-full sm:max-w-[390px] min-h-dvh sm:min-h-[760px] box-border bg-white sm:rounded-2xl sm:shadow-[0_2px_16px_rgba(7,59,82,0.12)] flex flex-col";

/** Khung điện thoại 390px dùng cho các màn đăng nhập/đăng ký (design Main, DangKy...). */
export function MobileFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={FRAME_OUTER}>
      <div className={`${FRAME_INNER} ${className}`}>{children}</div>
    </div>
  );
}

export const FIELD = "h-[46px] rounded-[10px] border border-border px-3.5 text-[15px] text-ink bg-white box-border";
export const PRIMARY =
  "flex items-center justify-center min-h-13 rounded-xl bg-blue text-white text-base font-bold border-none box-border";
export const SECONDARY =
  "flex items-center justify-center gap-2 min-h-13 rounded-xl bg-white border border-border text-navy text-[15px] font-bold box-border";

export function BackLink({ to = "/login" }: { to?: string }) {
  return (
    <Link to={to} aria-label="Quay lại đăng nhập" className="w-11 h-11 -ml-3 flex items-center justify-center text-navy">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </Link>
  );
}
