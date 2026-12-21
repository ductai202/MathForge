import { Link, NavLink, useNavigate, useSearchParams } from "react-router";
import { initials } from "../../lib/format";

const LINKS = [
  { to: "/library", label: "Thư viện", end: false },
  { to: "/", label: "Đề được giao", end: true },
  { to: "/history", label: "Kết quả", end: false },
];

/** Horizontal header for students from `lg` (design HsDeDuocGiaoMayTinh). */
export function DesktopHeader({ userName }: { userName: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (
    <header className="bg-white border-b border-line px-6 py-3 flex items-center gap-6 flex-wrap">
      <Link to="/" className="flex items-center gap-2.5 text-navy no-underline">
        <img src="/logo-ttc.png" alt="" className="w-10 h-10 object-contain" />
        <span className="font-extrabold text-base">Toán Thực Chiến</span>
      </Link>
      <form
        role="search"
        key={params.get("q") ?? ""}
        onSubmit={(e) => {
          e.preventDefault();
          const v = String(new FormData(e.currentTarget).get("q") ?? "").trim();
          if (v) navigate(`/search?q=${encodeURIComponent(v)}`);
        }}
        className="flex-1 min-w-[200px] max-w-[420px]"
      >
        <input
          name="q"
          type="search"
          defaultValue={params.get("q") ?? ""}
          aria-label="Tìm bài, đề, sách"
          placeholder="Tìm bài, đề, sách (có dấu hoặc không dấu)"
          className="w-full min-h-11 rounded-[10px] border border-border px-3 text-sm box-border"
        />
      </form>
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
