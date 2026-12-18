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
