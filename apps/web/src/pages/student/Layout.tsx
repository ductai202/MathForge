import { Navigate, Outlet, useLocation } from "react-router";
import { DesktopHeader } from "../../components/student/DesktopHeader";
import { LibraryAside } from "../../components/student/LibraryAside";
import { DesktopShell } from "../../components/student/DesktopShell";
import { TabBar } from "../../components/student/TabBar";
import { ApiError, errorMessage } from "../../lib/api";
import { useMe } from "../../lib/auth";
import { useIsDesktop } from "../../lib/useMediaQuery";

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh flex flex-col items-center justify-center gap-3 text-muted text-sm p-6 text-center">{children}</div>;
}

/** Màn toàn màn hình (chi tiết đề, làm bài, ôn tập): design không có thanh tab. */
const FULL_SCREEN = /^\/(assignments|attempts|practice)\/|^\/search\/?$/;
/** Thư viện ở bố cục máy tính có thanh danh mục bên trái. */
const LIBRARY = /^\/library(\/|$)/;
/** Test/practice screens have their own header, so no app header from `lg` (the result page is not one). */
const SESSION = /^\/(attempts|practice)\/[^/]+\/?$/;

export default function StudentLayout() {
  const me = useMe();
  const { pathname } = useLocation();
  const desktop = useIsDesktop();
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
  if (user.role === "teacher") return <Navigate to="/teacher" replace />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  return (
    <DesktopShell
      mode={!desktop ? "phone" : SESSION.test(pathname) ? "session" : "desktop"}
      header={desktop && !SESSION.test(pathname) ? <DesktopHeader userName={user.displayName} /> : null}
      aside={desktop && LIBRARY.test(pathname) ? <LibraryAside /> : null}
      footer={!desktop && !FULL_SCREEN.test(pathname) ? <TabBar /> : null}
    >
      <Outlet />
    </DesktopShell>
  );
}
