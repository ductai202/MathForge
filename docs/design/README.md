# Thiết kế giao diện Toán Thực Chiến

Đây là bản thiết kế chuẩn cho mọi màn hình. **Code frontend (`apps/web`) phải làm theo thiết kế này**: bố cục, màu, chữ, nội dung chữ và luồng chuyển màn. Nếu cần làm khác thiết kế, cập nhật file thiết kế ở đây trước (hoặc ghi rõ lý do trong PR).

- Bản xem trực tiếp (canvas, bấm được): https://claude.ai/artifact/6fRhFrTiAeLQiihF6Jr8Xk
- Mỗi màn là một file `*.dc.html`: HTML với style inline, đọc thẳng được. Thẻ `<dc-import name="X">` nghĩa là chèn thành phần `X.dc.html`. Thẻ `<sc-if>` là phần hiện theo điều kiện, và `{{...}}` là giá trị lấy từ `renderVals()` trong script cuối file.
- `canvas.json` ghi vị trí, kích thước khung và tên từng màn.
- Dữ liệu trên màn (tên học sinh, điểm, số điện thoại) là dữ liệu mẫu.

## Token thiết kế

| Token | Giá trị | Dùng cho |
|---|---|---|
| Font | Be Vietnam Pro (400–800) | Toàn bộ |
| navy | `#073B52` | Tiêu đề, sidebar, nút chính tối |
| navy-2 | `#0B4F6C` | Nhấn phụ |
| blue | `#1F6FB2` | Link, nút hành động chính |
| bg | `#F4F7F9` | Nền trang |
| text | `#1B2730` | Chữ chính |
| muted | `#52646F` | Chữ phụ |
| border | `#C3D2DA` (ô nhập), `#D5E0E6` (đường kẻ) | Viền |
| green | `#1E6B45` / nền `#E3F2EA` | Đúng, đã duyệt, xuất Excel |
| red | `#A3341F` (chữ), `#C0392B` (nút kêu gọi tư vấn) | Sai, xoá, CTA khách |
| amber | nền `#FFF4DC` / chữ `#6B4300` | Chờ duyệt, cần kiểm tra |

- Học sinh và khách dùng điện thoại: khung 390×844. Vùng bấm tối thiểu 44px, nút chính cao 52px.
- Giáo viên dùng máy tính: khung 1280. Có sidebar `GvSidebar` rộng 240px, nội dung chính padding 28px 32px.
- Bảng: `<table>` thật, có `<th scope>`, bọc trong vùng `overflow-x: auto`.

## Danh sách màn → route → giai đoạn

| File | Màn | Route gợi ý | Giai đoạn |
|---|---|---|---|
| `Main.dc.html` | Đăng nhập | `/login` | P1 |
| `DangKy.dc.html` | Đăng ký bằng mã lớp | `/register` | P2 |
| `ChoDuyet.dc.html` | Chờ thầy duyệt | `/pending` | P2 |
| `QuenMatKhau.dc.html` | Quên mật khẩu (gửi yêu cầu cho thầy) | `/forgot` | P2 |
| `DoiMatKhau.dc.html` | Đổi mật khẩu lần đầu | `/change-password` | P2 |
| `HsTabBar.dc.html` | Thành phần: thanh tab học sinh | — | P2 |
| `HsTrangChu.dc.html` | Trang chủ học sinh | `/` | P2 |
| `HsChiTietDe.dc.html` | Trước khi làm bài | `/assignments/:id` | P2 |
| `HsLamBai.dc.html` | Làm bài kiểm tra | `/attempts/:id` | P2 |
| `HsNopBai.dc.html` | Danh sách câu & nộp bài | (bottom sheet trong màn làm bài) | P2 |
| `HsOnTap.dc.html` | Chế độ ôn tập | `/practice/:id` | P2 |
| `HsKetQua.dc.html` | Kết quả & xem lại | `/attempts/:id/result` (giáo viên: `/teacher/attempts/:id`) | P2 |
| `HsLichSu.dc.html` | Lịch sử & thống kê | `/history` (đủ thống kê: 3 ô số, biểu đồ, chuyên đề, "Cần ôn thêm") | P2 + P4 (xong) |
| `HsTaiLieu.dc.html` | Tài liệu | `/docs` | P4 (xong) |
| `HsTaiKhoan.dc.html` | Tài khoản | `/me` | P2 |
| `KhachVao.dc.html` | Khách nhập thông tin | `/k/:code` | P3 |
| `KhachKetQua.dc.html` | Kết quả khách + kêu gọi tư vấn | `/k/:code/result` | P3 |
| `KhachLinkDaDung.dc.html` | Link đã dùng / hết hạn | `/k/:code` (trạng thái) | P3 |
| `HsLamBai.dc.html` (dùng lại) | Khách làm bài | `/k/:code/test` | P3 |
| `GvSidebar.dc.html` | Thành phần: menu giáo viên | — | P1 |
| `GvTongQuan.dc.html` | Tổng quan | `/teacher` | P2 |
| `GvDanhSachDe.dc.html` | Đề thi | `/teacher/exams` | P1 |
| `GvXemTruoc.dc.html` | Xem trước đề | `/teacher/exams/:id` | P1 |
| `GvNhapDe.dc.html` | Nhập đề | `/teacher/import` | P1 |
| `GvNganHang.dc.html` | Ngân hàng câu hỏi | `/teacher/bank` | P4 (xong) |
| `GvLopHoc.dc.html` | Lớp & học sinh | `/teacher/classes` | P2 |
| `GvChiTietLop.dc.html` | Chi tiết lớp | `/teacher/classes/:id` | P2 (nhập/xuất danh sách, tab "Tài liệu của lớp": P4, xong) |
| `GvGiaoDe.dc.html` | Giao đề | `/teacher/assign` | P2 |
| `GvBangDiem.dc.html` | Bảng điểm & thống kê | `/teacher/scores` | P2 ("Xuất Excel", "Câu sai nhiều nhất": P4, xong) |
| `GvLinkKhach.dc.html` | Link khách | `/teacher/guest-links` | P3 |
| `GvDanhSachKhach.dc.html` | Danh sách khách | `/teacher/guests` | P3 (nút "Xuất Excel": P4, xong) |
| `GvTaiLieu.dc.html` | Tài liệu | `/teacher/docs` | P4 (xong) |
| (dùng lại khối `HsLichSu`) | Giáo viên xem học sinh | `/teacher/students/:id` | P4 (xong) |
| `GvKhoaApi.dc.html` | Khoá API | `/teacher/api-keys` | P1 |
| `GvCaiDat.dc.html` | Cài đặt | `/teacher/settings` | P3 |

Ở P1, sidebar chỉ cần các mục đã có màn (Đề thi, Nhập đề, Khoá API, Đăng xuất). Các mục khác ẩn đi cho tới giai đoạn của chúng.

Ghi chú P3:
- Khách làm bài bằng đúng màn `HsLamBai`/`HsNopBai` của học sinh (route `/k/:code/test`).
- Xuất Excel danh sách khách: thêm ở P4 (P3 không hiện nút này).
- **Khác thiết kế ban đầu:** `GvLinkKhach` thêm ô **"Tên link"** ở form tạo link (đã cập nhật trong `GvLinkKhach.dc.html`): mã link công khai sinh từ tên link, và tên link hiện ở danh sách link và cột link của danh sách khách.

## Lệch so với thiết kế ở P4

- **Ngân hàng (`GvNganHang`):** "Tạo đề từ câu đã chọn" tạo một đề **nháp** rồi mở `/teacher/exams/:id`, thay vì đi thẳng tới `GvGiaoDe`. Lý do: spec §8 bắt buộc đề vào nháp, thầy xem rồi mới xuất bản.
- **Bảng điểm (`GvBangDiem`):**
  - "Xem thống kê từng câu ›" mở `/teacher/exams/:examId?assignment=<id>`, tức `GvXemTruoc` có thêm dòng thống kê dưới mỗi câu.
  - Cạnh nút "Xuất Excel" có thêm link nhỏ "CSV".
- **Màn mới** giáo viên xem một học sinh `/teacher/students/:id`, dùng lại các khối của `HsLichSu` (nhãn "Điểm TB kiểm tra /10").
- **Chi tiết lớp (`GvChiTietLop`):** thêm nút viền **"Xuất danh sách"** cạnh "Nhập danh sách từ Excel" (đã sửa trong `GvChiTietLop.dc.html`), tải file danh sách lớp `.xlsx`.
- **Lịch sử (`HsLichSu`):**
  - "Cần ôn thêm" dẫn tới `/?tag=<nhãn>` (trang chủ lọc theo chuyên đề), không dẫn tới `HsOnTap`, vì chưa có chức năng ôn theo chuyên đề.
  - Dòng "Câu đã đánh dấu khó" không bấm được (design để `href="#"`).

## Đợt chỉnh 2026-12-21: thư viện theo khối, máy tính, tự luận

Spec: `../superpowers/specs/2026-12-21-chinh-giao-dien-design.md`. Học sinh giờ có cả thiết kế máy tính (khung 1280) lẫn điện thoại (375px).

| File | Đợt |
|---|---|
| `HsLamBaiMayTinh`, `HsDeDuocGiaoMayTinh`, `HsChiTietDeMayTinh`, `HsLichSuMayTinh`, `GvTongQuanDienThoai`, `GvBangDiemDienThoai` | 1 |
| `HsThuVien`, `HsThuVienMayTinh`, `HsTimKiem`, `HsTimKiemMayTinh`, `HsKhongCoQuyen`, `GvThuVien`, `GvLopKhoi`, `GvXepMuc` | 2 |
| `HsNopTuLuan`, `HsNopTuLuanMayTinh`, `HsKetQuaTuLuan`, `HsKetQuaTuLuanMayTinh`, `GvHangChoCham`, `GvChamTuLuan`, `GvCaiDatAI` | 3 |
