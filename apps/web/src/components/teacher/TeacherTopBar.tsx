import type { ReactNode } from "react";
import { useDialogFocus } from "../../lib/useDialogFocus";

/** Top bar of the teacher area below `md` (design GvTongQuanDienThoai). */
export function TeacherTopBar({ title, logoUrl, onOpenMenu }: { title: string; logoUrl?: string | null; onOpenMenu(): void }) {
  return (
    <header className="md:hidden sticky top-0 z-20 bg-navy text-white flex items-center gap-2 px-2 py-2.5">
      <button
        type="button"
        aria-label="Mở menu"
        onClick={(e) => {
          // Not every browser focuses a clicked button; the drawer returns focus to it on close.
          e.currentTarget.focus();
          onOpenMenu();
        }}
        className="w-11 h-11 flex items-center justify-center border-none bg-transparent text-white"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      <span className="flex-1 min-w-0 truncate text-base font-bold">{title}</span>
      <img src={logoUrl || "/logo-ttc.png"} alt="" className="w-9 h-9 object-contain bg-white rounded-lg" />
    </header>
  );
}

/** Menu drawer; rendered only while open. */
export function TeacherDrawer({ children, onClose }: { children: ReactNode; onClose(): void }) {
  const ref = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-30 flex md:hidden">
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Menu" className="w-[270px] max-w-[85vw] h-full overflow-auto bg-navy">
        <div className="flex justify-end px-2 pt-2">
          <button type="button" aria-label="Đóng menu" onClick={onClose} className="w-11 h-11 flex items-center justify-center border-none bg-transparent text-white">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
      {/* Pointer-only backdrop; keyboard and screen readers use the button inside the dialog. */}
      <button type="button" tabIndex={-1} aria-hidden="true" data-testid="drawer-backdrop" onClick={onClose} className="flex-1 border-none bg-[#3A4F5A]/60" />
    </div>
  );
}
