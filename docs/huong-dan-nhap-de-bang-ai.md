# Hướng dẫn nhập đề

Hướng dẫn này nằm trên web để thầy đọc được mà không cần vào repo: đăng nhập tài khoản giáo viên → menu **Hướng dẫn nhập đề** (`/teacher/huong-dan`). Trang đó cho tải công cụ `ttc.mjs`, đề mẫu và chính hướng dẫn dạng `.md`.

Nguồn duy nhất để sửa: [`apps/web/src/content/huong-dan-nhap-de.md`](../apps/web/src/content/huong-dan-nhap-de.md) (`{{SERVER}}` được thay bằng địa chỉ web). File tải về được sinh bởi [`apps/web/downloads.ts`](../apps/web/downloads.ts) khi build.

Chạy công cụ từ mã nguồn (người phát triển): `node tools/ttc-cli/bin/ttc.mjs --help`.
