# Tiến độ

Cập nhật: 2026-12-17

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| Thiết kế | Spec, 33 màn giao diện (`docs/design/`) | Xong |
| P1 | Nền tảng và nhập đề | Xong code và test, chờ kiểm tay |
| **P2** | Học sinh và làm bài (đăng ký bằng mã lớp, lớp, giao đề, làm bài, chấm, bảng điểm) | **Xong code và test, đã chạy thử trên trình duyệt (viewport điện thoại)** |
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

## P2: chức năng đã có

**Tài khoản học sinh**
- Học sinh tự đăng ký bằng mã lớp (`/register`), chờ thầy duyệt (`/pending`); đăng nhập bằng SĐT hoặc mã học sinh `TTC-xxxx`.
- Thầy cấp tài khoản từng em: mật khẩu tạm 8 ký tự, bắt đổi mật khẩu ở lần đăng nhập đầu (`/change-password`).
- Quên mật khẩu (`/forgot`) gửi yêu cầu cho thầy; thầy đặt lại và nhận mật khẩu tạm mới.
- SĐT chuẩn hoá về `0` + 9 chữ số (chấp nhận `+84`, `84`, dấu cách, chấm, gạch).

**Giáo viên**
- Tổng quan: số học sinh, bài nộp 7 ngày (so với tuần trước), điểm TB lớp tốt nhất, việc cần làm (chờ duyệt, yêu cầu đặt lại mật khẩu, đề có câu cần kiểm tra), bài giao đang mở.
- Lớp & học sinh: tạo lớp (mã lớp viết hoa), bật/tắt tự đăng ký, lưu trữ lớp, duyệt/từ chối/duyệt hết, cấp tài khoản, đặt lại mật khẩu, điểm TB thang 10 của lớp và từng em.
- Giao đề cho lớp và/hoặc từng em: chế độ Kiểm tra hoặc Ôn tập, thời gian, giờ mở, hạn nộp, số lượt, trộn câu (không tách nhóm có đoạn dẫn chung), trộn phương án A–D, thời điểm hiện đáp án (ngay khi nộp, sau hạn, không bao giờ).
- Bảng điểm theo bài giao: đã nộp/được giao, điểm TB, cao nhất, thời gian TB, lượt tốt nhất của từng em, đánh dấu bài tự nộp; bấm vào để xem bài làm.
- Sửa đáp án sau khi học sinh đã nộp thì các bài đã nộp được chấm lại; chặn gỡ xuất bản hoặc xoá đề đã giao.

**Học sinh (giao diện điện thoại)**
- Trang chủ: đề được giao, lọc chưa làm / đã xong / theo chuyên đề; chi tiết đề trước khi làm.
- Làm bài kiểm tra: đồng hồ theo giờ máy chủ (bù lệch đồng hồ máy), tự lưu (debounce 1,5 giây, gộp nhiều câu một lượt), thay đổi chưa gửi giữ ở `localStorage` và gửi lại khi tải lại trang hoặc có mạng, đánh dấu câu, bảng danh sách câu, cảnh báo câu chưa làm, tự nộp khi hết giờ.
- Ôn tập: kiểm tra đáp án từng câu, xem lời giải và video.
- Kết quả và xem lại từng câu theo cấu hình hiện đáp án; lịch sử bài đã nộp (`/history`); tài khoản và đổi mật khẩu (`/me`).

**Máy chủ**
- `deadline_at = min(bắt đầu + thời gian, hạn nộp)`, nhận lưu/nộp tới `deadline_at + 30 giây`; bài quá hạn được chốt lười (`auto_submitted`) ở mọi lượt đọc/ghi chạm tới nó.
- Payload gửi học sinh không bao giờ chứa `answer`, `accept`, `solution`, `videoUrl` trước thời điểm cho phép (một bộ chuyển đổi duy nhất, test duyệt đệ quy JSON).

## Kiểm thử

| Gói | Số test |
|---|---|
| `@ttc/core` | 75 |
| `@ttc/api` | 205 (gồm luồng end-to-end của giáo viên P1 và luồng P2 `e2e-p2`) |
| `@ttc/web` | 228 (gồm test từng trang với API giả, tự lưu, đồng hồ) |
| `@ttc/cli` | 125 |
| **Tổng** | **633** |

P1, đã chạy thật trên máy: chuyển 21 đề mẫu (1.050 câu, đối chiếu đáp án với `dapan.tex`), đẩy cả 21 đề vào server local bằng `ttc push`, xem trước trên trình duyệt, sửa đáp án, xuất bản.

P2, đã chạy thử trên server local bằng trình duyệt: thầy giao đề 18 cho lớp `HSA-K25`; ở viewport điện thoại (375×812) học sinh `0900000001` đăng nhập, bắt đầu làm bài, chọn đáp án, tải lại trang giữa chừng (câu đã chọn còn nguyên, thay đổi chưa kịp gửi được gửi lại từ `localStorage`, đồng hồ chạy tiếp), chờ tự lưu, nộp bài và xem kết quả; thầy mở bảng điểm rồi bấm vào bài của em.

## Giới hạn đã biết

- **Hình cắt từ sách (`\hinh`)**: cần `src/book.pdf` (chưa có trong bộ mẫu) và poppler. Thiếu thì chỉ có ảnh giữ chỗ. Hình tikz cần XeLaTeX. Hai phần này chỉ test bằng lệnh giả, chưa chạy thật vì máy dev không có XeLaTeX và poppler.
- **Chưa chạy thật** với Neon, R2 và `wrangler dev`/`deploy` (chỉ dry-run bundle: 245 KiB gzip, dưới giới hạn 3 MB). Test dùng PGlite và kho ảnh trong bộ nhớ.
- Đăng nhập dùng PBKDF2 100.000 vòng: có thể vượt 10 ms CPU của gói miễn phí (spec §11).
- Trong 21 đề mẫu có 1 câu bảng đáp án của sách bị lệch (đề 18, câu 5), được gắn nhãn để thầy kiểm.
- Ô "Ghi nhớ đăng nhập 30 ngày" ở màn đăng nhập chưa có tác dụng (phiên luôn 30 ngày).
- **Đổi mật khẩu chạy PBKDF2 hai lần** (kiểm mật khẩu cũ rồi băm mật khẩu mới) khi không phải lần đổi bắt buộc, nên có thể vượt 10 ms CPU của gói Workers miễn phí. Các endpoint khác băm nhiều nhất một lần.
- **Giới hạn tần suất** (bảng `auth_throttle`, `apps/api/src/auth/throttle.ts`, cộng nguyên tử bằng `INSERT .. ON CONFLICT`): đăng nhập sai 5 lần/15 phút theo định danh (tên đăng nhập, số điện thoại hoặc mã TTC) và 30 lần/15 phút theo IP; đăng ký 10 lần/giờ/IP; quên mật khẩu 5 lần/giờ/IP và 3 lần/giờ/số điện thoại; đổi mật khẩu sai 5 lần/15 phút/người dùng. Vượt thì trả 429 `too_many_attempts` kèm `Retry-After`, kiểm trước khi băm PBKDF2. Đăng nhập đúng không tính và xoá bộ đếm của định danh đó. Khoá chỉ chứa SHA-256 (không lưu số điện thoại hay IP thô); hết cửa sổ là tự mở, không khoá tài khoản vĩnh viễn. Giới hạn: IP lấy từ `cf-connecting-ip` (rồi `x-forwarded-for`); kẻ xấu cố ý nhập sai 5 lần có thể chặn một học sinh trong tối đa 15 phút; kiểm rồi mới cộng nên một loạt request đồng thời có thể vượt hạn mức vài lần. Hàng cũ hơn 1 ngày được dọn ngẫu nhiên (~1% request).
- Form giao đề ghép "học sinh đã nằm trong lớp được chọn" **theo tên lớp** (danh sách tìm học sinh trả tên lớp, không trả id lớp), nên hai lớp trùng tên có thể làm tóm tắt số học sinh sai lệch. Máy chủ vẫn giao đúng theo id.
- Tự lưu: lỗi mạng hoặc 5xx thì giữ thay đổi và thử lại sau 5 giây (và khi có mạng lại, khi tải lại trang). Lỗi 400 với cả lô thì gửi lại từng câu và chỉ bỏ câu bị máy chủ từ chối thật sự; câu bị 400 bị bỏ, không thử lại. 409 `attempt_closed` thì chuyển sang trang kết quả.
- Tải lại trang giữa bài thì quay về câu 1 (câu đã chọn vẫn còn, chỉ vị trí đang xem không được nhớ).
- Ở màn rộng 375 px, hàng lọc ở trang chủ học sinh xuống dòng ô "Chuyên đề" (ô chọn native rộng hơn nút trong design).
- Thống kê theo chuyên đề ở màn lịch sử, thống kê từng câu ở bảng điểm, xuất Excel: để P4. Màn khách: P3.
