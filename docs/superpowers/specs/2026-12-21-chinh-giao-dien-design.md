# Chỉnh giao diện theo yêu cầu của thầy + responsive đầy đủ — thiết kế

Ngày duyệt: 2026-12-21. Bổ sung cho `2026-12-16-toan-thuc-chien-design.md`; chỗ nào khác nhau thì file này thắng.

## Bối cảnh
Học sinh phải tìm đúng bài theo khối/chương mà không chờ giao; giáo viên thao tác được ngay trên điện thoại; tách bài luyện / tự kiểm tra / đề lấy điểm; AI hỗ trợ chấm tự luận; giữ cụm câu HSA khi trộn. Giao diện phải dùng tốt trên điện thoại (375px), tablet (768px), laptop và màn lớn (1280px+).

## Quyết định đã chốt
- 4 đợt, mỗi đợt một PR.
- Thầy bật từng mục cho từng lớp. Mỗi lớp có khối `10` / `11` / `12` / `hsa`.
- Thiết kế chuẩn: `docs/design/*.dc.html` (trang "Thư viện & máy tính" trong `canvas.json`). Frontend bám thiết kế. Tên bài, lớp, điểm trên màn là dữ liệu mẫu.
- Học sinh thấy đủ 5 nút khối; khối chưa được xem thì hiện mờ có khoá.
- Tự luận: chụp ảnh và/hoặc gõ.
- AI chấm: thầy chọn Claude / OpenAI / Gemini, tự nhập API key trên web; chỉ gửi bài làm + đề + thang điểm, không gửi tên, SĐT, lớp; có công tắc tắt.

## Đợt 1: Responsive và giáo viên dùng điện thoại
- Học sinh: dưới `lg` giữ khung điện thoại + thanh tab; từ `lg` dùng header ngang + nội dung rộng tối đa khoảng 1200px (thiết kế `HsThuVienMayTinh`, `HsDeDuocGiaoMayTinh`, `HsChiTietDeMayTinh`, `HsLichSuMayTinh`). Thanh danh mục bên trái (cây mục) thuộc đợt 2; đợt 1 chỉ cần khung có chỗ cho nó.
- Màn làm bài và ôn tập: từ `lg` bảng số câu là cột cố định bên phải (`HsLamBaiMayTinh`), dưới `lg` giữ sheet.
- Đăng nhập, đăng ký, màn khách: giữ khung giữa màn hình.
- Giáo viên: dưới `md` sidebar thành thanh trên cùng + menu ngăn kéo; desktop giữ nguyên. Tổng quan trên điện thoại: Quản lý đề, Giao đề, Xem kết quả lên đầu; thống kê thu gọn được (`GvTongQuanDienThoai`).
- Mọi bảng chỉ cuộn ngang bên trong bảng; trang không cuộn ngang ở 375px (`GvBangDiemDienThoai`).

## Đợt 2: Thư viện, quyền xem, tìm kiếm, 3 loại đề
- Bảng mới: `classes.grade`; `catalog_nodes(id, parentId, track, title, sortOrder)` với `track` ∈ `toan10|toan11|toan12|thptqg|hsa`; `catalog_items(nodeId, examId|documentId, purpose practice|selftest, sortOrder)`; `class_catalog_access(classId, nodeId)`. Tên mục ghi đủ, ví dụ "Chương 4. Vectơ".
- Đề trong thư viện chạy bằng assignment ẩn `audience='library'`, tái dùng bộ máy làm bài và chấm.
- Quyền xem, một hàm duy nhất cho danh sách, tìm kiếm và link trực tiếp: theo lớp đang `active`: khối 10 → toan10; 11 → toan10, toan11; 12 → toan11, toan12, thptqg; hsa → hsa. Trong phạm vi đó chỉ thấy mục (và mục con) đã mở cho lớp của mình. Sai quyền trả 404. Bộ lọc không mở rộng quyền.
- Ba loại: ôn tập (làm ngay trong thư viện); tự kiểm tra / thi thử (máy chấm, không vào bảng điểm lớp và "Điểm TB"); kiểm tra lấy điểm (giao đề như hiện nay, chỉ lớp được giao). "Điểm TB" chỉ tính bài lấy điểm.
- Tìm kiếm có/không dấu; lọc: sách lý thuyết, sách tóm tắt, chuyên đề ôn, đề thi (đổi `DOC_CATEGORIES`, migration ánh xạ loại cũ).
- Giáo viên: trang quản lý cây mục, xếp đề/tài liệu, mở mục cho lớp; ô "Xếp vào mục" khi xem trước đề và tài liệu (`GvThuVien`, `GvLopKhoi`, `GvXepMuc`). `ttc-exam/v1` thêm trường tùy chọn `exam.catalog` (mảng tên các cấp); cập nhật `apps/web/src/content/huong-dan-nhap-de.md`.
- Màn học sinh: `HsThuVien`, `HsThuVienMayTinh`, `HsTimKiem`, `HsTimKiemMayTinh`, `HsKhongCoQuyen`.

## Đợt 3: Tự luận và AI hỗ trợ chấm
- Loại câu `essay` trong `ttc-exam/v1` với thang chấm theo bước (mô tả + điểm).
- Học sinh gõ và/hoặc tải 1–4 ảnh (thu nhỏ ở trình duyệt, cạnh dài ≤1600px, JPEG; lưu R2, tính vào giới hạn 9 GB; chỉ chủ bài và giáo viên xem được).
- Bài có câu tự luận ở trạng thái chờ chấm tới khi giáo viên xác nhận; điểm chính thức chỉ ghi khi xác nhận. Bảng `essay_reviews`.
- Key AI mã hoá AES-GCM trong DB bằng secret Worker `AI_KEYS_SECRET`, không trả về trình duyệt (chỉ 4 ký tự cuối). Interface chung `apps/api/src/grading/providers/*.ts` → `{ steps: [{points, reason, uncertain}], note }`, kiểm bằng zod.
- Claude: SDK `@anthropic-ai/sdk`, model mặc định `claude-opus-5-5`, ảnh dạng URL, `output_config.format`, `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`). OpenAI, Gemini: REST chính thức, model thầy sửa được.
- Ảnh gửi AI bằng URL ký HMAC hết hạn 15 phút. AI chỉ chạy khi giáo viên bấm. Tắt AI hoặc chưa có key thì chấm tay.
- Bundle Worker dưới 3 MB.
- Màn: `HsNopTuLuan(MayTinh)`, `HsKetQuaTuLuan(MayTinh)`, `GvHangChoCham`, `GvChamTuLuan`, `GvCaiDatAI`.

## Đợt 4: Cụm câu HSA
- Trộn câu đã giữ cụm (`apps/api/src/attempts/shuffle.ts`): thêm test nhiều seed, cụm luôn liền nhau, đúng thứ tự, số hiển thị liền nhau.
- Ghép đề từ ngân hàng: không chọn lẻ câu con; chọn một câu trong cụm thì lấy cả cụm (API từ chối chọn lẻ, UI chọn theo cụm).

## Ràng buộc chung
- Chữ trên giao diện tiếng Việt; code, commit tiếng Anh.
- Chi phí: ở trong gói miễn phí Cloudflare (10 ms CPU mỗi request) và Neon.
- Không commit nội dung đề thật; fixture tự bịa. Không mở `.local/pgdata` từ hai tiến trình (dùng `TTC_LOCAL_DIR` và `PORT` riêng).
- Migration phải chạy được trên DB đang có dữ liệu.
