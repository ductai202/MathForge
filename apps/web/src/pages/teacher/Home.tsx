import { Link } from "react-router";
import { useMe } from "../../lib/auth";

function today(): string {
  const d = new Date();
  const wd = d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long" });
  const date = d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)}, ${date}`;
}

/** Trang chào ở P1. Màn Tổng quan đầy đủ (GvTongQuan) làm ở P2. */
export default function TeacherHome() {
  const me = useMe();
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Chào {me.data?.user.displayName ?? "thầy"}</h1>
        <span className="text-sm text-muted">{today()}</span>
      </div>
      <div className="grid gap-3.5 grid-cols-[repeat(auto-fit,minmax(240px,1fr))]">
        <Link to="/teacher/exams" className="bg-white rounded-xl p-4 flex flex-col gap-1 text-ink hover:text-ink">
          <b className="text-navy">Đề thi</b>
          <span className="text-[13px] text-muted">Xem, kiểm tra và xuất bản đề</span>
        </Link>
        <Link to="/teacher/import" className="bg-white rounded-xl p-4 flex flex-col gap-1 text-ink hover:text-ink">
          <b className="text-navy">Nhập đề</b>
          <span className="text-[13px] text-muted">Tải lên file zip đề thi</span>
        </Link>
      </div>
    </>
  );
}
