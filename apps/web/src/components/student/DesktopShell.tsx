import type { ReactNode } from "react";
import { FRAME_INNER, FRAME_OUTER } from "./Frame";

/**
 * Student frame. `desktop`: header + content up to 1200px; `session`: bare full screen (test/practice);
 * `phone`: the 390px frame with the tab bar. One element tree for all three, so the page inside is not
 * remounted (and keeps its state) when the viewport crosses `lg`.
 */
export function DesktopShell({
  mode = "desktop",
  header,
  aside,
  footer,
  children,
}: {
  mode?: "desktop" | "session" | "phone";
  header?: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const phone = mode === "phone";
  const wide = mode === "desktop";
  return (
    <div data-layout={phone ? undefined : "desktop"} className={phone ? FRAME_OUTER : "min-h-dvh flex flex-col bg-bg"}>
      <div className={phone ? FRAME_INNER : "contents"}>
        {header}
        <div
          data-testid={wide ? "desktop-content" : undefined}
          className={wide ? "flex-1 w-full max-w-[1200px] mx-auto flex gap-6 px-6 py-6 box-border" : "contents"}
        >
          {aside && (
            <aside aria-label="Danh mục" className="flex-[1_1_260px] max-w-[300px]">
              {aside}
            </aside>
          )}
          <main className={phone ? "flex-1 flex flex-col min-h-0" : wide ? "flex-[999_1_560px] min-w-0 flex flex-col" : "contents"}>
            {children}
          </main>
        </div>
        {footer}
      </div>
    </div>
  );
}
