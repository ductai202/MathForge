# MathForge: Toán Thực Chiến (TTC)

Hệ thống luyện đề và kiểm tra môn Toán của **Toán Thực Chiến**. Giáo viên đăng đề và tài liệu, giao bài và xem thống kê; học sinh ôn tập và thi thử trên điện thoại; khách làm đề test để được tư vấn học.

> **Trạng thái:** bốn giai đoạn (nhập đề; học sinh và làm bài; khách và phễu tư vấn; thống kê, xuất file, tài liệu, ngân hàng câu hỏi) đã xong code và test, đã chạy thử trên máy. **Chưa deploy thật** lên Cloudflare và Neon. Chi tiết ở [tiến độ](docs/progress.md).

## Tính năng theo vai trò

| Vai trò | Làm được gì |
|---|---|
| **Giáo viên** | Nhập đề từ LaTeX (gói `dethi`) hoặc JSON, xem trước, sửa câu hỏi và đáp án, xuất bản. Ngân hàng câu hỏi và ghép đề. Quản lý lớp, nhập danh sách học sinh từ Excel, duyệt đăng ký, đặt lại mật khẩu. Giao đề (kiểm tra hoặc ôn tập, trộn câu và phương án, giờ mở, hạn nộp). Bảng điểm, thống kê từng câu, xuất Excel/CSV. Tài liệu PDF và video. Link và mã QR cho khách, danh sách khách. Khoá API cho công cụ và AI. |
| **Học sinh** | Đăng ký bằng mã lớp. Làm bài kiểm tra có đồng hồ, tự lưu, tự nộp khi hết giờ. Ôn tập: kiểm đáp án ngay, xem lời giải. Xem lại bài, lịch sử, thống kê theo chuyên đề. Xem tài liệu. |
| **Khách** | Mở link, nhập tên và SĐT, làm đề không cần tài khoản, xem điểm và nhận xét, yêu cầu gọi tư vấn. Link mời dành cho một người; link công khai mỗi SĐT một lượt. |

Ba loại câu hỏi, đều chấm tự động: trắc nghiệm A–D; đúng/sai 4 ý (chấm theo thang của Bộ); trả lời ngắn so theo giá trị (`4/3` khớp `8/6`, `1,5` khớp `1.5`).

## Công nghệ và kiến trúc

TypeScript, pnpm workspaces, zod, Vitest · Hono, Drizzle ORM · Cloudflare Workers và R2, Neon Postgres · React, Vite, KaTeX.

```
Máy giáo viên: ttc CLI (dethi .tex → exam.json + ảnh)  ─┐
AI trên máy: tự soạn exam.json (ttc-exam/v1)           ─┤ ttc push (khoá API)
Trình duyệt: React SPA ──────────────► Cloudflare Worker (Hono)
                                         ├─ Neon Postgres
                                         └─ Cloudflare R2 (ảnh, PDF, lịch đánh thức DB)
```

- Thiết kế để chạy trong gói miễn phí ở quy mô khoảng 15–20 người làm bài cùng lúc.
- `ttc-exam/v1` là định dạng chung cho CLI, AI và web; JSON Schema ở `GET /api/v1/format/schema`.
- LaTeX được chuyển trên máy giáo viên, máy chủ không cần XeLaTeX.

## Cấu trúc thư mục

```
packages/core     định dạng đề, chấm điểm, markup, upload, ghi xlsx (dùng chung)
tools/ttc-cli     lệnh `ttc convert` (dethi → bundle) và `ttc push`
apps/api          Cloudflare Worker: Hono + Drizzle + R2, migration ở apps/api/drizzle
apps/web          React SPA (Vite): giao diện giáo viên, học sinh, khách
docs/             hướng dẫn, thiết kế, plan; docs/examples là đề mẫu tự soạn
.github/          CI và workflow deploy
```

## Chạy thử trên máy

Cần Node ≥ 22 và pnpm (`npm install -g pnpm@11.20.0`). Không cần tài khoản cloud.

```powershell
pnpm install
pnpm --filter @ttc/web build
pnpm --filter @ttc/api dev
```

Mở http://localhost:8787. Tài khoản demo (chỉ tạo khi DB trống): giáo viên `thaylong` / `ttc-demo-123`; học sinh `0900000001` / `ttc-demo-123`.

- Sửa giao diện có hot reload: `pnpm dev`, rồi mở http://localhost:5173.
- Dữ liệu ở `.local/`. **Không mở cùng một `.local/pgdata` từ hai tiến trình** (DB sẽ hỏng). Chạy thêm server thì đặt `TTC_LOCAL_DIR` và `PORT` khác.
- Cách thử từng luồng và thử trên điện thoại: [runbook](docs/runbook.md).

Đẩy đề mẫu (tạo khoá ở menu **Khoá API** trước):

```powershell
$env:TTC_API_KEY = "ttc_..."
node tools/ttc-cli/bin/ttc.mjs convert docs/examples/dethi-mau -o bundle-out --prefix vidu
node tools/ttc-cli/bin/ttc.mjs push bundle-out --api http://localhost:8787
```

## Kiểm thử

```powershell
pnpm typecheck
pnpm test
```

Test dùng PGlite và kho file trong bộ nhớ, không cần mạng. CI chạy typecheck, test và build web ở mỗi push và pull request.

## Deploy

Deploy **bằng tay**: GitHub → **Actions** → **deploy** → **Run workflow** (nhánh `main`). Merge vào `main` không tự deploy. Lần đầu cần tạo tài khoản Cloudflare, Neon và đặt secrets: làm theo [hướng dẫn deploy](docs/deploy.md).

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/deploy.md](docs/deploy.md) | Đưa lên mạng từng bước, tên miền, rollback, sao lưu, chi phí, sự cố |
| Trang web `/teacher/huong-dan` ([nguồn](apps/web/src/content/huong-dan-nhap-de.md)) | Cho thầy và AI trên máy: đường đi từ `.tex` lên web, định dạng đề, lệnh. Thầy tải `ttc.mjs` (chỉ cần Node) và đề mẫu ngay trên trang, không cần vào repo |
| [docs/runbook.md](docs/runbook.md) | Chạy thử từng luồng, ghi chú vận hành |
| [docs/progress.md](docs/progress.md) | Đã làm gì, giới hạn đã biết |
| [Thiết kế hệ thống](docs/superpowers/specs/2026-12-16-toan-thuc-chien-design.md) · [Giao diện 33 màn](docs/design/README.md) | Spec và thiết kế (frontend phải làm theo) |

## Giới hạn đã biết

Trích những điểm quan trọng; đầy đủ ở [progress.md](docs/progress.md).

- Chưa chạy thật trên Neon, R2 và Cloudflare Workers. Chưa đo CPU cho upload PDF 50 MB và xuất bảng điểm lớn; đăng nhập và đổi mật khẩu có thể vượt 10 ms CPU của gói miễn phí.
- Trên web chưa sửa được đoạn dẫn chung, link video, chưa thêm/bớt câu, phương án hay hình (phải sửa `exam.json` rồi nhập lại khi đề còn nháp).
- Không có OTP cho khách: ai biết link và SĐT của một khách có thể làm tiếp hoặc xem kết quả của khách đó.
- `ttc convert`: đoạn dẫn chung phải ghi rõ "từ câu X đến câu Y"; `\dapso` nằm trong `\loigiai` không được lấy làm đáp án; chưa hiểu cú pháp `ex_test`. Chữ lạ giữa hai câu bị gắn cờ "Cần kiểm tra". Đọc [hướng dẫn nhập đề](apps/web/src/content/huong-dan-nhap-de.md) trước khi chuyển.
- `ttc.mjs` tải từ web không kèm thư viện ảnh `sharp` (native): ảnh giữ nguyên PNG/JPG, không đổi sang WebP.
- Dựng hình TikZ bằng XeLaTeX chưa được chạy thật (chỉ test bằng lệnh giả).
- `ttc` chưa có lệnh `validate` riêng; trường viết sai tên trong `exam.json` bị bỏ qua mà không báo.
- Tải PDF không hỗ trợ `Range`. CSV mở bằng Excel locale Việt Nam bị dồn cột (dùng nút Xuất Excel).
