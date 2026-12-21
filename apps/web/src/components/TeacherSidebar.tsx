import { Link } from "react-router";

export type SidebarKey = "tongquan" | "de" | "nhap" | "huongdan" | "nganhang" | "tailieu" | "thuvien" | "lop" | "giao" | "diem" | "chamtuluan" | "api" | "link" | "khach" | "caidat" | "";

const GROUPS: { label: string; items: { key: SidebarKey; label: string; to: string }[] }[] = [
  { label: "CHUNG", items: [{ key: "tongquan", label: "Tổng quan", to: "/teacher" }] },
  {
    label: "NỘI DUNG",
    items: [
      { key: "de", label: "Đề thi", to: "/teacher/exams" },
      { key: "nhap", label: "Nhập đề", to: "/teacher/import" },
      { key: "huongdan", label: "Hướng dẫn nhập đề", to: "/teacher/huong-dan" },
      { key: "nganhang", label: "Ngân hàng câu hỏi", to: "/teacher/bank" },
      { key: "tailieu", label: "Tài liệu", to: "/teacher/docs" },
      { key: "thuvien", label: "Thư viện theo khối", to: "/teacher/library" },
    ],
  },
  {
    label: "LỚP HỌC",
    items: [
      { key: "lop", label: "Lớp & học sinh", to: "/teacher/classes" },
      { key: "giao", label: "Giao đề", to: "/teacher/assign" },
      { key: "diem", label: "Bảng điểm", to: "/teacher/scores" },
      { key: "chamtuluan", label: "Chấm tự luận", to: "/teacher/grading" },
    ],
  },
  {
    label: "KHÁCH",
    items: [
      { key: "link", label: "Link khách", to: "/teacher/guest-links" },
      { key: "khach", label: "Danh sách khách", to: "/teacher/guests" },
    ],
  },
  {
    label: "HỆ THỐNG",
    items: [
      { key: "api", label: "Khoá API", to: "/teacher/api-keys" },
      { key: "caidat", label: "Cài đặt", to: "/teacher/settings" },
    ],
  },
];

/** Title of the current section for the phone top bar; the overview shows the app name. */
export function sidebarLabel(key: SidebarKey): string {
  const item = key === "tongquan" ? undefined : GROUPS.flatMap((g) => g.items).find((it) => it.key === key);
  return item?.label ?? "Toán Thực Chiến";
}

const ITEM = "block no-underline rounded-lg px-3 py-[9px] text-sm min-h-11 box-border flex items-center";

/** Menu trái của giáo viên (GvSidebar.dc.html). */
export function TeacherSidebar({
  active,
  userName,
  logoUrl,
  onLogout,
  onNavigate,
}: {
  active: SidebarKey;
  userName?: string;
  logoUrl?: string | null;
  onLogout: () => void;
  /** Called when a link is clicked (the drawer closes itself). */
  onNavigate?: () => void;
}) {
  return (
    <nav
      aria-label="Menu giáo viên"
      className="w-full min-h-[600px] box-border bg-navy text-white px-3.5 py-5 flex flex-col gap-0.5"
    >
      <Link to="/teacher" onClick={onNavigate} className="flex items-center gap-2.5 px-2 pb-[18px] no-underline text-white hover:text-white">
        <img src={logoUrl || "/logo-ttc.png"} alt="" className="w-9 h-9 object-contain bg-white rounded-lg" />
        <span className="flex flex-col">
          <span className="text-sm font-bold">Toán Thực Chiến</span>
          <span className="text-[11px] text-side-sub">{userName ? `${userName} · Giáo viên` : "Giáo viên"}</span>
        </span>
      </Link>
      {GROUPS.map((g) => (
        <div key={g.label} className="flex flex-col gap-0.5">
          <span className="text-[11px] font-semibold text-side-label px-3 pt-3 pb-1 tracking-[0.04em]">{g.label}</span>
          {g.items.map((it) => {
            const on = it.key === active;
            return (
              <Link
                key={it.key}
                to={it.to}
                onClick={onNavigate}
                aria-current={on ? "page" : undefined}
                className={`${ITEM} ${on ? "bg-navy-2 text-white font-semibold" : "text-side-text font-normal"} hover:text-white`}
              >
                {it.label}
              </Link>
            );
          })}
        </div>
      ))}
      <div className="flex-1" />
      <button
        type="button"
        onClick={onLogout}
        className={`${ITEM} w-full text-left bg-transparent border-none text-side-text hover:text-white`}
      >
        Đăng xuất
      </button>
    </nav>
  );
}
