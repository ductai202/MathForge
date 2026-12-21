import { NavLink } from "react-router";

const ICON = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, "aria-hidden": true } as const;

const TABS = [
  { to: "/library", label: "Thư viện", end: false, icon: <path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z" /> },
  { to: "/", label: "Đề được giao", end: true, icon: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /> },
  { to: "/history", label: "Kết quả", end: false, icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
  {
    to: "/me",
    label: "Tài khoản",
    end: false,
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
      </>
    ),
  },
];

export function TabBar() {
  return (
    <nav aria-label="Điều hướng chính" className="h-[70px] box-border bg-white border-t border-line flex px-1 pt-1.5 pb-2.5">
      {TABS.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            `flex-1 flex flex-col items-center gap-[3px] py-1 no-underline text-[11px] ${isActive ? "text-navy font-bold" : "text-muted font-normal"}`
          }
        >
          <svg {...ICON}>{t.icon}</svg>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
