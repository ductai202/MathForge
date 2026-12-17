import { formatClock } from "../../lib/clock";

/** Đồng hồ đếm ngược ở thanh trên màn làm bài (design HsLamBai). */
export function Timer({ ms }: { ms: number }) {
  const low = ms <= 5 * 60_000;
  return (
    <div
      role="timer"
      aria-label={`Thời gian còn lại ${formatClock(ms)}`}
      className={`shrink-0 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-base font-bold tabular-nums ${
        low ? "bg-bad text-white" : "bg-navy-2 text-white"
      }`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2 2M9 2h6" />
      </svg>
      {formatClock(ms)}
    </div>
  );
}
