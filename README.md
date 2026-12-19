# MathForge · Toán Thực Chiến

[![CI](https://github.com/ductai202/MathForge/actions/workflows/ci.yml/badge.svg)](https://github.com/ductai202/MathForge/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20R2-F38020?logo=cloudflare&logoColor=white)
![Postgres](https://img.shields.io/badge/Neon-Postgres-00E599?logo=postgresql&logoColor=white)

Hệ thống luyện đề và kiểm tra môn Toán. Giáo viên nhập đề trực tiếp từ LaTeX, giao bài và theo dõi kết quả; học sinh ôn tập và thi thử trên điện thoại; khách làm đề đánh giá năng lực để được tư vấn.

Thiết kế cho một giáo viên và khoảng 15–20 học sinh làm bài cùng lúc, vận hành trong gói miễn phí của Cloudflare và Neon.

**Mục lục:** [Tính năng](#tính-năng) · [Kiến trúc](#kiến-trúc) · [Bắt đầu nhanh](#bắt-đầu-nhanh) · [Kiểm thử](#kiểm-thử) · [Triển khai](#triển-khai) · [Tài liệu](#tài-liệu) · [Giới hạn đã biết](#giới-hạn-đã-biết)

## Tính năng

| Vai trò | Chức năng |
|---|---|
| **Giáo viên** | Nhập đề từ LaTeX hoặc JSON, xem trước, sửa đề bài, đáp án, lời giải, nhãn, rồi xuất bản · ngân hàng câu hỏi và ghép đề · quản lý lớp, nhập danh sách từ Excel, duyệt đăng ký · giao bài kiểm tra hoặc ôn tập · bảng điểm, thống kê từng câu, xuất Excel/CSV · đăng tài liệu PDF và video · link và mã QR cho khách |
| **Học sinh** | Đăng ký bằng mã lớp · thi có đồng hồ, tự lưu, tự nộp khi hết giờ · ôn tập với đáp án và lời giải ngay · lịch sử và thống kê theo chuyên đề · xem tài liệu |
| **Khách** | Làm đề qua link, không cần tài khoản · xem điểm và nhận xét · yêu cầu tư vấn |

Ba dạng câu hỏi, đều chấm tự động: trắc nghiệm A–D, đúng/sai 4 ý (theo thang của Bộ) và trả lời ngắn (so theo giá trị: `4/3` khớp `8/6`, `1,5` khớp `1.5`).

## Kiến trúc

```mermaid
flowchart LR
  subgraph teacher["Máy giáo viên"]
    TEX["Đề LaTeX / AI soạn JSON"] --> CLI["ttc CLI"]
  end
  WEB["React SPA<br/>(giáo viên · học sinh · khách)"] --> API
  CLI -->|"ttc-exam/v1 + khoá API"| API["Cloudflare Worker<br/>Hono"]
  API --> DB[("Neon Postgres")]
  API --> R2[("Cloudflare R2<br/>ảnh · PDF")]
  CRON["Cron 4 phút"] --> API
```

| Lớp | Công nghệ |
|---|---|
| Giao diện | React 19, React Router 7, TanStack Query, Tailwind CSS 4, Vite, KaTeX |
| API | Hono trên Cloudflare Workers, Drizzle ORM, zod |
| Dữ liệu | Neon Postgres, Cloudflare R2 |
| Công cụ | pnpm workspaces, TypeScript, Vitest, GitHub Actions |

Sơ đồ chi tiết (thành phần, dữ liệu, các luồng, deploy): [docs/architecture.md](docs/architecture.md).

**Quyết định thiết kế chính**

- **Một định dạng đề duy nhất** (`ttc-exam/v1`) cho CLI, AI và web; JSON Schema công khai tại `GET /api/v1/format/schema`.
- **LaTeX được chuyển đổi trên máy giáo viên**, máy chủ không cần XeLaTeX.
- **Đáp án chỉ nằm ở máy chủ** cho tới khi quy tắc hiển thị của bài giao cho phép.
- **Đồng hồ tính theo máy chủ**, bài quá hạn được chốt tự động.
- **Chống ngủ đông có chủ đích:** database được đánh thức trước khung giờ tối và giờ mở đề.
- **Bảo vệ:** giới hạn tần suất đăng nhập, chống CSRF, giới hạn kích thước request, chặn dung lượng R2 dưới mức miễn phí.

## Cấu trúc thư mục

```
apps/api          Cloudflare Worker: API, migration (apps/api/drizzle)
apps/web          React SPA cho cả ba vai trò
packages/core     Định dạng đề, chấm điểm, ghi xlsx (dùng chung)
tools/ttc-cli     Lệnh ttc convert và ttc push
docs/             Hướng dẫn, thiết kế, kế hoạch, đề mẫu
.github/          CI và workflow deploy
```

## Bắt đầu nhanh

**Yêu cầu:** Node.js ≥ 22 và pnpm 11 (`npm install -g pnpm@11.20.0`). Không cần tài khoản cloud; bản local dùng database nhúng PGlite.

```powershell
pnpm install
pnpm --filter @ttc/web build
pnpm --filter @ttc/api dev
```

Mở http://localhost:8787. Khi database còn trống, server tạo sẵn tài khoản demo (**chỉ dùng ở local**):

| Vai trò | Đăng nhập | Mật khẩu |
|---|---|---|
| Giáo viên | `thaylong` | `ttc-demo-123` |
| Học sinh | `0900000001` | `ttc-demo-123` |

Phát triển giao diện có hot reload:

```powershell
pnpm dev
```

Nhập đề mẫu (tạo khoá ở menu **Khoá API** trước):

```powershell
$env:TTC_API_KEY = "ttc_..."
node tools/ttc-cli/bin/ttc.mjs convert docs/examples/dethi-mau -o bundle-out --prefix vidu
node tools/ttc-cli/bin/ttc.mjs push bundle-out --api http://localhost:8787
```

> **Lưu ý:** không mở cùng một `.local/pgdata` từ hai tiến trình, database sẽ hỏng. Cần chạy server thứ hai thì đặt `TTC_LOCAL_DIR` và `PORT` khác.

## Kiểm thử

```powershell
pnpm typecheck
pnpm test
```

Test đơn vị và tích hợp chạy hoàn toàn cục bộ (PGlite, kho file trong bộ nhớ). CI chạy typecheck, test và build ở mỗi push và pull request.

## Triển khai

Deploy được kích hoạt **bằng tay**: GitHub → **Actions** → **deploy** → **Run workflow** (nhánh `main`). Merge không tự deploy. Workflow chạy kiểm thử, migrate database, tạo tài khoản giáo viên đầu tiên (nếu chưa có) rồi deploy Worker.

| Nơi đặt | Tên | Nội dung |
|---|---|---|
| GitHub secret | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Quyền deploy |
| GitHub secret | `DATABASE_URL` | Chuỗi Neon **direct** |
| GitHub secret | `TEACHER_PASSWORD` | Mật khẩu giáo viên đầu tiên |
| Cloudflare secret | `DB_URL` | Chuỗi Neon **pooled** |

Hướng dẫn từng bước: [docs/deploy.md](docs/deploy.md).

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [Kiến trúc](docs/architecture.md) | Sơ đồ hệ thống, mô hình dữ liệu, luồng chính, bảo mật |
| [Triển khai và vận hành](docs/deploy.md) | Cloudflare, Neon, tên miền, rollback, sao lưu, chi phí, sự cố |
| [Hướng dẫn nhập đề](apps/web/src/content/huong-dan-nhap-de.md) | Cho giáo viên và trợ lý AI; cũng hiển thị trên web tại `/teacher/huong-dan`, kèm công cụ tải về |
| [Runbook](docs/runbook.md) | Chạy thử từng luồng, ghi chú vận hành |
| [Tiến độ](docs/progress.md) | Đã hoàn thành và còn lại |
| [Đặc tả hệ thống](docs/superpowers/specs/2026-12-16-toan-thuc-chien-design.md) | Yêu cầu và thiết kế |
| [Thiết kế giao diện](docs/design/README.md) | 33 màn hình; frontend bám theo |

## Giới hạn đã biết

- **Sao lưu chưa tự động.** Neon gói miễn phí chỉ khôi phục được trong 6 giờ gần nhất; cần sao lưu định kỳ.
- **CPU gói miễn phí (10 ms/request)** chưa được đo với PDF lớn và bảng điểm đông.
- **Khách không xác thực OTP:** ai có link và số điện thoại của khách thì xem được lượt làm của họ.
- **Trên web chưa sửa được** đoạn dẫn chung, link video, chưa thêm hoặc bớt câu và hình.
- **Bộ chuyển LaTeX** chưa hiểu cú pháp `ex_test`; dựng hình TikZ chưa được kiểm chứng với XeLaTeX thật.

Danh sách đầy đủ: [docs/progress.md](docs/progress.md).
