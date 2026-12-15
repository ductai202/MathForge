# Toán Thực Chiến (TTC): Tài liệu thiết kế

Ngày: 2026-12-16. Nguồn yêu cầu: file docx "cần liệt kê cho dev những chức năng, những roll..." của thầy Long TTC, cùng buổi brainstorm.

## 1. Mục đích và lý do

Thầy Long đang dạy Toán, chủ yếu luyện thi ĐGNL HSA và THPT. Thầy soạn đề bằng LaTeX theo gói tự viết `dethi`, và hiện đưa đề lên Azota. Thầy muốn **một hệ thống riêng, không phụ thuộc Azota** để:
- đăng đề và tài liệu cho học sinh luyện tập và kiểm tra;
- dùng đề test hoặc đề công khai để **thu hút khách thành học viên** (phễu khách → CTA đăng ký học);
- tự sở hữu đề, dữ liệu học sinh, danh sách khách và thương hiệu.

Về sau thầy muốn **AI chạy trên máy (local AI) tự đăng đề**, nên hệ thống phải có định dạng đề chuẩn và API được tài liệu hoá.

**Thành công nghĩa là:** thầy nhập 21 đề HSA có sẵn mà không phải gõ lại, học sinh làm bài mượt trên điện thoại, khách làm đề và để lại SĐT, và chi phí 0đ/tháng ở quy mô hiện tại.

## 2. Mục tiêu, không phải mục tiêu, phản mục tiêu

**Mục tiêu**
- 3 vai trò: `teacher`, `student`, khách (`guest`).
- Nhập đề từ LaTeX `dethi` (qua tool chạy trên máy giáo viên) và từ JSON chuẩn (qua web hoặc API cho AI).
- Hỗ trợ 3 loại câu: trắc nghiệm A–D, đúng/sai 4 ý, trả lời ngắn/điền số. Cả 3 loại được chấm tự động.
- 2 chế độ làm bài: **Ôn tập** (kiểm tra đáp án ngay, xem lời giải, đánh dấu câu khó) và **Kiểm tra** (tính giờ ở máy chủ, tự nộp khi hết giờ, trộn câu và trộn đáp án tuỳ đề).
- Link cho khách: **A** là mã mời dùng một lần, **B** là link công khai giới hạn 1 lần mỗi SĐT.
- Thống kê, xuất Excel/CSV, đăng tài liệu PDF.
- Thiết kế để mở rộng mà không phải viết lại.

**Không phải mục tiêu (bản 1)**: tự luận và chấm tay, vai trò trợ giảng, OTP qua SMS/Zalo, thanh toán, app di động gốc, video lưu trên hệ thống (video đặt trên YouTube ở chế độ không công khai, hệ thống chỉ lưu link).

**Phản mục tiêu** (hệ thống vẫn chạy nhưng coi như thất bại nếu):
- Học sinh mất bài vì rớt mạng hoặc tải lại trang.
- Đáp án sai do nhập tự động mà lọt tới học sinh mà không qua bước giáo viên duyệt.
- Giáo viên phải soạn đề lần thứ hai bằng định dạng khác.
- Chi phí vượt 200k/tháng ở quy mô hiện tại.
- Học sinh gian lận giờ thi bằng cách chỉnh đồng hồ máy.

## 3. Ràng buộc

- Ngân sách tối đa 200k/tháng, mục tiêu 0đ. Quy mô hiện tại: 15–20 người làm bài cùng lúc, khoảng 60 lượt làm bài/ngày, tổng dữ liệu khoảng ≤ 5 GB (phần lớn là PDF và ảnh).
- **Cloudflare Workers gói miễn phí:** 100.000 lượt gọi/ngày, **10 ms CPU mỗi lượt gọi**, mã nguồn ≤ 3 MB sau nén, không có API riêng của Node.
- **Neon gói miễn phí:** 1 GB, 100 CU-giờ/tháng, tự ngủ sau 5 phút không có truy cập (không tắt được).
- **R2 gói miễn phí:** 10 GB, không tính phí băng thông tải ra.
- Toàn bộ ngôn ngữ là **TypeScript** (đã chốt, không dùng C#).
- Giao diện tiếng Việt, ưu tiên điện thoại.

## 4. Các hướng đã cân nhắc

| Hướng | Đánh đổi | Kết quả |
|---|---|---|
| VPS 100–150k chạy tất cả, có cài XeLaTeX trên máy chủ | Nhập đề LaTeX ngay trên web; nhưng tốn tiền và phải tự bảo trì máy | Không chọn (thầy muốn 0đ) |
| **Hosting miễn phí (Workers + Neon + R2), LaTeX được chuyển trên máy giáo viên** | 0đ, không bị khởi động chậm ở tầng web; nhưng phải giữ CPU mỗi lượt gọi thấp và LaTeX không xử lý trên máy chủ | **Chọn** |
| Backend C# (ASP.NET) trên VPS, giao diện đặt trên Pages | Viết bằng ngôn ngữ quen tay; nhưng tốn 100–150k/tháng, còn gói miễn phí của PaaS thì ngủ 30–60 giây | Không chọn |
| Moodle và tuỳ biến thêm | Vẫn phải viết bộ nhập `dethi`, giao diện nặng, phễu khách phải tự làm | Loại |
| Next.js qua OpenNext trên Workers | Dễ vượt 3 MB và 10 ms CPU do render phía máy chủ | Thay bằng React SPA (Vite) và API Hono (quyết định của dev) |

## 5. Kiến trúc

```
[Máy giáo viên]  ttc CLI: dethi .tex → bundle (exam.json + ảnh webp)  ──push──┐
[AI local]       tự sinh exam.json theo JSON Schema                  ──push──┤
[Trình duyệt]    React SPA (Vite) ── fetch JSON ──► Cloudflare Worker (Hono) ◄┘
                                                    │  static assets (SPA)
                                                    ├─► Neon Postgres (Drizzle)
                                                    └─► R2 (ảnh, PDF) ◄─ CDN
                 Cron Trigger: đánh thức DB giờ cao điểm, trước giờ thi
```

- **Một Worker duy nhất**: phục vụ SPA dưới dạng static assets (không tính vào hạn mức lượt gọi) và API `/api/v1/*`.
- **Web không giữ trạng thái**: mọi trạng thái nằm trong Postgres. Muốn mở rộng thì đổi gói hoặc chuyển sang VPS hay container mà không phải sửa code nghiệp vụ, vì DB và kho file được truy cập qua interface.
- **Màn hình nặng chạy trên trình duyệt**: hiển thị KaTeX, giải nén file zip đề, tạo file Excel. API chỉ đọc, ghi và kiểm tra JSON.
- **Chuyển LaTeX ở máy giáo viên** (thầy đã cài sẵn XeLaTeX và poppler). Máy chủ không bao giờ chạy LaTeX.
- **Mã chấm điểm nằm ở `packages/core`**, dùng chung cho API, web và CLI.

## 6. Định dạng đề chuẩn `ttc-exam/v1`

Đây là hợp đồng duy nhất giữa mọi nguồn đề (CLI, AI, web) và hệ thống. JSON Schema được công bố tại `GET /api/v1/format/schema`.

```jsonc
{
  "format": "ttc-exam/v1",
  "exam": { "title": "Đề số 01 — HSA Toán", "code": "hsa21-de01", "durationMinutes": 75,
            "tags": ["hsa", "21-de-thuc-chien"], "description": "..." },
  "groups": [ { "id": "g1", "content": [ /* Block[] */ ] } ],   // đoạn dẫn chung nhiều câu
  "questions": [
    { "number": 3, "type": "mcq", "groupId": null,
      "content": [ { "type": "text", "text": "Cho $M\\left(\\dfrac{11}{2};\\dfrac12\\right)$ ..." } ],
      "choices": [ [Block...], [Block...], [Block...], [Block...] ],   // đúng 4 phương án
      "answer": "C",
      "solution": [ /* Block[] tuỳ chọn */ ], "videoUrl": null,
      "tags": ["hinh-hoc-oxy"], "level": "VD" },
    { "number": 9, "type": "true_false", "statements": [[...],[...],[...],[...]],
      "answer": [true, false, true, true] },
    { "number": 1, "type": "short_answer", "answer": "4/3", "accept": ["1,333"] }
  ]
}
```

**Block** (nội dung câu, phương án, lời giải, đoạn dẫn):
- `{type:"text", text}`: đoạn văn. `$...$` là công thức trong dòng, `$$...$$` là công thức riêng dòng, `**đậm**`, `*nghiêng*`, dòng trống tách đoạn. Công thức hiển thị bằng KaTeX, có thêm macro `\degree → ^\circ`.
- `{type:"image", src, alt?, widthPct?}`: `src` là `asset:<uuid>` khi đã trên hệ thống, hoặc đường dẫn tương đối `images/x.webp` khi còn trong bundle.
- `{type:"table", rows: Cell[][], headerRows?: number}` với `Cell = {text, colSpan?, rowSpan?}`.

**Quy tắc:**
- `number` là duy nhất trong một đề.
- `mcq.answer` thuộc `A|B|C|D`.
- `true_false.answer` là mảng đúng 4 giá trị boolean.
- `short_answer.answer` là chuỗi số theo §7, có thể kèm `accept[]` là các đáp án được chấp nhận thêm.
- Toàn bộ chữ được chuẩn hoá Unicode NFC khi nhập.

## 7. Chấm điểm

- **mcq** và **short_answer**: đúng được 1 điểm, sai hoặc bỏ trống được 0. Có thể chỉnh điểm từng câu bằng `points`.
- **true_false** theo thang của Bộ: đúng 1 ý được 0,1; đúng 2 ý được 0,25; đúng 3 ý được 0,5; đúng 4 ý được 1 (nhân với `points`). Thang này cấu hình được cho từng đề.
- **So khớp short_answer theo giá trị**: bỏ khoảng trắng; dấu `−` (U+2212) và `–` được coi là `-`; dấu thập phân là `,` hoặc `.`; nhận dạng phân số `a/b`. Hai giá trị bằng nhau nếu có cùng số hữu tỉ. Cách này áp dụng chung cho `answer` và từng phần tử trong `accept`. Đầu vào không phải số thì so chuỗi sau khi chuẩn hoá (chuyển chữ thường, bỏ khoảng trắng thừa).
- Tổng điểm là tổng thô. Đề có thể cấu hình `scale` (ví dụ quy về thang 10) để hiển thị.

## 8. Chức năng theo vai trò (toàn hệ thống)

**teacher**
- Đăng nhập. Tạo và quản lý khoá API.
- Nhập đề (từ bundle zip trên web, hoặc qua API/CLI). Đề nhập vào luôn ở trạng thái **nháp**, giáo viên xem trước rồi mới xuất bản.
- Sửa câu, đáp án, lời giải và nhãn.
- Ngân hàng câu hỏi: tìm câu theo nhãn, chuyên đề và mức độ.
- Lớp: tạo lớp, cấp tài khoản học sinh, đặt lại mật khẩu.
- Giao đề cho lớp hoặc từng học sinh, kèm cấu hình: chế độ, thời gian, hạn nộp, số lần làm, trộn câu, trộn đáp án, và thời điểm hiện lời giải (ngay khi làm, sau khi nộp, sau khi đóng đề, hoặc không bao giờ).
- Link khách loại A và B, xem danh sách khách.
- Bảng điểm, thống kê câu và chuyên đề sai nhiều, xuất Excel/CSV.
- Đăng tài liệu PDF cho lớp hoặc công khai.

**student**
- Đăng nhập bằng tài khoản giáo viên cấp (SĐT hoặc mã học sinh), đổi mật khẩu.
- Xem danh sách đề được giao, lọc theo chuyên đề, mức độ và trạng thái.
- Làm bài ở chế độ Ôn tập hoặc Kiểm tra.
- Xem lịch sử, điểm, thống kê đúng/sai theo chuyên đề, xem lại từng câu.
- Tải tài liệu.

**guest**
- Mở link, nhập Họ tên, SĐT, Lớp/Trường. Thông tin mã chiến dịch lấy từ `?src=`.
- Làm bài, xem điểm. Lời giải hiện theo cấu hình của link. Cuối trang có nút CTA (link Zalo hoặc form tư vấn, do giáo viên cấu hình).
- **Quy tắc "1 lần" (đã chốt A+B)**:
  - Loại A: mã mời hết hiệu lực khi lượt làm đầu tiên được nộp hoặc hết giờ.
  - Loại B: mỗi cặp (link, SĐT đã chuẩn hoá) chỉ có 1 lượt làm. Trình duyệt lưu cookie hoặc localStorage để cảnh báo trước khi bắt đầu.
  - Cả hai loại đều có trường hợp vào lại giữa chừng: tiếp tục đúng lượt cũ, đồng hồ vẫn chạy tiếp.

**Tự lưu khi làm bài**: lưu khi học sinh chọn hoặc đổi đáp án (debounce 1,5 giây, gộp nhiều câu vào một lượt gọi), đồng thời lưu sẵn vào localStorage. Bài làm ghi đè lên bản cũ, không giữ lịch sử từng lần bấm. Giờ hết hạn (`deadline_at`) do máy chủ quyết định. Nộp bài muộn hơn `deadline_at + 30 giây` thì máy chủ tự chốt bài.

## 9. Dữ liệu (Postgres, Drizzle)

Giai đoạn 1: `users`, `sessions`, `api_keys`, `assets`, `exams`, `question_groups`, `questions`.
Giai đoạn sau: `classes`, `class_members`, `assignments`, `attempts`, `attempt_answers`, `guest_links`, `guests`, `documents`.
File chỉ lưu trên R2. DB chỉ giữ khoá của file (`assets.r2_key`). Ảnh được khử trùng lặp theo sha256.

## 10. Bảo mật

- Mật khẩu băm bằng PBKDF2-SHA256 qua WebCrypto, 100.000 vòng (mức tối đa Workers cho phép).
- Phiên đăng nhập: token ngẫu nhiên 32 byte. DB chỉ lưu SHA-256 của token. Cookie `ttc_session` đặt HttpOnly, Secure, SameSite=Lax, hạn 30 ngày.
- Khoá API có dạng `ttc_` cộng 32 byte ngẫu nhiên (base64url). DB chỉ lưu hash. Khoá chỉ hiện ra một lần lúc tạo. Mỗi khoá thuộc về một giáo viên và thu hồi được.
- Đáp án và lời giải **không bao giờ** gửi tới trình duyệt học sinh trước thời điểm cấu hình cho phép. API phía học sinh có bộ chuyển đổi riêng, loại bỏ `answer` và `solution`.

## 11. Chi phí và hạ tầng (đã tính cho quy mô hiện tại)

- **Workers:** khoảng 12–15 nghìn lượt gọi/ngày (12–15% hạn mức).
- **Neon:** khoảng 60 CU-giờ/tháng, DB tăng khoảng 18 MB/tháng.
- **R2:** khoảng 0,5 GB lúc đầu.
- **Tổng: 0đ/tháng**, cộng tên miền khoảng 300k/năm. Lên gói Workers 5 USD khi gặp giới hạn 10 ms (rủi ro lớn nhất là bước băm mật khẩu khi đăng nhập) hoặc khi học sinh tăng gấp 5–7 lần.
- **Đánh thức DB**: Cron Trigger ping `select 1` mỗi 4 phút trong khung 18h–23h giờ Việt Nam (11–16 giờ UTC). Ở giai đoạn sau, hệ thống còn tự đánh thức DB 10 phút trước giờ mở đề thi. Không giữ DB thức 24/7, vì sẽ vượt hạn mức CU-giờ.

## 12. Lộ trình

| Giai đoạn | Nội dung | Kết quả dùng được |
|---|---|---|
| **P1: Nền tảng và nhập đề** | monorepo, `core` (định dạng, chấm điểm), CLI `dethi`→bundle, API (đăng nhập, khoá API, assets, import, đề), web giáo viên (đăng nhập, nhập đề, xem trước, xuất bản), triển khai lên hạ tầng thật | Thầy nhập 21 đề HSA lên site thật và xem trước được |
| P2: Học sinh và làm bài | lớp, tài khoản học sinh, giao đề, chế độ ôn tập và kiểm tra, tự lưu, chấm, lịch sử, xem lại bài | Lớp đầu tiên luyện đề trên hệ thống |
| P3: Khách và phễu | link A và B, form khách, CTA, danh sách khách, theo dõi `src` | Chạy đề quảng cáo và test đầu vào |
| P4: Thống kê và tài liệu | bảng điểm, thống kê câu và chuyên đề, xuất Excel, tài liệu PDF, ngân hàng câu hỏi lọc theo nhãn, đánh thức DB trước giờ thi | Đủ chức năng như file yêu cầu |
| Bản 2 | tự luận và chấm tay, trợ giảng, OTP, MCP server cho AI | — |

Mỗi giai đoạn có plan riêng trong `docs/superpowers/plans/`.

## 13. Những điểm còn mở hoặc để dev tự quyết

- **Cần file `src/book.pdf`** của bộ 21 đề. Lệnh `\hinh{trang}{trim}` cắt hình từ file này, và file không có trong bản zip mẫu. Nếu thiếu file, CLI vẫn chạy nhưng in cảnh báo và để ảnh giữ chỗ.
- **Bản quyền**: bộ 21 đề được dựng lại từ sách của tác giả khác. Thầy tự quyết có đăng công khai bộ này hay không.
- **Bảng phức tạp** (`\multicolumn`, `\cline`): CLI chuyển sang block `table`. Gặp bảng không hiểu được thì CLI render ra ảnh bằng XeLaTeX và in cảnh báo.
- Ngoài phần trên, các chi tiết giao diện là quyết định của dev, miễn bám theo các ràng buộc ở §3.
