# Tiến độ

Cập nhật: 2026-12-16

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| Thiết kế | Spec, 33 màn giao diện (`docs/design/`) | Xong |
| **P1** | Nền tảng và nhập đề | **Xong code và test, chờ kiểm tay** |
| P2 | Học sinh và làm bài (đăng ký bằng mã lớp, lớp, giao đề, làm bài, chấm, bảng điểm) | Chưa làm |
| P3 | Khách và phễu tư vấn (link khách, danh sách khách, cài đặt CTA) | Chưa làm |
| P4 | Thống kê, ngân hàng câu hỏi, tài liệu | Chưa làm |

## P1: chức năng đã có

**Nhập đề (máy giáo viên)**
- `ttc convert`: chuyển project LaTeX `dethi` thành bundle `ttc-exam/v1` (exam.json và images/): câu trắc nghiệm, đúng/sai, trả lời ngắn, đoạn dẫn chung nhóm câu, bảng, ghép đáp án từ `dapan.tex`.
- Câu có đáp án lệch hoặc thiếu được gắn nhãn `can-kiem-tra` và in cảnh báo.
- `ttc push`: đẩy bundle lên site bằng khoá API, đề luôn vào nháp. Có `--replace`.
- Nhập qua web: tải file `.zip` chứa bundle.
- JSON Schema công khai để AI cục bộ sinh bundle: `GET /api/v1/format/schema`.

**Web giáo viên**
- Đăng nhập, đăng xuất, phiên 30 ngày.
- Danh sách đề: lọc theo trạng thái, tìm theo tên hoặc mã (không dấu), số câu cần kiểm tra.
- Xem trước đề: công thức KaTeX, hình, bảng, đoạn dẫn chung, đáp án; sửa nhanh đáp án từng câu; lọc câu cần kiểm tra.
- Xuất bản, gỡ xuất bản (chặn khi còn câu cần kiểm tra, có "Vẫn xuất bản"), xoá nháp, sửa thời gian mặc định.
- Nhập đề bằng zip, kiểm bundle ngay trên trình duyệt, báo lỗi theo từng đường dẫn.
- Quản lý khoá API: tạo (hiện một lần), thu hồi.

**Hạ tầng**
- API Hono trên Cloudflare Worker, DB Neon (Drizzle), ảnh trên R2, SPA là static assets của cùng Worker.
- Cron đánh thức DB 18h–23h giờ Việt Nam.
- CI (typecheck và test) và workflow deploy.

## Kiểm thử

| Gói | Số test |
|---|---|
| `@ttc/core` | 65 |
| `@ttc/api` | 128 (gồm luồng end-to-end của giáo viên) |
| `@ttc/web` | 109 (gồm test từng trang với API giả) |
| `@ttc/cli` | 125 |
| **Tổng** | **427** |

Đã chạy thật trên máy: chuyển 21 đề mẫu (1.050 câu, đối chiếu đáp án với `dapan.tex`), đẩy cả 21 đề vào server local bằng `ttc push`, xem trước trên trình duyệt, sửa đáp án, xuất bản.

## Giới hạn đã biết

- **Hình cắt từ sách (`\hinh`)**: cần `src/book.pdf` (chưa có trong bộ mẫu) và poppler. Thiếu thì chỉ có ảnh giữ chỗ. Hình tikz cần XeLaTeX. Hai phần này chỉ test bằng lệnh giả, chưa chạy thật vì máy dev không có XeLaTeX và poppler.
- **Chưa chạy thật** với Neon, R2 và `wrangler dev`/`deploy` (chỉ dry-run bundle: 245 KiB gzip, dưới giới hạn 3 MB). Test dùng PGlite và kho ảnh trong bộ nhớ.
- Đăng nhập dùng PBKDF2 100.000 vòng: có thể vượt 10 ms CPU của gói miễn phí (spec §11).
- Trong 21 đề mẫu có 1 câu bảng đáp án của sách bị lệch (đề 18, câu 5), được gắn nhãn để thầy kiểm.
- Ô "Ghi nhớ đăng nhập 30 ngày" ở màn đăng nhập chưa có tác dụng (phiên luôn 30 ngày).
- Các màn học sinh, khách và phần giáo viên của P2–P4 đã có thiết kế nhưng chưa có code.
