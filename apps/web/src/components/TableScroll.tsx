import type { ReactNode } from "react";

/**
 * Every table sits in one of these so that only the table scrolls sideways, never the page.
 * Give `label` to a page's main table so the box can be focused and scrolled with the keyboard.
 */
export function TableScroll({ children, className = "", label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div className={`max-w-full overflow-x-auto ${className}`} role={label ? "region" : undefined} aria-label={label} tabIndex={label ? 0 : undefined}>
      {children}
    </div>
  );
}
