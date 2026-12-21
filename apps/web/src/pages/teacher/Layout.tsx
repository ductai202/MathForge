import { useCallback, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { TeacherDrawer, TeacherTopBar } from "../../components/teacher/TeacherTopBar";
import { sidebarLabel, TeacherSidebar, type SidebarKey } from "../../components/TeacherSidebar";
import { api, ApiError, errorMessage } from "../../lib/api";
import { useMe } from "../../lib/auth";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { useTeacherSettings } from "./Settings";

function activeKey(pathname: string): SidebarKey {
  if (pathname === "/teacher" || pathname === "/teacher/") return "tongquan";
  if (pathname.startsWith("/teacher/classes")) return "lop";
  if (pathname.startsWith("/teacher/assign")) return "giao";
  if (pathname.startsWith("/teacher/grading")) return "chamtuluan";
  if (pathname.startsWith("/teacher/scores") || pathname.startsWith("/teacher/attempts")) return "diem";
  if (pathname.startsWith("/teacher/exams")) return "de";
  if (pathname.startsWith("/teacher/import")) return "nhap";
  if (pathname.startsWith("/teacher/huong-dan")) return "huongdan";
  if (pathname.startsWith("/teacher/bank")) return "nganhang";
  if (pathname.startsWith("/teacher/docs")) return "tailieu";
  if (pathname.startsWith("/teacher/library")) return "thuvien";
  if (pathname.startsWith("/teacher/api-keys")) return "api";
  if (pathname.startsWith("/teacher/guest-links")) return "link";
  if (pathname.startsWith("/teacher/guests")) return "khach";
  if (pathname.startsWith("/teacher/settings")) return "caidat";
  return "";
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh flex flex-col items-center justify-center gap-3 text-muted text-sm p-6 text-center">{children}</div>;
}

export default function TeacherLayout() {
  const me = useMe();
  const settings = useTeacherSettings();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  const close = useCallback(() => setMenu(false), []);
  // The drawer is hidden from md (Tailwind), so drop it and its focus trap too.
  const wide = useMediaQuery("(min-width: 48rem)");
  useEffect(close, [pathname, wide, close]);

  const logout = useMutation({
    mutationFn: () => api<void>("/auth/logout", { method: "POST" }),
    onSettled: () => {
      qc.clear();
      navigate("/login", { replace: true });
    },
  });

  if (me.isPending) return <Centered>Đang tải…</Centered>;
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />;
  if (me.error || !me.data) {
    return (
      <Centered>
        <span role="alert">Không tải được thông tin tài khoản. {errorMessage(me.error)}</span>
        <button type="button" onClick={() => me.refetch()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
          Thử lại
        </button>
      </Centered>
    );
  }
  const { user } = me.data;
  if (user.role !== "teacher") {
    return (
      <Centered>
        <span role="alert">Tài khoản này không có quyền giáo viên.</span>
        <button type="button" onClick={() => logout.mutate()} className="min-h-11 px-4 rounded-[10px] bg-blue text-white font-semibold border-none">
          Đăng xuất
        </button>
      </Centered>
    );
  }

  const active = activeKey(pathname);
  const logoUrl = settings.data?.logoUrl;
  const sidebar = (onNavigate?: () => void) => (
    <TeacherSidebar active={active} userName={user.displayName} logoUrl={logoUrl} onLogout={() => logout.mutate()} onNavigate={onNavigate} />
  );

  return (
    <div className="min-h-dvh flex flex-col md:flex-row bg-bg text-ink">
      <div className="hidden md:flex w-60 shrink-0 bg-navy">{sidebar()}</div>
      <TeacherTopBar title={sidebarLabel(active)} logoUrl={logoUrl} onOpenMenu={() => setMenu(true)} />
      {menu && <TeacherDrawer onClose={close}>{sidebar(close)}</TeacherDrawer>}
      <main className="flex-1 min-w-0 px-4 py-4 md:px-8 md:py-7 flex flex-col gap-5 box-border">
        <Outlet context={{ user }} />
      </main>
    </div>
  );
}
