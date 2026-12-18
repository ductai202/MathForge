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
- Đổi thư mục dữ liệu bằng `TTC_LOCAL_DIR`, đổi cổng bằng `PORT`. Đặt `ZALO_URL` để hiện nút Zalo ở các màn học sinh.

### Tài khoản demo

Khi DB còn trống (lần chạy đầu, hoặc sau khi xoá `.local/`), server tự tạo:

| Vai trò | Đăng nhập | Mật khẩu | Ghi chú |
|---|---|---|---|
| Giáo viên | `thaylong` | `ttc-demo-123` | Tên hiển thị "Thầy Long" |
| Học sinh | `0900000001` hoặc `TTC-0001` | `ttc-demo-123` | "Học sinh Demo", không bắt đổi mật khẩu, đã ở lớp `HSA-K25` |

Lớp `HSA-K25` ("Luyện thi HSA K25") bật tự đăng ký, nên có thể thử luồng đăng ký ở `/register` với mã lớp này rồi duyệt ở **Lớp & học sinh**.

DB đã có dữ liệu từ trước thì server không seed lại. Khi đó tạo lớp và học sinh bằng giao diện giáo viên: **Lớp & học sinh** → tạo lớp → **Cấp tài khoản**; học sinh đăng nhập bằng mật khẩu tạm rồi đổi mật khẩu.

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

Cron `*/4 11-15 * * *` (UTC, tức 18h–23h giờ Việt Nam) chạy `select 1` để Neon không ngủ trong giờ học sinh làm bài. Ngoài giờ này DB được phép ngủ.

## D. Kiểm tra sau khi deploy

1. Mở `https://<tên miền>/login` và đăng nhập.
2. `ttc push` một đề, xem trước có đủ công thức và hình.
3. Trên dashboard Cloudflare, thời gian CPU trung bình của các request `/api/v1/*` phải dưới 10 ms. Riêng `login` (PBKDF2 100.000 vòng) có thể vượt; nếu vậy ghi lại để cân nhắc gói 5 USD/tháng (spec §11).
4. Giới hạn tần suất đăng nhập/đăng ký/quên và đổi mật khẩu nằm ở bảng `auth_throttle` (migration 0003, chạy cùng các migration khác khi deploy). Em học sinh báo "thử quá nhiều lần" thì chỉ cần đợi hết thời gian ghi trên màn hình (tối đa 15 phút với đăng nhập, 60 phút với đăng ký/quên mật khẩu); cần mở ngay thì xoá hàng tương ứng trong `auth_throttle` (khoá là SHA-256, nên xoá cả bảng cho nhanh: `DELETE FROM auth_throttle;`).
