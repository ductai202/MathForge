# Runbook: chạy thử và triển khai

## A. Chạy thử trên máy (không cần tài khoản nào)

Yêu cầu: Node ≥ 22 và pnpm.

```powershell
pnpm install
pnpm --filter @ttc/web build
pnpm --filter @ttc/api dev
```

Mở http://localhost:8787 và đăng nhập `thaylong` / `ttc-demo-123` (đổi bằng biến môi trường `TTC_TEACHER_USER`, `TTC_TEACHER_PASSWORD`).

- Dữ liệu nằm ở thư mục `.local/` (DB nhúng PGlite và ảnh). Xoá thư mục này để về trạng thái trắng.
- Đổi thư mục dữ liệu bằng `TTC_LOCAL_DIR`, đổi cổng bằng `PORT`. Đặt `ZALO_URL` để hiện nút Zalo ở các màn học sinh và khách (thầy cũng nhập được link Zalo riêng ở **Cài đặt**).

### Tài khoản demo

Khi DB còn trống (lần chạy đầu, hoặc sau khi xoá `.local/`), server tự tạo:

| Vai trò | Đăng nhập | Mật khẩu | Ghi chú |
|---|---|---|---|
| Giáo viên | `thaylong` | `ttc-demo-123` | Tên hiển thị "Thầy Long" |
| Học sinh | `0900000001` hoặc `TTC-0001` | `ttc-demo-123` | "Học sinh Demo", không bắt đổi mật khẩu, đã ở lớp `HSA-K25` |

Kèm theo đó là phần kêu gọi tư vấn mặc định của thầy (tiêu đề "Tăng lên 40+ điểm trong 8 tuần?", Zalo lấy từ `ZALO_URL`), sửa được ở **Cài đặt**.

Lớp `HSA-K25` ("Luyện thi HSA K25") bật tự đăng ký, nên có thể thử luồng đăng ký ở `/register` với mã lớp này rồi duyệt ở **Lớp & học sinh**.

Ngoài ra, **mỗi lần khởi động**: nếu thầy demo đã có ít nhất một đề xuất bản (có thời gian làm) mà chưa có link khách nào, server tạo link công khai "Link demo" mã `demo-khach` (hết hạn sau 30 ngày) cho đề xuất bản mới nhất, kèm 2 khách demo (tên và SĐT bịa: "Khách Demo Một" `0900000101` đã nộp và muốn tư vấn, "Khách Demo Hai" `0900000102` đang làm), rồi in `http://localhost:8787/k/demo-khach`. Thầy đã có link khách thì bước này bỏ qua.

**Dữ liệu demo P4** (dữ liệu bịa, không đụng đề thật), cũng mỗi lần khởi động:
- Nếu thầy demo có lớp `HSA-K25`, chưa có đề mã `demo-p4-thong-ke` và **DB chưa có bài giao nào** (bài giao ẩn của link khách cũng tính, nên DB đã dùng thật thì không bao giờ bị chèn dữ liệu bịa): tạo đề "Đề demo thống kê (dữ liệu bịa)" (5 câu, 3 chuyên đề, đã xuất bản), thêm "Học sinh Demo Hai" `0900000002` và "Học sinh Demo Ba" `0900000003` (mật khẩu `ttc-demo-123`) vào lớp, hai bài giao đã đóng (40 và 10 ngày trước) kèm 6 bài nộp. Nhờ vậy Bảng điểm, "Câu sai nhiều nhất", thống kê từng câu, "Kết quả" của học sinh và "% làm đúng" ở ngân hàng có số liệu ngay.
- Nếu DB chưa có tài liệu nào: PDF 1 trang "Tổng hợp công thức mũ – logarit" (nhóm "Công thức", cho lớp `HSA-K25`; PDF sinh bằng code) và video công khai "Bài giảng: Thể tích khối chóp" (`https://youtu.be/demo`, 32 phút).
- Khi khởi động, server điền `questions.search_text` còn thiếu (giống bước `backfill:search` khi deploy).
- DB đang dùng thật (đã có bài nộp, đã có tài liệu) thì các bước này tự bỏ qua; chạy lại nhiều lần không tạo trùng.

> **Không bao giờ mở cùng một thư mục `.local/pgdata` từ hai tiến trình** (hai `pnpm --filter @ttc/api dev`, hoặc dev server cùng một script đọc DB). PGlite không có khoá liên tiến trình: DB sẽ hỏng (lần mở sau báo `Aborted`). Muốn chạy thêm một server để thử, đặt `TTC_LOCAL_DIR` sang thư mục tạm và `PORT` khác. Lỡ hỏng: dừng mọi tiến trình, sao lưu thư mục, khôi phục bằng `pg_resetwal -f` (Postgres 17 trong Docker) trên **bản sao**.

DB đã có dữ liệu từ trước thì server không seed lại tài khoản demo. Khi đó tạo lớp và học sinh bằng giao diện giáo viên: **Lớp & học sinh** → tạo lớp → **Cấp tài khoản**; học sinh đăng nhập bằng mật khẩu tạm rồi đổi mật khẩu.

### Thử luồng học sinh trên điện thoại (cùng mạng LAN)

1. Giáo viên: xuất bản một đề (đề phải có thời gian, hoặc nhập thời gian ở form giao đề), vào **Giao đề**, chọn lớp `HSA-K25`, bấm **Giao đề**.
2. Server dev nghe trên mọi địa chỉ của máy (Node `listen(port)` không chỉ định host), nên điện thoại cùng Wi-Fi mở được `http://<IP máy tính>:8787`. Xem IP bằng `ipconfig` (dòng IPv4 của card Wi-Fi/Ethernet).
3. Windows Firewall sẽ hỏi lần đầu Node mở cổng: chọn cho phép trên mạng **Private**. Nếu lỡ chặn, mở cổng bằng PowerShell quyền admin (xoá rule khi thử xong):
   ```powershell
   New-NetFirewallRule -DisplayName "TTC dev 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Private
   Remove-NetFirewallRule -DisplayName "TTC dev 8787"
   ```
   Mạng Wi-Fi phải được đặt là Private; mạng Public chặn kết nối vào.
4. Cookie phiên ở Worker thật có cờ `Secure`; riêng server dev bỏ cờ này (nó chỉ chạy HTTP), nên đăng nhập qua `http://<IP LAN>:8787` vẫn giữ được phiên. Đừng đưa server dev ra Internet.
5. Trên điện thoại: đăng nhập `0900000001` / `ttc-demo-123` → bấm đề → **Bắt đầu làm bài** → chọn đáp án → tải lại trang (câu đã chọn còn nguyên, đồng hồ chạy tiếp) → **Nộp bài** ở bảng danh sách câu → xem kết quả.
6. Giáo viên: **Bảng điểm** → chọn bài giao → bấm tên học sinh để xem bài làm.
### Thử luồng khách trên điện thoại (cùng mạng LAN)

Làm như mục trên để điện thoại mở được `http://<IP máy tính>:8787` (tường lửa, mạng Private). Cookie khách `ttc_guest` cũng được server dev bỏ cờ `Secure`.

1. Giáo viên (máy tính): **Link khách** → chọn đề đã xuất bản, đặt **Tên link**, chọn **Công khai** (hoặc **Mời 1 người**), hạn dùng, bật/tắt "Hiện đáp án sau khi nộp" → **Tạo link**. Bấm **Sao chép** hoặc **Mã QR**. Link sao chép dùng địa chỉ đang mở trang, nên muốn quét QR bằng điện thoại thì mở trang giáo viên bằng `http://<IP máy tính>:8787` thay vì `localhost`.
2. Điện thoại: mở link (thêm `?src=fb` để thử lưu nguồn khách) → nhập họ tên, SĐT, lớp, trường → **Bắt đầu làm bài** → chọn vài đáp án.
3. Thử vào lại: tải lại trang (câu đã chọn còn, đồng hồ chạy tiếp). Thử mất cookie: mở tab ẩn danh với cùng link, nhập lại đúng SĐT (gõ kiểu khác cũng được, ví dụ `+84 …`) → làm tiếp đúng lượt cũ.
4. **Nộp bài** → trang kết quả: điểm, mức đánh giá, điểm mạnh/cần cải thiện, khung tư vấn → **Gọi lại tư vấn cho tôi**.
5. Mở lại link: màn "Bạn đã làm đề này rồi" với SĐT che và **Xem lại kết quả của tôi**. Nhập SĐT đó ở thiết bị khác cũng nhận màn này.
6. Giáo viên: **Danh sách khách** → khách hiện "Muốn tư vấn" → đánh dấu đã gọi. **Tổng quan** có thẻ "Khách mới 7 ngày". Sửa nội dung kêu gọi ở **Cài đặt** thì kết quả của khách mới hiện nội dung mới.

Không có OTP: đừng dùng SĐT thật của người khác khi thử, và nhớ rằng ai biết link cùng SĐT của khách có thể làm tiếp hoặc xem kết quả của khách đó.

### Thử P4 (thống kê, xuất file, nhập danh sách, tài liệu, ngân hàng)

- **R2 giả lập ở máy:** server dev lưu ảnh, PDF và lịch đánh thức trong `.local/blobs/` (mỗi khoá R2 thành một file, `/` đổi thành `_`, kèm file `.type`). Upload PDF ghi ra file tạm rồi đổi tên, lệch độ dài thì xoá, giống R2. Test dùng kho trong bộ nhớ (`memoryStore`).
- **Tài liệu:** **Tài liệu** → kéo thả PDF (≤ 50 MB, phải bắt đầu bằng `%PDF-`) hoặc **+ Link video** (YouTube) → chọn nhóm và người xem (một lớp, mọi học sinh, công khai). Học sinh mở tab **Tài liệu**. Link công khai `/api/v1/documents/<id>/file` mở được khi chưa đăng nhập; tài liệu lớp/mọi học sinh trả 404 với người không có quyền.
- **Xuất file:** **Bảng điểm** → **Xuất Excel** (hai sheet "Bảng điểm", "Thống kê câu") hoặc link **CSV**; chi tiết lớp → **Xuất danh sách**; **Danh sách khách** → **Xuất Excel** (theo bộ lọc đang chọn). Mở `.xlsx` bằng Excel/LibreOffice/Google Sheets: dấu tiếng Việt đúng, SĐT giữ số 0. Với Excel locale Việt Nam, dùng `.xlsx` (CSV dấu `,` sẽ dồn vào một cột).
- **Nhập danh sách học sinh:** chi tiết lớp → **Nhập danh sách từ Excel** → chọn `.xlsx`/`.csv` có cột "Họ tên" (bắt buộc), "SĐT", "Trường", "Lớp" (tối đa 300 dòng, 2 MB). Màn kiểm tra báo từng dòng (hợp lệ, đã trong lớp, trùng SĐT trong file, SĐT đã có tài khoản, thiếu tên); máy chủ chỉ kiểm, không tạo gì. Bấm **Tạo N tài khoản**: trình duyệt gọi `POST /classes/:id/students` cho từng em. **Tải danh sách tài khoản (Excel)** trước khi đóng: mật khẩu tạm chỉ hiện một lần.
- **Ngân hàng câu hỏi:** lọc chuyên đề/mức độ/loại, tìm không dấu → chọn câu → **Tạo đề từ câu đã chọn** → đề nháp mở ở màn xem trước → **Xuất bản**. Đề ghép không có thời gian mặc định: nhập thời gian ở form giao đề.
- **Thống kê:** học sinh mở tab **Kết quả** (`/history`); giáo viên mở học sinh ở **Lớp & học sinh** (`/teacher/students/:id`), "Xem thống kê từng câu ›" ở **Bảng điểm**.

- Sửa giao diện có hot reload: chạy `pnpm dev` ở thư mục gốc (API cổng 8787 và Vite cổng 5173), rồi mở http://localhost:5173.
- Chạy bằng Worker thật trên máy: `pnpm --filter @ttc/api dev:worker` (cần `.dev.vars` có `DB_URL` trỏ tới Postgres hỗ trợ giao thức Neon).

## B. Quy trình nhập đề

1. **Chuyển LaTeX sang bundle** (trên máy giáo viên, cần XeLaTeX và poppler để cắt/vẽ hình):

   ```powershell
   pnpm --filter @ttc/cli exec tsx src/cli.ts convert "<thư mục project dethi>" -o bundle-out --prefix hsa21 --book "<file book.pdf>"
   ```

   Lưu ý: lệnh `pnpm --filter ... exec` chạy trong thư mục `tools/ttc-cli`, nên hãy dùng **đường dẫn tuyệt đối** cho thư mục project, `-o`, `--book` và thư mục bundle.

   Thiếu `--book`, XeLaTeX hoặc poppler thì hình thành ảnh giữ chỗ và có cảnh báo. Thêm `--skip-figures` để bỏ qua hoàn toàn việc render hình.
2. **Đẩy lên** bằng một trong hai cách:
   - Dòng lệnh: tạo khoá ở trang **Khoá API**, rồi
     ```powershell
     $env:TTC_API_KEY = "ttc_..."
     pnpm --filter @ttc/cli exec tsx src/cli.ts push bundle-out --api https://<tên miền>
     ```
     Thêm `--replace` để ghi đè đề nháp cùng mã.
   - Web: nén thư mục bundle thành `.zip` rồi vào **Nhập đề**.
3. Đề vào trạng thái **nháp**. Mở **Xem trước**, lọc các câu "Cần kiểm tra", sửa đáp án, rồi **Xuất bản**.

AI cục bộ cũng đẩy đề theo cách này: đọc JSON Schema ở `GET /api/v1/format/schema`, sinh bundle `ttc-exam/v1`, gọi `ttc push`.

## C. Triển khai 0đ (Cloudflare + Neon)

Làm một lần:

1. Tạo tài khoản [Cloudflare](https://dash.cloudflare.com) và [Neon](https://neon.tech).
2. Neon: tạo project ở vùng Singapore. Trong cài đặt compute, đặt autoscaling tối thiểu và tối đa đều **0,25 CU**. Lấy chuỗi kết nối (dạng `postgresql://...`).
3. Cloudflare: tạo bucket ảnh.
   ```powershell
   pnpm --filter @ttc/api exec wrangler r2 bucket create ttc-assets
   ```
4. Đặt secret cho Worker.
   ```powershell
   pnpm --filter @ttc/api exec wrangler secret put DB_URL
   ```
5. Thêm GitHub secrets cho repo: `CLOUDFLARE_API_TOKEN` (quyền Workers và R2), `CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL`.
6. Push lên `main`: workflow `deploy.yml` sẽ test, build web, chạy migration rồi `wrangler deploy`.
7. Tạo tài khoản giáo viên đầu tiên:
   ```powershell
   $env:DATABASE_URL = "postgresql://..."; $env:TTC_PASSWORD = "<mật khẩu>"
   pnpm --filter @ttc/api create-teacher --username thaylong --name "Thầy Long"
   ```
8. Gắn tên miền riêng trong Cloudflare (Workers → Settings → Domains).

Cron `*/4 * * * *` (UTC) chạy khoảng 360 lượt/ngày. Mỗi lượt chỉ đọc 1 object R2 `system/wake-schedule.json` (thao tác lớp B, khoảng 11 nghìn lượt/tháng trên hạn mức 10 triệu), không đọc DB, nên bản thân cron không đánh thức Neon.
- DB chỉ được ping (`select 1`) trong giờ tối 11–15 UTC (18h–23h giờ Việt Nam), hoặc khi có `opensAt` thoả `opensAt − 10 phút ≤ now ≤ opensAt + 2 phút`.
- Lịch (tối đa 50 mốc `opensAt` trong 14 ngày tới, không chứa dữ liệu cá nhân) được ghi lại mỗi khi tạo, sửa hoặc xoá bài giao, và tự chữa lại ở mỗi lượt cron buổi tối. Ghi lịch lỗi chỉ ghi log, không làm hỏng request. Object thiếu hoặc JSON hỏng được coi là lịch rỗng.
- Mỗi lần mở đề ngoài giờ tối tốn thêm khoảng 15 phút compute của Neon.
- Ngay sau lần deploy đầu, R2 chưa có `system/wake-schedule.json` cho tới lượt cron buổi tối đầu tiên hoặc lần tạo/sửa bài giao đầu tiên; đề mở trước thời điểm đó (ngoài giờ tối) sẽ không được đánh thức trước. Xem lịch: `pnpm --filter @ttc/api exec wrangler r2 object get ttc-assets/system/wake-schedule.json --pipe --remote`. Lịch ghi đè theo kiểu "người ghi sau thắng" (hai lần sửa bài giao cùng lúc có thể ghi lịch cũ hơn; lượt cron buổi tối tự chữa).

**Bước `backfill:search` trong `deploy.yml`:** sau `drizzle-kit migrate`, workflow chạy `pnpm --filter @ttc/api backfill:search` để điền `questions.search_text` (cột tìm kiếm của ngân hàng) cho câu cũ còn null. Bước này idempotent (lần sau in `0`); nếu lỗi thì deploy dừng, chạy lại workflow là được. Chạy tay: `$env:DATABASE_URL = "postgresql://..."; pnpm --filter @ttc/api backfill:search`.

**Tính lại toàn bộ `search_text` (`--recompute`):** khi luật `questionSearchText` đổi (ví dụ P4 thêm stoplist lệnh LaTeX như `frac`, `left`, `text`), cột của câu cũ vẫn là kết quả của hàm cũ và chế độ thường không đụng tới (chỉ điền câu null). Sau deploy có đổi luật, chạy một lần: `$env:DATABASE_URL = "postgresql://..."; pnpm --filter @ttc/api backfill:search -- --recompute`. Lệnh duyệt mọi câu theo `id`, ghi đè `search_text`, in số câu đã tính lại; chạy lại bao nhiêu lần cũng cho cùng kết quả (idempotent). Bước tự động trong `deploy.yml` giữ nguyên chế độ thường. Với P4 hiện tại: chạy `--recompute` một lần sau lần deploy đầu có stoplist (nếu DB đã có câu đã được điền `search_text` bằng bản cũ).

**Xuất danh sách khách:** giới hạn 5000 dòng mỗi lần xuất (vượt thì phần còn lại bị cắt, không báo lỗi). Cần nhiều hơn thì lọc theo link khách trước khi xuất.

**Upload PDF trên Worker:** sau khi đọc 5 byte đầu để kiểm `%PDF-`, phần body còn lại được pipe thẳng (`body.pipeTo(FixedLengthStream.writable)`), không qua TransformStream viết bằng JS; đường Node/test vẫn qua `lengthGuard`. TODO: chưa đo CPU thật trên Worker đã deploy (file ~50 MB, gói free 10 ms CPU). Việc cần làm sau deploy đầu: upload một PDF ~40–50 MB rồi xem CPU time của request `POST /api/v1/documents/pdf` trên dashboard; đồng thời kiểm lỗi lệch độ dài (`Content-Length` nói dối) trả đúng 400 `length_mismatch` (nhận diện qua thông báo lỗi của `FixedLengthStream`, chưa kiểm trên runtime thật). Kiểm hạn mức 95% dung lượng không khoá nên hai upload song song có thể cùng qua (chấp nhận được vì còn dư).

## D. Kiểm tra sau khi deploy

1. Mở `https://<tên miền>/login` và đăng nhập.
2. `ttc push` một đề, xem trước có đủ công thức và hình.
3. Trên dashboard Cloudflare, thời gian CPU trung bình của các request `/api/v1/*` phải dưới 10 ms. Riêng `login` (PBKDF2 100.000 vòng) có thể vượt; nếu vậy ghi lại để cân nhắc gói 5 USD/tháng (spec §11).
4. Giới hạn tần suất đăng nhập/đăng ký/quên và đổi mật khẩu nằm ở bảng `auth_throttle` (migration 0003, chạy cùng các migration khác khi deploy). Em học sinh báo "thử quá nhiều lần" thì chỉ cần đợi hết thời gian ghi trên màn hình (tối đa 15 phút với đăng nhập, 60 phút với đăng ký/quên mật khẩu); cần mở ngay thì xoá hàng tương ứng trong `auth_throttle` (khoá là SHA-256, nên xoá cả bảng cho nhanh: `DELETE FROM auth_throttle;`).
5. **Migration `0004` (P3: link khách, khách, cài đặt giáo viên)** chạy tự động cùng các migration khác khi deploy. Rủi ro với DB đang có dữ liệu P2:
   - `ALTER COLUMN student_id DROP NOT NULL` và `ADD COLUMN guest_id` (nullable, không default) chỉ đổi metadata, không ghi lại bảng `attempts`.
   - `ADD COLUMN audience ... DEFAULT 'students'` dùng fast default của Postgres ≥ 11, không ghi lại bảng `assignments`.
   - Hai CHECK mới quét `attempts` và `assignments` một lần. Mọi dòng P2 có `student_id` khác null, `guest_id` null và `audience = 'students'` nên đều hợp lệ (đã test nâng cấp DB có dữ liệu P2 ở `schema-p3.test.ts`).
   - FK `attempts.guest_id → guests` được tạo sau `CREATE TABLE guests` (đã đọc lại SQL).
   - Quay lui chỉ an toàn khi chưa có khách nào: `SET NOT NULL` trên `student_id` sẽ lỗi nếu đã có attempt của khách.
6. **P4: tài liệu, R2 và CPU.**
   - Giới hạn PDF 50 MB mỗi file (dưới giới hạn body 100 MB của Worker). Tổng R2 (documents + ảnh) không vượt 95% của 10 GB; quá thì upload nhận 507 `storage_full`. Dung lượng đang dùng hiện ở đầu trang **Tài liệu** ("đã dùng … / 10 GB", tính từ cột `bytes` trong DB). Đối chiếu với số thật ở Cloudflare dashboard → R2 → `ttc-assets` → Metrics (Storage), hoặc `SELECT sum(bytes) FROM documents; SELECT sum(bytes) FROM assets;`.
   - **TODO (chưa đo):** upload một PDF gần 50 MB lên Worker thật và xem CPU time của request `POST /api/v1/documents/pdf` trên dashboard (Workers → Metrics / Logs). Đường upload đã được đổi: sau bước đọc 5 byte đầu, phần body còn lại được `pipeTo` thẳng vào `FixedLengthStream` (không còn TransformStream JS trên Worker); nếu vẫn vượt 10 ms thì dùng gói trả phí. Bản export chỉ đọc cột cần thiết (cờ bỏ trống tính trong SQL, không tải jsonb `response`). Làm tương tự với `GET /assignments/:id/export` cho lớp đông (300 em × 60 câu).
   - Tải về không hỗ trợ `Range`.
7. **P4: ngân hàng câu hỏi.** Tìm theo chữ dùng `search_text LIKE '%…%'`, quét tuần tự bảng `questions` (mức 1–5 nghìn câu chấp nhận được). **Xem lại khi quá 20 nghìn câu** (`SELECT count(*) FROM questions;`): khi đó thêm index trigram (`pg_trgm`) hoặc full-text. Index duy nhất P4 thêm là GIN trên `questions.tags`.

## E. Rà soát tổng thể: bảo vệ request và các 409 mới

1. **Chống CSRF và body (mọi route ghi, `apps/api/src/guards.ts`).** Request ghi có `Sec-Fetch-Site: cross-site`, hoặc có `Origin` mà host khác `Host`, bị 403 `forbidden_origin` (request không có `Origin`, như test và `ttc push`, vẫn qua). Body phải là `application/json` (sai thì 415 `unsupported_media_type`); ngoại lệ là upload nhị phân (`PUT /assets`, `POST /documents/pdf`, `PUT /documents/:id/file`) tự kiểm MIME. Body JSON tối đa 256 KB, import đề 10 MB (413 `payload_too_large`). Có `%00`/NUL trong đường dẫn, query hoặc chuỗi JSON thì 400; lỗi dữ liệu của Postgres (SQLSTATE 22xxx) cũng trả 400 `invalid_input` thay vì 500. Ngày giao bài chỉ nhận năm 2000–2100, số câu ≤ 100000, `videoUrl` của câu hỏi phải là `https`.
2. **Header an toàn.** Mọi response của API có `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` và (trừ khi route đã đặt CSP riêng, như tải PDF) `Content-Security-Policy: frame-ancestors 'none'`. SPA lấy cùng bốn header từ `apps/web/public/_headers` (Workers Static Assets). Cố ý chưa đặt CSP cho script/style (KaTeX chèn HTML); thêm sau khi kiểm kỹ.
3. **409 `exam_answers_exposed`.** Cùng một đề không nên vừa có link khách mở / bài luyện tập vừa có bài kiểm tra: link khách và luyện tập cho xem đề và đáp án bất cứ lúc nào, nên học sinh lấy được đáp án trước giờ mở hay trước hạn nộp. Tạo bài kiểm tra khi đề có link khách còn mở hoặc bài luyện tập chưa hết hạn, hoặc tạo link khách / bài luyện tập khi đề có bài kiểm tra sắp mở hoặc đang diễn ra (bài không có hạn nộp coi như đang diễn ra), đều trả 409 kèm `reason` (`guest_link`, `practice` hoặc `test`). Gửi `force: true` trong body để bỏ qua khi thầy chủ ý. Giao diện chưa hiện cảnh báo này: nút tạo cần đọc mã lỗi và hỏi lại (việc của web).
4. **Khoá đăng nhập.** Đếm theo (định danh, IP), cộng trần 100 lần/15 phút theo định danh: người lạ không khoá được thầy ở IP khác. Cần mở ngay thì `DELETE FROM auth_throttle;`.
5. **Link khách.** `start` lại bằng cùng SĐT mà không có cookie sẽ đổi token nhưng token cũ dùng được thêm 60 giây (bấm đúp / mạng chậm); cookie nào được dùng trong cửa sổ đó sẽ thành token chính. Cùng (link, SĐT) chỉ gọi `start` 5 lần/giờ. Thân 409 `already_submitted` chỉ có SĐT đã che.
6. **Chốt bài quá hạn.** Các request đọc của giáo viên chốt tối đa 25 bài mỗi lần (hạn cũ nhất trước); cron 4 phút chốt thêm tối đa 100 bài **chỉ khi nó đã mở DB** (buổi tối hoặc quanh giờ mở đề), không tự đánh thức DB. Học sinh/khách luôn được chốt bài của chính mình ngay khi đọc.
