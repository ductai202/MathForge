# Tiến độ

Cập nhật: 2026-12-18

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| Thiết kế | Spec, 33 màn giao diện (`docs/design/`) | Xong |
| P1 | Nền tảng và nhập đề | Xong code và test, chờ kiểm tay |
| P2 | Học sinh và làm bài (đăng ký bằng mã lớp, lớp, giao đề, làm bài, chấm, bảng điểm) | Xong code và test, đã chạy thử trên trình duyệt (viewport điện thoại) |
| **P3** | Khách và phễu tư vấn (link khách, danh sách khách, cài đặt CTA) | **Xong code và test, đã chạy thử trên trình duyệt (viewport 390×844)** |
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

## P3: chức năng đã có

**Link khách (giáo viên, `/teacher/guest-links`)**
- Tạo link cho một đề đã xuất bản: đặt tên link, loại **mời 1 người** (mã `m-` + 8 ký tự) hoặc **công khai** (slug của tên link + 4 ký tự, ví dụ `test-hsa-thang-12-x7k2`), hạn dùng, bật/tắt "Hiện đáp án sau khi nộp".
- Sao chép link, mã QR (thư viện `qrcode-generator` chỉ tải khi bấm), khoá link. Cột lượt mở, số khách, số bài nộp, trạng thái (đang mở, đã dùng, hết hạn, đã khoá).

**Khách (giao diện điện thoại, không cần tài khoản)**
- `/k/:code`: nhập họ tên, SĐT, lớp, trường; câu đồng ý liên hệ "Thông tin chỉ dùng để thầy … liên hệ tư vấn." được lưu nguyên văn kèm thời điểm. Tham số `?src=` (ví dụ `fb`) được lưu làm nguồn khách.
- `/k/:code/test`: cùng màn làm bài của học sinh (đồng hồ máy chủ, tự lưu, vào lại làm tiếp). Khách nhận diện bằng cookie `ttc_guest` (HttpOnly, DB chỉ lưu SHA-256); mất cookie thì nhập lại đúng SĐT để làm tiếp đúng lượt cũ, đồng hồ vẫn chạy.
- `/k/:code/result`: điểm, mức đánh giá (Giỏi/Khá/Trung bình/Cần cố gắng), điểm mạnh/cần cải thiện theo chuyên đề, xem đáp án nếu link cho phép, khung kêu gọi tư vấn (Zalo, Facebook) và nút "Gọi lại tư vấn cho tôi".
- Quy tắc "1 lần": link mời chỉ một người làm; link công khai mỗi SĐT (đã chuẩn hoá) một lượt, lần hai thấy màn "Bạn đã làm đề này rồi" với SĐT che (`0987 xxx 321`) và nút xem lại kết quả. Link hết hạn/bị khoá chỉ chặn lượt mới.

**Danh sách khách (`/teacher/guests`), Tổng quan, Cài đặt**
- Tìm theo tên hoặc SĐT, lọc theo link và trạng thái (Chưa liên hệ, Muốn tư vấn, Đã gọi · đăng ký lớp, Đã gọi · chưa chốt), đánh dấu đã gọi, xem bài làm. SĐT chỉ trả cho giáo viên sở hữu link.
- Tổng quan: thẻ "Khách mới 7 ngày", việc "Khách chưa được liên hệ", các link khách đang mở. Bài của khách không tính vào số bài nộp của học sinh.
- Cài đặt (`/teacher/settings`): tên hiển thị, logo, nội dung kêu gọi tư vấn (tiêu đề, nội dung, Zalo, Facebook), mặc định trộn câu/hiện đáp án sau hạn/tự duyệt học sinh đăng ký (dùng ở form giao đề và đăng ký).

**Máy chủ**
- Lượt làm của khách dùng lại toàn bộ máy móc P2 (assignment ẩn `audience = 'guests'`, `attempts.guest_id`), nên chấm, tự chốt, chấm lại chạy y như học sinh.
- Giới hạn tần suất: 30 mã link sai/15 phút/IP (quá thì mọi request `/public/k/*` nhận 429), 60 lần bắt đầu/giờ/IP, 10 lần gọi lại/giờ/IP.

## Kiểm thử

| Gói | Số test |
|---|---|
| `@ttc/core` | 86 |
| `@ttc/api` | 318 (gồm luồng end-to-end P1, P2 `e2e-p2` và luồng khách P3 `e2e-p3`) |
| `@ttc/web` | 317 (gồm test từng trang với API giả, tự lưu, đồng hồ, các màn khách) |
| `@ttc/cli` | 125 |
| **Tổng** | **846** |

P1, đã chạy thật trên máy: chuyển 21 đề mẫu (1.050 câu, đối chiếu đáp án với `dapan.tex`), đẩy cả 21 đề vào server local bằng `ttc push`, xem trước trên trình duyệt, sửa đáp án, xuất bản.

P2, đã chạy thử trên server local bằng trình duyệt: thầy giao đề 18 cho lớp `HSA-K25`; ở viewport điện thoại (375×812) học sinh `0900000001` đăng nhập, bắt đầu làm bài, chọn đáp án, tải lại trang giữa chừng (câu đã chọn còn nguyên, thay đổi chưa kịp gửi được gửi lại từ `localStorage`, đồng hồ chạy tiếp), chờ tự lưu, nộp bài và xem kết quả; thầy mở bảng điểm rồi bấm vào bài của em.

P3, đã chạy thử trên server local bằng trình duyệt (2026-12-18): thầy đặt thời gian 90 phút cho đề 18 (trước đó đề chưa có thời gian nên form tạo link báo "Đề chưa có thời gian làm bài"), tạo link công khai "Test HSA tháng 12", sao chép link và mở mã QR. Ở viewport 390×844, khách mở `/k/<mã>?src=fb`, nhập thông tin, bắt đầu, chọn 2 câu, tải lại trang (câu đã chọn còn, đồng hồ chạy tiếp); sau khi cookie bị thay (bắt đầu lại cùng SĐT từ nơi khác), trang báo "Trình duyệt này đã bắt đầu đề này rồi", nhập lại SĐT dạng `0900.000.201` thì làm tiếp đúng lượt cũ với câu đã chọn còn nguyên; nộp bài, trang kết quả có điểm, mức đánh giá, "Xem đáp án từng câu", khung tư vấn; bấm "Gọi lại tư vấn cho tôi" thì nút đổi thành "Đã gửi · thầy sẽ gọi lại sớm". Mở lại link: "Bạn đã làm đề này rồi" với `0900 xxx 201` và "Xem lại kết quả của tôi". Thầy thấy khách ở Danh sách khách với "Muốn tư vấn" và nguồn `fb`, đánh dấu "Đã gọi · đăng ký lớp"; Tổng quan có thẻ "Khách mới 7 ngày" và dòng link khách. Sửa tiêu đề kêu gọi ở Cài đặt rồi cho khách mới làm link mời: trang kết quả hiện tiêu đề mới.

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
- Thống kê theo chuyên đề ở màn lịch sử, thống kê từng câu ở bảng điểm, xuất Excel (kể cả "Xuất Excel" danh sách khách): để P4.
- **Khách (P3):**
  - Không có OTP: SĐT khách không được xác minh. Ai biết link và SĐT của một khách có thể nhập lại SĐT đó để làm tiếp lượt đang dở của khách (cookie cũ bị thay), hoặc xem lại kết quả của khách đó sau khi nộp. Lời gọi lại tư vấn không cookie cũng nhận diện bằng SĐT (luôn trả 204, không lộ SĐT nào đã làm).
  - Lượt mở của link đếm mỗi lần tải trang `/k/:code` khi chưa có lượt làm (tải lại trang cũng tính).
  - Tag chuyên đề ở phần điểm mạnh/cần cải thiện hiển thị nguyên văn như P2 (chưa có bảng tên chuyên đề đẹp); chỉ xét tag có từ 2 câu trở lên.
  - Phần điểm mạnh/cần cải thiện chỉ hiện khi đề có tag chuyên đề dùng cho từ 2 câu trở lên. Khi chạy thử với đề 18 phần này trống (không có tag nào đủ điều kiện), nên đề thật cần được gắn tag chuyên đề theo câu thì khách mới thấy nhận xét.
  - Nút "Sao chép" ở Link khách cần quyền clipboard của trình duyệt; không có quyền (ví dụ trang nhúng) thì báo "Không sao chép tự động được" và bôi đen link để sao chép tay.
  - Nhiều khách chung một IP (cả lớp làm test đầu vào) dùng chung hạn mức 60 lần bắt đầu/giờ.
