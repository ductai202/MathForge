# Tiến độ

Cập nhật: 2026-12-19

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| Thiết kế | Spec, 33 màn giao diện (`docs/design/`) | Xong |
| P1 | Nền tảng và nhập đề | Xong code và test, chờ kiểm tay |
| P2 | Học sinh và làm bài (đăng ký bằng mã lớp, lớp, giao đề, làm bài, chấm, bảng điểm) | Xong code và test, đã chạy thử trên trình duyệt (viewport điện thoại) |
| P3 | Khách và phễu tư vấn (link khách, danh sách khách, cài đặt CTA) | Xong code và test, đã chạy thử trên trình duyệt (viewport 390×844) |
| **P4** | Thống kê, xuất Excel, nhập danh sách, tài liệu PDF/video, ngân hàng câu hỏi, đánh thức DB theo lịch | **Xong code và test, đã chạy thử trên trình duyệt (giáo viên desktop, học sinh 390×844); chờ rà soát cuối và chạy thật trên Worker** |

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
- CI (typecheck, test, build web) và workflow deploy **chạy tay** (`workflow_dispatch`, chỉ từ `main`); push hoặc merge không tự deploy.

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

## P4: chức năng đã có

**Thống kê**
- Thống kê từng câu của một bài giao (`GET /assignments/:id/question-stats`): số bài được tính (mỗi em một bài điểm cao nhất), % đúng, bỏ trống, phân bố A–D, số lần sai từng ý đúng/sai, 3 câu trả lời ngắn sai nhiều nhất, câu chữ "đa số chọn B" / "ý c sai nhiều" / "nhiều em ghi 12". Bảng điểm có khối "Câu sai nhiều nhất"; "Xem thống kê từng câu ›" mở màn xem trước đề kèm dòng thống kê dưới mỗi câu.
- Thống kê học sinh (`GET /me/stats`, giáo viên: `GET /students/:id/stats` và màn `/teacher/students/:id`): điểm TB bài kiểm tra /10, số bài đã làm, chênh lệch 30 ngày, biểu đồ 6 bài kiểm tra gần nhất, % đúng theo chuyên đề, "Cần ôn thêm" (≥ 5 lượt câu và < 70%), số câu đã đánh dấu. Nhãn chuyên đề gộp theo `tagKey` (NFC, bỏ khoảng trắng thừa, chữ thường); `can-kiem-tra` không bao giờ là chuyên đề.
- Bài của khách (P3) không tính vào mọi số liệu trên và vào "% làm đúng" của ngân hàng.

**Xuất file (Excel `.xlsx` là nút chính, CSV là lựa chọn phụ)**
- Bảng điểm (`/assignments/:id/export`): sheet "Bảng điểm" (điểm từng câu) và "Thống kê câu". Danh sách lớp (`/classes/:id/export`). Danh sách khách (`/teacher/guests/export`, theo bộ lọc đang chọn).
- Bộ ghi `.xlsx` tự viết ở `@ttc/core` (zip STORE, chuỗi `inlineStr`, không bao giờ ghi công thức). SĐT và mã học sinh luôn là chuỗi (giữ số 0). CSV UTF-8 có BOM, CRLF, chống chèn công thức (`'` trước ô bắt đầu bằng `= + - @`). Giờ theo Asia/Ho_Chi_Minh, tên file ASCII.

**Nhập danh sách học sinh từ Excel/CSV (chi tiết lớp)**
- Trình duyệt đọc file (≤ 300 dòng, ≤ 2 MB), máy chủ chỉ kiểm tra (`POST /classes/:id/students/import-check`, 2 truy vấn, không băm mật khẩu): hợp lệ, đã trong lớp, SĐT trùng trong file, SĐT đã có tài khoản, thiếu tên. Tài khoản được tạo từng em bằng `POST /classes/:id/students` của P2, rồi tải file tài khoản (mật khẩu tạm chỉ hiện một lần).

**Tài liệu**
- Giáo viên (`/teacher/docs`, tab "Tài liệu của lớp"): đăng PDF (≤ 50 MB, stream thẳng vào R2, kiểm `%PDF-`, `Content-Length`, hạn mức 95% của 10 GB tính cả ảnh) hoặc link YouTube; nhóm "Lý thuyết / Đề + đáp án / Công thức / Khác"; người xem: một lớp, mọi học sinh, hoặc công khai (cả khách, không cần đăng nhập); sửa, thay file, xoá, lượt tải.
- Học sinh (tab "Tài liệu", `/docs`): tìm, lọc theo nhóm, mở PDF trong tab mới. Tải về luôn đi qua Worker có kiểm quyền (không có URL bucket công khai); không có quyền thì 404.

**Ngân hàng câu hỏi (`/teacher/bank`)**
- Tìm theo chữ không dấu (cột `questions.search_text`), lọc chuyên đề (gộp các cách viết), mức độ, loại câu; % làm đúng tính trên bài giao của chính giáo viên. Chọn câu → "Tạo đề từ câu đã chọn" tạo một đề **nháp** rồi mở màn xem trước để xuất bản.

**Đánh thức DB**
- Lịch mở đề ghi ở R2 `system/wake-schedule.json` mỗi khi tạo/sửa/xoá bài giao. Cron `*/4` chỉ đọc R2; ping DB trong 18h–23h giờ VN hoặc trong `[opensAt − 10 phút, opensAt + 2 phút]`.

## Kiểm thử

| Gói | Số test |
|---|---|
| `@ttc/core` | 131 |
| `@ttc/api` | 533 (gồm luồng end-to-end P1, P2 `e2e-p2`, khách P3 `e2e-p3` và P4 `e2e-p4`) |
| `@ttc/web` | 459 (gồm test từng trang với API giả, tự lưu, đồng hồ, các màn khách, tài liệu, ngân hàng, nhập danh sách, thống kê) |
| `@ttc/cli` | 125 |
| **Tổng** | **1.248** |

P1, đã chạy thật trên máy: chuyển 21 đề mẫu (1.050 câu, đối chiếu đáp án với `dapan.tex`), đẩy cả 21 đề vào server local bằng `ttc push`, xem trước trên trình duyệt, sửa đáp án, xuất bản.

P2, đã chạy thử trên server local bằng trình duyệt: thầy giao đề 18 cho lớp `HSA-K25`; ở viewport điện thoại (375×812) học sinh `0900000001` đăng nhập, bắt đầu làm bài, chọn đáp án, tải lại trang giữa chừng (câu đã chọn còn nguyên, thay đổi chưa kịp gửi được gửi lại từ `localStorage`, đồng hồ chạy tiếp), chờ tự lưu, nộp bài và xem kết quả; thầy mở bảng điểm rồi bấm vào bài của em.

P3, đã chạy thử trên server local bằng trình duyệt (2026-12-18): thầy đặt thời gian 90 phút cho đề 18 (trước đó đề chưa có thời gian nên form tạo link báo "Đề chưa có thời gian làm bài"), tạo link công khai "Test HSA tháng 12", sao chép link và mở mã QR. Ở viewport 390×844, khách mở `/k/<mã>?src=fb`, nhập thông tin, bắt đầu, chọn 2 câu, tải lại trang (câu đã chọn còn, đồng hồ chạy tiếp); sau khi cookie bị thay (bắt đầu lại cùng SĐT từ nơi khác), trang báo "Trình duyệt này đã bắt đầu đề này rồi", nhập lại SĐT dạng `0900.000.201` thì làm tiếp đúng lượt cũ với câu đã chọn còn nguyên; nộp bài, trang kết quả có điểm, mức đánh giá, "Xem đáp án từng câu", khung tư vấn; bấm "Gọi lại tư vấn cho tôi" thì nút đổi thành "Đã gửi · thầy sẽ gọi lại sớm". Mở lại link: "Bạn đã làm đề này rồi" với `0900 xxx 201` và "Xem lại kết quả của tôi". Thầy thấy khách ở Danh sách khách với "Muốn tư vấn" và nguồn `fb`, đánh dấu "Đã gọi · đăng ký lớp"; Tổng quan có thẻ "Khách mới 7 ngày" và dòng link khách. Sửa tiêu đề kêu gọi ở Cài đặt rồi cho khách mới làm link mời: trang kết quả hiện tiêu đề mới.

P4, đã chạy thử trên server local bằng trình duyệt (2026-12-18, DB PGlite tạm, dữ liệu demo bịa): thầy đăng PDF 4,8 MB cho lớp `HSA-K25`, đổi nhóm sang "Đề + đáp án", xoá một tài liệu (có hộp xác nhận); Bảng điểm hiện "Câu sai nhiều nhất" (câu 4: 67% sai…); file `.xlsx` (mở lại bằng script: zip `PK`, đủ hai sheet, tên file `bang-diem-<mã>-<yyyymmdd>.xlsx`) và CSV (BOM, CRLF, chữ tiếng Việt đúng), danh sách lớp có SĐT dạng `0900 000 001`; "Xem thống kê từng câu ›" hiện dòng thống kê dưới mỗi câu. Nhập file `.xlsx` 5 dòng (1 SĐT đã trong lớp, 1 SĐT bị Excel làm mất số 0) → "4 hợp lệ · 1 đã trong lớp" → tạo 4 tài khoản, đăng nhập thử một tài khoản mới (bị buộc đổi mật khẩu). Ngân hàng: lọc 2 chuyên đề + mức NB/TH → 3 câu, chọn 3 câu, tạo đề nháp, xem trước, xuất bản. Ở viewport 390×844, học sinh `0900000001` mở tab "Tài liệu", tìm "logarit", mở PDF (hiển thị inline); làm đề vừa ghép rồi mở "Kết quả": 3 ô số (6,7 · 3 · +2,5), biểu đồ 3 cột, "Cần ôn thêm" (Hàm số 40%, Mũ – logarit 67%) — các số khớp tính tay. Chưa mở file bằng Excel/LibreOffice/Google Sheets thật (môi trường chạy thử không có), chưa bấm "Tải danh sách tài khoản" (tải xuống đĩa).

## Giới hạn đã biết

- **Hình cắt từ sách (`\hinh`)**: cần `src/book.pdf` (chưa có trong bộ mẫu) và poppler. Thiếu thì chỉ có ảnh giữ chỗ. Hình tikz cần XeLaTeX. Hai phần này chỉ test bằng lệnh giả, chưa chạy thật vì máy dev không có XeLaTeX và poppler.
- **Đã deploy lần đầu** (20/12/2026) lên Cloudflare Workers, R2 và Neon; mới kiểm nhanh trang chủ, đăng nhập sai và tải công cụ. Chưa đo CPU và chưa thử đủ các luồng trên bản thật. Test tự động vẫn dùng PGlite và kho ảnh trong bộ nhớ.
- Đăng nhập dùng PBKDF2 100.000 vòng: có thể vượt 10 ms CPU của gói miễn phí (spec §11).
- Trong 21 đề mẫu có 1 câu bảng đáp án của sách bị lệch (đề 18, câu 5), được gắn nhãn để thầy kiểm.
- Ô "Ghi nhớ đăng nhập 30 ngày" ở màn đăng nhập chưa có tác dụng (phiên luôn 30 ngày).
- **Đổi mật khẩu chạy PBKDF2 hai lần** (kiểm mật khẩu cũ rồi băm mật khẩu mới) khi không phải lần đổi bắt buộc, nên có thể vượt 10 ms CPU của gói Workers miễn phí. Các endpoint khác băm nhiều nhất một lần.
- **Giới hạn tần suất** (bảng `auth_throttle`, `apps/api/src/auth/throttle.ts`, cộng nguyên tử bằng `INSERT .. ON CONFLICT`): đăng nhập sai 5 lần/15 phút theo cặp (định danh, IP) (định danh là tên đăng nhập, số điện thoại hoặc mã TTC), thêm trần 100 lần/15 phút theo định danh trên mọi IP, và 30 lần/15 phút theo IP; tra mã lớp công khai 60 lần/15 phút/IP; `start` link khách 5 lần/giờ cho mỗi (link, SĐT); đăng ký 10 lần/giờ/IP; quên mật khẩu 5 lần/giờ/IP và 3 lần/giờ/số điện thoại; đổi mật khẩu sai 5 lần/15 phút/người dùng. Vượt thì trả 429 `too_many_attempts` kèm `Retry-After`, giữ chỗ (cộng nguyên tử) trước khi băm PBKDF2 nên một loạt request song song không vượt được hạn mức. Đăng nhập đúng trả lại lượt đã giữ và xoá bộ đếm (định danh, IP). Khoá chỉ chứa SHA-256 (không lưu số điện thoại hay IP thô); hết cửa sổ là tự mở, không khoá tài khoản vĩnh viễn. Giới hạn: IP lấy từ `cf-connecting-ip` (rồi `x-forwarded-for`); người lạ nhập sai chỉ khoá được cặp (định danh, IP) của chính họ, không khoá được chủ tài khoản ở IP khác (trần theo định danh 100 lần/15 phút vẫn chặn dò phân tán). Đếm lỗi dò mã link khách (`guestMiss`) vẫn chỉ tính lần sai nên một loạt request song song chứa mã đúng không bị chặn, các lần sai thì tối đa 30. Hàng cũ hơn 1 ngày được dọn ngẫu nhiên (~1% request).
- Form giao đề ghép "học sinh đã nằm trong lớp được chọn" **theo tên lớp** (danh sách tìm học sinh trả tên lớp, không trả id lớp), nên hai lớp trùng tên có thể làm tóm tắt số học sinh sai lệch. Máy chủ vẫn giao đúng theo id.
- Tự lưu: lỗi mạng hoặc 5xx thì giữ thay đổi và thử lại sau 5 giây (và khi có mạng lại, khi tải lại trang). Lỗi 400 với cả lô thì gửi lại từng câu và chỉ bỏ câu bị máy chủ từ chối thật sự; câu bị 400 bị bỏ, không thử lại. 409 `attempt_closed` thì chuyển sang trang kết quả.
- Tải lại trang giữa bài thì quay về câu 1 (câu đã chọn vẫn còn, chỉ vị trí đang xem không được nhớ).
- Ở màn rộng 375 px, hàng lọc ở trang chủ học sinh xuống dòng ô "Chuyên đề" (ô chọn native rộng hơn nút trong design).
- **Khách (P3):**
  - Không có OTP: SĐT khách không được xác minh. Ai biết link và SĐT của một khách có thể nhập lại SĐT đó để làm tiếp lượt đang dở của khách (cookie cũ bị thay), hoặc xem lại kết quả của khách đó sau khi nộp. Lời gọi lại tư vấn không cookie cũng nhận diện bằng SĐT (luôn trả 204, không lộ SĐT nào đã làm).
  - Lượt mở của link đếm mỗi lần tải trang `/k/:code` khi chưa có lượt làm (tải lại trang cũng tính).
  - Tag chuyên đề ở phần điểm mạnh/cần cải thiện hiển thị nguyên văn như P2 (chưa có bảng tên chuyên đề đẹp); chỉ xét tag có từ 2 câu trở lên.
  - Phần điểm mạnh/cần cải thiện chỉ hiện khi đề có tag chuyên đề dùng cho từ 2 câu trở lên. Khi chạy thử với đề 18 phần này trống (không có tag nào đủ điều kiện), nên đề thật cần được gắn tag chuyên đề theo câu thì khách mới thấy nhận xét.
  - Nút "Sao chép" ở Link khách cần quyền clipboard của trình duyệt; không có quyền (ví dụ trang nhúng) thì báo "Không sao chép tự động được" và bôi đen link để sao chép tay.
  - Nhiều khách chung một IP (cả lớp làm test đầu vào) dùng chung hạn mức 60 lần bắt đầu/giờ.
- **P4 (theo thiết kế):**
  - Tải PDF không hỗ trợ `Range` (không tua/tải tiếp giữa chừng); trình duyệt tải trọn file.
  - File `.xlsx` không nén (zip STORE): 300 dòng × 60 cột khoảng 150 KB.
  - CSV dùng dấu `,`: mở bằng Excel locale Việt Nam sẽ dồn vào một cột. Dùng nút "Xuất Excel"; CSV dành cho Google Sheets.
  - Ngân hàng câu hỏi là kho chung giữa các giáo viên (`bankScope()`), chỉ "% làm đúng" là riêng từng giáo viên. Tìm theo chữ quét tuần tự bảng `questions`; xem lại khi quá 20 nghìn câu.
  - "Điểm TB" ở bảng lớp (mọi bài nộp, mọi chế độ) khác "Điểm TB kiểm tra /10" ở màn học sinh (chỉ bài kiểm tra, mỗi bài giao một bài tốt nhất).
  - Nhập file chuẩn hoá chữ về NFC, nên hai cách viết khác nhau chỉ ở dạng Unicode (NFD/NFC) trở thành một; cách viết khác khoảng trắng/hoa thường vẫn là biến thể riêng và được gộp khi thống kê, lọc.
  - Bundle Worker 293 KiB gzip, sát ngưỡng theo dõi 300 KiB của plan (giới hạn cứng 3 MB).
- **P4 (chưa đo / còn phải làm):**
  - CPU của upload PDF 50 MB trên Worker thật chưa đo: đường upload có các bước JS (đọc 5 byte đầu, `TransformStream` kiểm độ dài, `FixedLengthStream`); cần đo trên Worker đã deploy (runbook mục D).
  - Route xuất bảng điểm đọc mọi `attempt_answers` (kể cả cột `response`) của các bài được tính; chưa đo với 300 em × 60 câu trên Worker.
  - Tải về bằng `HEAD` cũng tăng lượt tải; `PUT`/`DELETE` đồng thời trên cùng tài liệu có thể để lại blob mồ côi; tiêu đề tài liệu chưa lọc ký tự điều khiển; video lưu link nguyên văn (chưa chuẩn hoá `url.href`).
  - Đếm facet ngân hàng: một câu có 2 cách viết cùng chuyên đề bị đếm 2 lần; tham số `tags` tách bằng dấu phẩy nên nhãn chứa dấu phẩy không lọc được; `questionSearchText` còn để lọt tên lệnh LaTeX (`frac`, `text`, `left`…) vào chữ tìm kiếm.
  - Màn ngân hàng: nhãn `?tag=` không còn tồn tại thì bộ lọc ẩn và không gỡ được; facets lỗi khi URL có `tag` thì danh sách đứng ở "Đang tải…" không có nút thử lại.
  - Lịch đánh thức: ghi đè theo kiểu "người ghi sau thắng"; ngay sau lần deploy đầu, R2 chưa có lịch cho tới lượt cron buổi tối hoặc lần tạo bài giao đầu tiên.
  - Bước `backfill:search` trong `deploy.yml` lỗi thì chặn deploy (chạy lại được, idempotent).
  - Trang chủ học sinh lọc `?tag=` (từ "Cần ôn thêm") đã theo chuyên đề cấp câu; danh sách "Chuyên đề" ở trang chủ vẫn lẫn nhãn cấp đề (ví dụ `demo`).

## Rà soát toàn hệ thống (P2–P4) và việc còn lại

Sau khi xong P4, ba nhóm reviewer độc lập (bảo mật, tính đúng đắn kèm chạy thật trên Postgres 16 bằng Docker, giao diện/luồng) đã rà cả nhánh, rồi hai đợt sửa và một lượt rà lại. Báo cáo gốc nằm ở `.superpowers/sdd/` (không commit). Đã sửa:

- Bảo mật: chặn CSRF (kiểm tra `Sec-Fetch-Site`/`Origin`, bắt buộc `application/json`), giới hạn kích thước body, tiêu đề chống nhúng khung (`apps/web/public/_headers`), khoá đăng nhập theo cặp (định danh, IP) cộng trần toàn cục, giới hạn tra mã lớp và `start` theo (link, SĐT), kiểm tra `videoUrl` https, làm sạch tên (ký tự điều khiển, bidi), 409 `exam_answers_exposed` khi cùng một đề vừa là bài kiểm tra vừa có link khách/luyện tập (có hộp thoại xác nhận, gửi lại với `force`).
- Đúng đắn: giữ chỗ trước khi băm (hết lỗ hổng gửi song song vượt hạn mức), token khách không bị xoay mất khi bấm đúp, `finalizeExpired` có trần theo lượt (báo cáo của một bài giao vẫn chốt hết), lỗi dữ liệu Postgres (NUL, số/ngày ngoài khoảng) trả 400 thay vì 500, migration `0006_guest_prev_token`.
- Giao diện: bài giao không giới hạn lượt hiện kết quả tốt nhất và nút làm lại, trang chi tiết bài giao tôn trọng trạng thái, tách mã theo route (gói chính 1008 kB → 500 kB, gzip 299 → 155 kB), font KaTeX không còn trắng khi tải, thống kê chuyên đề cho học sinh, màn lỗi khi tải lại sau lần triển khai mới.

### Chưa làm / giới hạn đã biết

- Giáo viên sửa được trên web (nút **Sửa câu** ở màn xem trước): đề bài, phương án, ý, hình, bảng và bảng biến thiên, lời giải, nhãn, mức độ, đáp án. **Chưa sửa được:** đoạn dẫn chung, link video, thêm/bớt câu hoặc phương án.
- Phiên bản câu hỏi (R5): đoạn dẫn chung chưa có phiên bản; thống kê từng câu gộp theo chữ A–D của mọi phiên bản.
- Chưa đo CPU Worker thật cho tải PDF 50 MB và xuất bảng điểm lớn (đã tối ưu theo lý thuyết, xem runbook).
- Chưa thử migration trên Neon thật; đã áp 0000–0006 sạch trên Postgres 16 và khớp `schema.ts`.
- Chưa có OTP cho link khách: ai biết số điện thoại và link thì tiếp quản được lượt làm (quyết định thiết kế, xem phần khách).
- Link khách dùng một lần đã dùng vẫn có thể kích hoạt hộp thoại cảnh báo lộ đáp án (cần join đếm bài nộp).
- Cờ tải lại khi lỗi gói trang chỉ chạy một lần mỗi phiên trình duyệt.
- Các lỗi nhỏ còn lại ghi trong các báo cáo rà soát (header bảo mật nâng cao/CSP script, giữ/xoá dữ liệu khách, mật khẩu demo của dev-server khi mở ra LAN, v.v.).
- Cấu hình cloud (secrets, R2, Neon, domain) và lần deploy đầu (bấm **Actions → deploy → Run workflow**; merge vào `main` không tự deploy hay migrate) để lại cho buổi làm cùng nhau. Hướng dẫn: [deploy.md](deploy.md).
- `ttc convert` không hiểu `\loigiai` (lời giải đứng sau câu bị chuyển thành đoạn dẫn của câu kế tiếp, **lộ cho học sinh**) và `\dapso` (đáp số bị chép vào đề bài); câu trắc nghiệm thiếu phương án bị thêm ô trống mà không gắn nhãn; TikZ không dùng được `\usetikzlibrary`/`pgfplots`; chưa chuyển thẳng được một file `.tex` lẻ. Xem [hướng dẫn nhập đề](huong-dan-nhap-de-bang-ai.md) mục 3.
- `ttc` chưa có lệnh `validate` riêng (chỉ kiểm khi `push`); `push` không đọc được `exam.json` có BOM; trường viết sai tên trong bundle bị bỏ qua mà không báo.
- Khi chạy dev: tuyệt đối không mở cùng một `.local/pgdata` từ hai tiến trình (PGlite sẽ hỏng dữ liệu); dùng `TTC_LOCAL_DIR` riêng cho mỗi lần thử.
