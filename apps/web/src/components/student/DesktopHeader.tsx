import { Link, NavLink } from "react-router";
import { initials } from "../../lib/format";

const LINKS = [
  { to: "/", label: "Đề được giao", end: true },
  { to: "/history", label: "Kết quả", end: false },
  { to: "/docs", label: "Tài liệu", end: false },
];

/** Horizontal header for students from `lg` (design HsDeDuocGiaoMayTinh). */
export function DesktopHeader({ userName }: { userName: string }) {
  return (
    <header className="bg-white border-b border-line px-6 py-3 flex items-center gap-6 flex-wrap">
      <Link to="/" className="flex items-center gap-2.5 text-navy no-underline">
        <img src="/logo-ttc.png" alt="" className="w-10 h-10 object-contain" />
        <span className="font-extrabold text-base">Toán Thực Chiến</span>
      </Link>
      <nav aria-label="Điều hướng chính" className="ml-auto flex items-center gap-5 text-sm">
        {LINKS.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) => `min-h-11 flex items-center no-underline ${isActive ? "font-bold text-navy" : "text-muted"}`}
          >
            {l.label}
          </NavLink>
        ))}
        <Link to="/me" aria-label="Tài khoản" className="w-11 h-11 rounded-full bg-tab text-navy font-bold flex items-center justify-center no-underline">
          {initials(userName)}
        </Link>
      </nav>
    </header>
  );
}
