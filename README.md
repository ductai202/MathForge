# MathForge: Toán Thực Chiến (TTC)

Hệ thống luyện đề và kiểm tra môn Toán của **Toán Thực Chiến**. Giáo viên dùng nó để đăng đề và tài liệu, học sinh dùng để ôn tập và thi thử. Khách có thể làm đề test hoặc đề quảng cáo để được tư vấn học.

> **Trạng thái:** giai đoạn 1 (nền tảng và nhập đề), giai đoạn 2 (học sinh và làm bài: lớp, giao đề, làm bài trên điện thoại, chấm, bảng điểm) giai đoạn 3 (khách và phễu: link mời/công khai, khách làm bài không cần tài khoản, kết quả kèm kêu gọi tư vấn, danh sách khách, cài đặt) và giai đoạn 4 (thống kê từng câu và theo chuyên đề, xuất Excel/CSV, nhập danh sách học sinh từ Excel, tài liệu PDF/video, ngân hàng câu hỏi, đánh thức DB theo lịch mở đề) đã xong code và test (P4 chờ rà soát cuối và chạy thật trên Worker), xem [tiến độ](docs/progress.md); cách chạy thử ở [runbook](docs/runbook.md). Xem [tài liệu thiết kế](docs/superpowers/specs/2026-12-16-toan-thuc-chien-design.md), [plan giai đoạn 1](docs/superpowers/plans/2026-12-16-ttc-p1-nen-tang-va-nhap-de.md) và [thiết kế giao diện](docs/design/README.md) (33 màn; code frontend phải làm theo).

## Tính năng chính

| Vai trò | Làm được gì |
|---|---|
| **Giáo viên** | Nhập đề từ LaTeX (gói `dethi`) hoặc JSON. Xem trước rồi xuất bản. Quản lý lớp và học sinh. Giao đề. Tạo link cho khách. Xem thống kê, xuất Excel. Đăng tài liệu PDF. Cấp khoá API cho AI. |
| **Học sinh** | Ôn tập: kiểm tra đáp án ngay, xem lời giải. Kiểm tra: tính giờ, tự nộp khi hết giờ. Xem lịch sử điểm, thống kê theo chuyên đề và xem lại bài. Tải tài liệu. |
| **Khách** | Mở link, nhập tên và SĐT, làm đề, xem điểm, rồi đăng ký tư vấn. Mỗi khách chỉ làm 1 lần: theo mã mời dùng một lần, hoặc theo SĐT. |

Hệ thống hỗ trợ 3 loại câu hỏi và chấm tự động cả 3:
- trắc nghiệm A–D;
- đúng/sai 4 ý, chấm theo thang của Bộ;
- trả lời ngắn/điền số, so khớp theo giá trị (ví dụ `4/3` khớp `8/6`, `1,5` khớp `1.5`).

## Kiến trúc

```
Máy giáo viên: ttc CLI (dethi .tex → exam.json + ảnh)  ─┐
AI local: tự sinh exam.json theo JSON Schema            ─┤ push qua API
Trình duyệt: React SPA ──────────────► Cloudflare Worker (Hono)
                                         ├─ Neon Postgres (Drizzle)
                                         └─ Cloudflare R2 (ảnh, PDF)
```

- **Chạy miễn phí ở quy mô hiện tại** (khoảng 15–20 người làm bài cùng lúc), dùng gói Free của Cloudflare Workers, Neon và R2.
- **Định dạng đề chuẩn `ttc-exam/v1`** là hợp đồng chung cho CLI, AI và web. JSON Schema được công bố tại `GET /api/v1/format/schema`.
- **Việc chuyển LaTeX chạy trên máy giáo viên**, nên máy chủ không cần cài XeLaTeX.
- **Web không giữ trạng thái**, nên khi học sinh tăng chỉ cần đổi gói hoặc chuyển hạ tầng, không phải viết lại code.

## Chạy thử nhanh

```powershell
pnpm install
pnpm --filter @ttc/web build
pnpm --filter @ttc/api dev
```

Mở http://localhost:8787, đăng nhập `thaylong` / `ttc-demo-123`. Chi tiết (nhập đề, triển khai 0đ) trong [runbook](docs/runbook.md).

## Cấu trúc

```
packages/core     định dạng đề, chấm điểm, markup, upload bundle (dùng chung)
tools/ttc-cli     lệnh `ttc convert` (dethi → bundle) và `ttc push`
apps/api          Cloudflare Worker: Hono + Drizzle + R2
apps/web          React SPA (Vite): giao diện giáo viên, học sinh, khách
docs/             thiết kế, plan, runbook triển khai
```

## Lộ trình

| Giai đoạn | Nội dung |
|---|---|
| **P1** | Nền tảng và nhập đề: CLI `dethi`, API, nhập và xem trước đề, triển khai 0đ |
| P2 | Học sinh và làm bài: lớp, giao đề, ôn tập/kiểm tra, tự lưu, chấm, lịch sử |
| P3 | Khách và phễu: link mời và link công khai, form khách, CTA |
| P4 | Thống kê, xuất Excel, tài liệu PDF, ngân hàng câu hỏi |
| Sau này | Tự luận và chấm tay, trợ giảng, OTP, MCP server cho AI |

## Công nghệ

TypeScript, pnpm workspaces, Vitest, zod, Hono, Drizzle ORM, Cloudflare Workers và R2, Neon Postgres, React, Vite, KaTeX.
