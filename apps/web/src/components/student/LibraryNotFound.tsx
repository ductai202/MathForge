import { Link } from "react-router";

/** "Không tìm thấy nội dung" (HsKhongCoQuyen.dc.html): không phân biệt không tồn tại với chưa được mở. */
export function LibraryNotFound() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center bg-bg">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#52646F" strokeWidth="1.6" aria-hidden="true">
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
      <h1 className="m-0 text-xl text-navy">Không tìm thấy nội dung</h1>
      <p className="m-0 text-sm text-muted max-w-[340px] leading-[1.55]">
        Nội dung này không tồn tại hoặc chưa được mở cho lớp của em. Nếu cần, em nhắn thầy.
      </p>
      <Link to="/library" className="min-h-11 px-5 rounded-xl bg-blue text-white hover:text-white text-sm font-bold inline-flex items-center no-underline">
        Về thư viện
      </Link>
    </div>
  );
}
