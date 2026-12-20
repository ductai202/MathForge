# Kiến trúc hệ thống

Tài liệu mô tả kiến trúc đúng như code hiện tại của MathForge (Toán Thực Chiến). Yêu cầu và lý do thiết kế ban đầu nằm ở [đặc tả](superpowers/specs/2026-12-16-toan-thuc-chien-design.md).

**Mục lục:** [Bối cảnh](#1-bối-cảnh) · [Triển khai](#2-triển-khai-lúc-chạy) · [Thành phần](#3-thành-phần) · [Dữ liệu](#4-mô-hình-dữ-liệu) · [Luồng chính](#5-luồng-chính) · [CI và deploy](#6-ci-và-deploy) · [Bảo mật](#7-bảo-mật)

## 1. Bối cảnh

```mermaid
flowchart TB
  GV["Giáo viên"]
  HS["Học sinh"]
  KH["Khách (phụ huynh, học sinh mới)"]
  AI["Trợ lý AI / ttc CLI<br/>trên máy giáo viên"]
  TTC["Toán Thực Chiến<br/>(một website)"]
  EXT["Zalo · Facebook · video"]

  GV -->|"soạn đề, giao bài, xem thống kê"| TTC
  HS -->|"ôn tập, thi thử"| TTC
  KH -->|"làm đề đánh giá, yêu cầu tư vấn"| TTC
  AI -->|"đẩy đề bằng khoá API"| TTC
  TTC -.->|"chỉ là liên kết ngoài"| EXT
```

Quy mô thiết kế: một giáo viên, khoảng 15–20 người làm bài cùng lúc, chạy trong gói miễn phí.

## 2. Triển khai lúc chạy

```mermaid
flowchart LR
  B["Trình duyệt<br/>điện thoại / máy tính"]
  subgraph CF["Cloudflare"]
    ASSETS["Static assets<br/>React SPA"]
    W["Worker ttc<br/>Hono /api/v1"]
    CRON["Cron mỗi 4 phút"]
    R2[("R2 ttc-assets<br/>ảnh · PDF · lịch đánh thức")]
  end
  subgraph NEON["Neon (Singapore)"]
    PG[("Postgres")]
  end

  B -->|"trang web"| ASSETS
  B -->|"/api/*"| W
  W --> PG
  W --> R2
  CRON --> W
```

- **Một Worker phục vụ cả web và API**, cùng origin nên không cần CORS. Chỉ `/api/*` chạy code; các đường dẫn khác trả file tĩnh, lạc đường thì trả `index.html`.
- **Kết nối database mở theo từng request** rồi đóng, qua endpoint pooled của Neon.
- **R2 không công khai:** mọi file đi qua API để kiểm quyền.
- **Chạy local** dùng cùng code API, thay Neon bằng PGlite và R2 bằng thư mục `.local/`.

## 3. Thành phần

```mermaid
flowchart TB
  subgraph web["apps/web"]
    PT["pages/teacher"]
    PS["pages/student"]
    PG["pages/guest"]
    LIB["lib: api, auth, autosave"]
    PT --> LIB
    PS --> LIB
    PG --> LIB
  end

  subgraph api["apps/api"]
    MW["Middleware<br/>header bảo mật · chặn request xấu"]
    RT["routes/<br/>HTTP, kiểm quyền"]
    DOM["Nghiệp vụ<br/>attempts · exams · bank · classes<br/>guests · documents · stats · export"]
    DATA["db (Drizzle) · storage (BlobStore)"]
    MW --> RT --> DOM --> DATA
  end

  CORE["packages/core<br/>định dạng đề · chấm điểm · upload · xlsx"]
  CLI["tools/ttc-cli<br/>convert · push"]

  LIB -->|"HTTP"| MW
  web --> CORE
  api --> CORE
  CLI --> CORE
  CLI -->|"HTTP + khoá API"| MW
```

| Thành phần | Trách nhiệm | Không làm |
|---|---|---|
| `packages/core` | Luật dùng chung: kiểm định dạng `ttc-exam/v1`, chấm điểm, markup, kiểu dữ liệu API | Không đụng database hay giao diện |
| `apps/api` | Xác thực, phân quyền, nghiệp vụ, lưu trữ | Không biên dịch LaTeX |
| `apps/web` | Giao diện ba vai trò, tự lưu bài làm | Không tự quyết điểm hay hạn giờ |
| `tools/ttc-cli` | Chuyển LaTeX thành gói đề và đẩy lên | Không chạy trên máy chủ |

`db` và `BlobStore` được tiêm vào `createApp`, nên test chạy toàn bộ API với PGlite và kho file trong bộ nhớ.

## 4. Mô hình dữ liệu

```mermaid
erDiagram
  users ||--o{ sessions : "đăng nhập"
  users ||--o{ api_keys : "tạo"
  users ||--o{ exams : "soạn"
  users ||--o{ classes : "dạy"
  users ||--o{ class_members : "tham gia"
  classes ||--o{ class_members : "gồm"

  exams ||--o{ questions : "chứa"
  exams ||--o{ question_groups : "có đoạn dẫn"
  question_groups |o--o{ questions : "gom"

  exams ||--o{ assignments : "được giao"
  assignments ||--o{ assignment_targets : "cho"
  classes |o--o{ assignment_targets : "lớp"
  users |o--o{ assignment_targets : "học sinh"

  assignments ||--o{ attempts : "lượt làm"
  users |o--o{ attempts : "học sinh làm"
  guests |o--o| attempts : "khách làm"
  attempts ||--o{ attempt_answers : "câu trả lời"

  guest_links ||--|| assignments : "bài giao ẩn"
  guest_links ||--o{ guests : "thu hút"
```

Bảng phụ: `assets` (ảnh đề, tra theo SHA-256 nên không lưu trùng), `documents` (PDF, video), `teacher_settings`, `auth_throttle` (đếm số lần thử).

Ràng buộc đáng chú ý, được giữ ở database chứ không chỉ ở code:

- Một học sinh có **tối đa một lượt đang làm** cho mỗi bài giao.
- Một lượt làm thuộc **đúng một** trong hai: học sinh hoặc khách.
- Mỗi số điện thoại khách **chỉ một lần** trên một link.
- Đề đã giao thì không xoá được.

## 5. Luồng chính

### 5.1. Nhập đề từ LaTeX

```mermaid
sequenceDiagram
  actor GV as Giáo viên
  participant CLI as ttc CLI
  participant API as Worker API
  participant R2
  participant DB as Postgres

  GV->>CLI: ttc convert de.tex
  CLI-->>GV: exam.json + ảnh, cảnh báo cần kiểm tra
  GV->>CLI: ttc push
  CLI->>CLI: kiểm định dạng ttc-exam/v1
  loop mỗi ảnh
    CLI->>API: PUT /assets (khoá API)
    API->>R2: lưu nếu chưa có
  end
  CLI->>API: POST /exams/import
  API->>DB: lưu đề ở trạng thái nháp
  GV->>API: xem trước, sửa, xuất bản trên web
```

### 5.2. Học sinh làm bài kiểm tra

```mermaid
sequenceDiagram
  actor HS as Học sinh
  participant WEB as SPA
  participant API as Worker API
  participant DB as Postgres

  HS->>WEB: bắt đầu làm
  WEB->>API: tạo lượt làm
  API->>DB: ghi hạn nộp, thứ tự câu đã trộn
  API-->>WEB: đề không kèm đáp án
  loop trong lúc làm
    WEB->>API: PUT /attempts/:id/answers (tự lưu)
    API->>DB: khoá lượt làm, kiểm hạn, ghi
    API-->>WEB: giờ máy chủ
  end
  WEB->>API: POST /attempts/:id/submit
  API->>DB: chấm và chốt (gọi lại vẫn ra cùng điểm)
  API-->>WEB: điểm, đáp án theo quy tắc hiển thị
```

- **Giờ do máy chủ quyết định.** Máy chủ còn nhận lưu và nộp thêm 30 giây sau hạn để bù mạng chậm.
- **Học sinh bỏ ngang** thì bài được chốt ở lần truy cập liên quan tiếp theo, hoặc khi cron đã đánh thức database.

### 5.3. Trạng thái một lượt làm

```mermaid
stateDiagram-v2
  [*] --> in_progress : bắt đầu
  in_progress --> in_progress : tự lưu
  in_progress --> submitted : học sinh nộp
  in_progress --> submitted : quá hạn (tự chốt)
  submitted --> submitted : giáo viên sửa đáp án, chấm lại
```

### 5.4. Khách và tư vấn

```mermaid
sequenceDiagram
  actor KH as Khách
  participant API as Worker API
  actor GV as Giáo viên

  GV->>API: tạo link hoặc mã QR cho một đề
  KH->>API: mở link, nhập tên và SĐT, đồng ý
  API-->>KH: cookie phiên khách riêng
  KH->>API: làm và nộp
  API-->>KH: điểm, nhận xét, nút Zalo
  KH->>API: yêu cầu gọi tư vấn
  GV->>API: xem danh sách khách, cập nhật trạng thái
```

### 5.5. Đánh thức database

Neon ngủ sau 5 phút không dùng. Cron chạy mỗi 4 phút và **đọc lịch từ R2 trước**, để không đánh thức database khi không cần.

```mermaid
flowchart TD
  A["Cron mỗi 4 phút"] --> B["Đọc lịch mở đề từ R2"]
  B --> C{"18h–23h giờ VN,<br/>hoặc sắp tới giờ mở đề?"}
  C -->|Không| Z["Dừng, để database ngủ"]
  C -->|Có| D["select 1"]
  D --> E["Buổi tối: ghi lại lịch"]
  E --> F["Chốt tối đa 100 bài quá hạn"]
```

## 6. CI và deploy

```mermaid
flowchart TB
  P["push / pull request"] --> CI["CI: typecheck · test · build"]
  CI --> M["merge vào main"]
  M --> BTN["Bấm Run workflow"]
  BTN --> T["typecheck · test · build"]
  T --> MIG["migrate database"]
  MIG --> BF["bổ sung chỉ mục tìm kiếm"]
  BF --> ACC["tạo giáo viên nếu chưa có"]
  ACC --> DEP["wrangler deploy"]
```

Migration chạy **trước** khi code mới lên, nên mỗi migration phải tương thích với phiên bản đang chạy. Chi tiết và rollback: [deploy.md](deploy.md).

## 7. Bảo mật

| Lớp | Biện pháp |
|---|---|
| Xác thực | Ba loại tách biệt: phiên đăng nhập (cookie), khoá API (chỉ cho công cụ, lưu dạng băm), phiên khách (cookie riêng) |
| Mật khẩu | Lưu dạng băm; mật khẩu tạm bắt buộc đổi ở lần đăng nhập đầu |
| Phân quyền | Kiểm ở từng route theo vai trò và quyền sở hữu |
| Request | Giới hạn kích thước, chống CSRF, giới hạn tần suất đăng nhập và đăng ký |
| Chống bot | Turnstile ở form đăng ký và form khách (bật khi đã cấu hình khoá) |
| Trình duyệt | `nosniff`, chặn nhúng khung |
| Đề thi | Đáp án không gửi xuống trước khi quy tắc hiển thị cho phép |
| Chi phí | Chặn tải lên khi R2 gần 10 GB |
