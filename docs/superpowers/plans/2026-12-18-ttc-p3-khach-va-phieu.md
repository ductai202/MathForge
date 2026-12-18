# TTC P3: Khách và phễu — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thầy Long tạo link khách (A: mời 1 người, B: công khai mỗi SĐT 1 lần) cho một đề đã xuất bản. Khách không cần tài khoản: mở link trên điện thoại, nhập họ tên, SĐT, lớp, trường rồi làm bài bằng đúng giao diện làm bài của học sinh (đồng hồ máy chủ, tự lưu, vào lại làm tiếp). Khách xem điểm, mức đánh giá, điểm mạnh/yếu theo chuyên đề và bấm "Gọi lại tư vấn cho tôi". Thầy xem danh sách khách, lọc, đánh dấu đã gọi, và chỉnh nội dung kêu gọi tư vấn ở màn Cài đặt.

**Architecture:** Giữ nguyên kiến trúc P1/P2 (một Worker Hono, Neon qua Drizzle, SPA Vite).
- **Lượt làm của khách dùng lại toàn bộ máy móc P2.** Mỗi link khách có một assignment "ẩn" (`assignments.audience = 'guests'`, không có target) mang cấu hình làm bài. Bảng `attempts` được tổng quát hoá về chủ sở hữu: `student_id` thành nullable, thêm `guest_id`, CHECK đúng một trong hai khác null. Nhờ vậy `finalizeAttempt`, `finalizeExpired`, `buildAttemptView`, `buildResult`, `regradeQuestion`, trộn câu và chấm điểm chạy cho khách mà không nhân bản code.
- **Quy tắc hiện đáp án của link** ánh xạ thẳng vào `assignments.reveal`: "Hiện đáp án sau khi nộp" → `after_submit`, không thì `never`. `buildResult` không cần nhánh riêng cho khách.
- **Khách được nhận diện bằng cookie** `ttc_guest` (HttpOnly, token 32 byte, DB chỉ lưu SHA-256), `Path=/api/v1/public/k/<code>`. Mất cookie thì nhập lại đúng SĐT để làm tiếp lượt đang dở.
- **Web:** `TestSession` của `TakeTest.tsx` nhận một bộ endpoint (`AttemptEndpoints`) thay vì gọi cứng `/attempts/:id`, nên trang làm bài của khách là cùng component với học sinh.
- **Kiểu payload mới** khai báo một lần ở `packages/core/src/api-types.ts` (Task 2). Sau Task 2, luồng web làm song song với luồng API bằng `mockApi`.

**Tech Stack:** như P2: TypeScript 5, Hono 4, Drizzle (PGlite khi test), React 19, React Router 7, TanStack Query 5, Tailwind 4, Vitest và Testing Library. **Một dependency mới:** `qrcode-generator` (MIT, không có dependency con, khoảng 20 KB, chỉ tải động khi giáo viên bấm "Mã QR"; tự viết bộ mã hoá QR kèm Reed–Solomon tốn vài trăm dòng mà không có lợi gì).

**Spec:** `docs/superpowers/specs/2026-12-16-toan-thuc-chien-design.md` (§2 mục tiêu link A/B, §7 chấm điểm, §8 phần guest và quy tắc "1 lần" A+B, §8 tự lưu, §9 `guest_links`/`guests`, §10 bảo mật, §12 dòng P3)

**Design:** `docs/design/`, các màn có cột phase P3 trong `docs/design/README.md`: `KhachVao`, `KhachKetQua`, `KhachLinkDaDung`, `GvLinkKhach`, `GvDanhSachKhach`, `GvCaiDat`, cùng `GvSidebar` (nhóm KHÁCH, mục Cài đặt), `GvTongQuan` (thẻ "Khách mới 7 ngày", việc "Khách chưa được liên hệ", dòng "Link khách: …"), và `HsLamBai`/`HsNopBai` (khách dùng lại màn làm bài).

**Phụ thuộc:** plan này giả định nhánh `ttc-p2-hardening` đã merge: bảng `auth_throttle` (migration `0003`) và `apps/api/src/auth/throttle.ts` với `LIMITS`, `throttleKey(limit, value)`, `consume(db, checks, now)`, `hit(db, key, limit, now)`, `blockedFor(db, key, limit, now)`, `clientIp(c)`, `tooMany(c, retryAfterSec)`. Migration của P3 vì vậy là `0004`. Nếu chữ ký helper khác lúc thực hiện thì điều chỉnh theo helper thật, giữ nguyên ngưỡng ghi ở Global Constraints.

## Global Constraints

- Mọi ràng buộc trong Global Constraints của plan P1 và P2 vẫn áp dụng: TypeScript strict, Worker không dùng API của Node, ≤ 10 ms CPU mỗi lượt gọi, lỗi dạng `{ "error": "<snake_case>" }`, giao diện tiếng Việt và làm theo `docs/design/`, mã định danh tiếng Anh.
- **Đáp án và lời giải không bao giờ có trong payload gửi khách**, trừ trang kết quả của link bật "Hiện đáp án sau khi nộp". Các khoá bị loại: `answer`, `accept`, `solution`, `videoUrl`. Payload làm bài đi qua `apps/api/src/attempts/view.ts`, payload kết quả đi qua `buildResult`.
- **Giờ do máy chủ quyết định**, như P2: `deadline_at = started_at + durationMinutes` (assignment của link không có `due_at`), nhận lưu/nộp tới `deadline_at + 30 giây`, quá mốc thì chốt `auto_submitted = true`.
- **Quy tắc "1 lần" (spec §8, đã chốt):**
  - Loại A `invite`: mã mời hết hiệu lực khi lượt làm đầu tiên được nộp hoặc hết giờ. Khi đã có một khách bắt đầu, SĐT khác nhận 410 `link_used`.
  - Loại B `public`: mỗi cặp (link, SĐT đã chuẩn hoá) có đúng 1 lượt làm. Ràng buộc bằng unique `(link_id, phone)` ở DB.
  - Vào lại giữa chừng (cookie, hoặc nhập lại đúng SĐT) thì tiếp tục **đúng lượt cũ**, đồng hồ vẫn chạy.
  - Link hết hạn hoặc bị khoá chỉ chặn lượt mới. Lượt đang làm vẫn lưu và nộp được tới `deadline_at + 30 giây`. Khách đã nộp vẫn xem lại được kết quả.
- SĐT chuẩn hoá bằng `normalizePhone` của core. Hiển thị cho khách ở dạng che `maskPhone` (`"0987654321"` → `"0987 xxx 321"`), cho giáo viên ở dạng `formatPhone`. **SĐT khách chỉ trả về cho giáo viên sở hữu link.** Không đặt SĐT hay tên vào URL (kể cả query string).
- Giới hạn đầu vào của khách (sau `trim` và NFC): `name` 2–80 ký tự, `grade` ≤ 20, `school` ≤ 120, ký tự điều khiển (U+0000–U+001F, U+007F) bị loại. `src` chỉ nhận `/^[A-Za-z0-9._-]{1,64}$/`, sai định dạng thì lưu `null` (không báo lỗi).
- **Giới hạn tần suất** (thêm vào `LIMITS` của `throttle.ts`):
  - `guestMiss`: `{ prefix: "guest:miss:ip", max: 30, windowMs: 15 phút }`, cộng mỗi lần tra mã link không tồn tại. Bị chặn thì mọi request `/public/k/*` từ IP đó nhận 429.
  - `guestStart`: `{ prefix: "guest:start:ip", max: 60, windowMs: 60 phút }`, cộng mỗi lần gọi start (60 vì cả lớp làm test đầu vào thường chung một IP).
  - `guestCallback`: `{ prefix: "guest:cb:ip", max: 10, windowMs: 60 phút }`.
- Mã link: loại `invite` là `m-` cộng 8 ký tự ngẫu nhiên từ bảng `[A-Za-z0-9]` (khoảng 47 bit). Loại `public` là slug ASCII của tên link (tối đa 24 ký tự, rỗng thì `de`) cộng `-` và 4 ký tự `[a-z0-9]`, ví dụ `test-hsa-thang-12-x7k2`. Mã nhận vào phải khớp `/^[A-Za-z0-9-]{4,48}$/`, không thì coi như không tồn tại. Ngẫu nhiên lấy từ `crypto.getRandomValues` (qua `AppDeps.rand` để test cố định).
- Cookie khách `ttc_guest`: HttpOnly, Secure, SameSite=Lax, `Path=/api/v1/public/k/<code>`, `Max-Age` 30 ngày, giống cờ của `ttc_session`. Server dev tự bỏ cờ Secure như với cookie phiên.
- Lời đồng ý liên hệ là câu hiển thị ở `KhachVao`: `"Thông tin chỉ dùng để <thầy Long> liên hệ tư vấn."` (`<thầy Long>` là `teacherRef(displayName)`). Bấm "Bắt đầu làm bài" là đồng ý. Server lưu `consent_at` và nguyên văn câu vào `consent_text`.
- **Mức đánh giá** theo `p = score / maxScore * 100`: `p ≥ 80` "Giỏi", `p ≥ 60` "Khá", `p ≥ 40` "Trung bình", còn lại "Cần cố gắng" (31/50 = 62% là "Khá" như design).
- **Điểm mạnh/cần cải thiện** theo tag: chỉ xét tag có `total ≥ 2`. Tỉ lệ đúng `≥ 0,6` là "Tốt", dưới đó là "Cần cải thiện". Hiện tối đa 2 dòng "Tốt" (tỉ lệ cao nhất) rồi tối đa 2 dòng "Cần cải thiện" (tỉ lệ thấp nhất). Bằng nhau thì xếp theo thứ tự tag xuất hiện. Tag hiển thị nguyên văn như P2.
- Trạng thái khách: `new` "Chưa liên hệ", `wants_callback` "Muốn tư vấn", `called_enrolled` "Đã gọi · đăng ký lớp", `called_pending` "Đã gọi · chưa chốt". Số "chưa được liên hệ" ở Tổng quan là `new + wants_callback`. Chip "Chưa liên hệ" ở danh sách khách chỉ lọc `new`.
- Nút "Xuất Excel" ở `GvDanhSachKhach` là P4: P3 không render nút này.
- Giao diện khách dùng khung điện thoại 390px (`MobileFrame`), vùng bấm ≥ 44px, nút chính cao 52px. Mọi trang khách phải dùng được ở viewport 390×844.
- Không đưa nội dung đề thật vào test hay fixture. Dùng `makeBundle` của test API.

## Review Focus

1. **Bấm "Bắt đầu" hai lần, hoặc hai tab cùng bắt đầu một SĐT.** Phải chỉ có 1 khách và 1 attempt, request thua nhận lại đúng `attemptId` đó (200, `resumed: true`), không có lỗi 500 do unique. Test ở Task 5 (`Promise.all`, cả link công khai lẫn link mời với hai SĐT khác nhau).
2. **Khách xoá dữ liệu trình duyệt hoặc đổi máy giữa bài.** Nhập lại đúng SĐT thì tiếp tục đúng attempt cũ, `deadlineAt` giữ nguyên, câu đã lưu còn nguyên; cookie cũ bị thay. Test ở Task 5 và Task 14.
3. **SĐT gõ kiểu khác nhau** (`+84 987 654 321`, `84987654321`, `0987.654.321`). Phải được coi là cùng một SĐT: lần hai bị chặn với 409 `already_submitted` và màn "Bạn đã làm đề này rồi". Test ở Task 5.
4. **Link hết hạn hoặc bị khoá khi khách đang làm.** Khách vẫn lưu và nộp được tới `deadline_at + 30 giây`, xem được kết quả; SĐT mới nhận 410. Test ở Task 6.
5. **Đầu vào xấu từ Internet:** tên 5.000 ký tự, tên chứa `<img src=x onerror=alert(1)>`, dò mã link. Tên quá dài nhận 400; tên có thẻ HTML hiển thị nguyên văn (không thành phần tử) ở danh sách khách; sau 30 mã sai từ một IP thì nhận 429. Test ở Task 5 và Task 12.

---

## File Structure

```
packages/core/src/{guest,api-types,phone}.ts · test/guest.test.ts · test/phone.test.ts (thêm maskPhone)
apps/api/src/db/schema.ts (+guest_links, guests, teacher_settings; attempts.guest_id; assignments.audience) · drizzle/0004_*.sql
apps/api/src/attempts/ops.ts (mới: createAttempt, saveAnswers, submitAttempt) · attempts/{view,result}.ts (sửa)
apps/api/src/guests/{codes,links,session,result}.ts · src/settings/load.ts · src/auth/throttle.ts (+3 LIMITS)
apps/api/src/routes/{guest-links,guest-public,guests,settings}.ts · routes/{attempts,me,assignments,teacher,auth,public}.ts (sửa)
apps/api/test/{schema-p3,attempt-ops,guest-links,guest-public,guest-attempt,guests,settings,e2e-p3}.test.ts · test/{helpers,harness}.ts (+seed)
apps/web/src/lib/{guest,qr,format}.ts · src/lib/teacher-errors.ts (maskPhone chuyển sang core)
apps/web/src/pages/student/{TakeTest,Result}.tsx (tách TestSession, ReviewSection)
apps/web/src/pages/guest/{Entry,LinkUsed,GuestTest,GuestResult}.tsx · components/guest/CtaBox.tsx
apps/web/src/pages/teacher/{GuestLinks,Guests,Settings,Overview,Assign,Layout}.tsx · components/TeacherSidebar.tsx · components/teacher/QrDialog.tsx
apps/web/src/pages/auth/Register.tsx · pages/student/Account.tsx (trạng thái active khi tự duyệt)
apps/api/scripts/dev-server.ts · docs/{progress,runbook}.md · docs/design/README.md · docs/design/GvLinkKhach.dc.html (ô "Tên link")
```

**Thứ tự và làm song song:** Task 1 rồi Task 2 phải xong trước (schema và kiểu payload). Sau đó:
- **Luồng API:** Task 3 → 4 → 5 → 6 → 7 → 8. Các task cùng sửa `app.ts`, `harness.ts` nên làm tuần tự.
- **Luồng web:** Task 9 → 10, và (11, 12, 13) sau Task 9. Các task web cùng sửa `router.tsx` và `Layout.tsx` nên merge lần lượt; test bằng `mockApi`, không cần API thật.

Task 14 chạy sau cùng.

---

### Task 1: Schema P3 và tổng quát hoá chủ sở hữu attempt

**Files:**
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/attempts/view.ts` (chặn `studentId` null), `apps/api/test/helpers.ts`
- Create: `apps/api/drizzle/0004_*.sql` (sinh bằng `pnpm --filter @ttc/api exec drizzle-kit generate`, rồi đọc lại SQL), `apps/api/test/schema-p3.test.ts`

**Interfaces:**
- Consumes: schema P2, `auth_throttle` của P2-hardening.
- Produces, DB (dùng `id()`, `ts()`, `jsonb()` sẵn có):
  - `assignments`: thêm `audience text not null default 'students'`, check `audience in ('students','guests')`.
  - `guest_links` (`guestLinks`): `id`, `teacherId → users`, `assignmentId → assignments (restrict) unique`, `name text not null`, `code text not null unique`, `kind text not null`, `showAnswers bool not null`, `expiresAt ts not null`, `lockedAt ts null`, `openCount int not null default 0`, `createdAt`. Check `kind in ('invite','public')`. Index `(teacherId)`.
  - `guests`: `id`, `linkId → guest_links (cascade)`, `teacherId → users` (chép từ link, để lọc theo giáo viên không cần join), `name`, `phone text not null`, `grade null`, `school null`, `src null`, `consentAt ts not null`, `consentText text not null`, `status text not null default 'new'`, `callbackRequestedAt ts null`, `contactedAt ts null`, `resumeTokenHash text not null unique`, `createdAt`. Unique `guests_link_phone` trên `(linkId, phone)`. Index `(teacherId, createdAt)`. Check `status in ('new','wants_callback','called_enrolled','called_pending')`.
  - `attempts`: `studentId` bỏ `notNull`; thêm `guestId uuid null → guests (cascade)`; check `attempts_owner_check`: `(student_id is null) <> (guest_id is null)`; unique index `attempts_one_per_guest` trên `(guestId)` với điều kiện `guest_id is not null`. Giữ nguyên `attempts_one_open` và `attempts_assignment_student_no`: Postgres coi NULL là khác nhau nên hai index này không chặn attempt của khách.
  - `teacher_settings` (`teacherSettings`): `teacherId uuid PK → users (cascade)`, `ctaTitle text null`, `ctaBody text null`, `zaloUrl text null`, `facebookUrl text null`, `logoAssetId uuid null → assets`, `defaultShuffle bool not null default true`, `defaultRevealAfterDue bool not null default true`, `defaultAutoApprove bool not null default false`, `updatedAt`. Thiếu dòng nghĩa là dùng mặc định (Task 5).
- Produces, test API:
  - `seedGuestLink(db, teacherId, {examId, kind?, showAnswers?, expiresAt?, code?, name?, durationMinutes?})`, trả `{id, code, assignmentId}`. Tạo cả assignment ẩn (`audience: 'guests'`, `mode: 'test'`, `reveal` theo `showAnswers`).
- **Rủi ro migration với dữ liệu có sẵn** (ghi vào message commit và `docs/runbook.md` ở Task 14):
  - `ALTER COLUMN student_id DROP NOT NULL` và `ADD COLUMN guest_id` (nullable, không default) chỉ đổi metadata, không ghi lại bảng.
  - `ADD COLUMN audience ... DEFAULT 'students'` dùng fast default của Postgres ≥ 11, không ghi lại bảng.
  - Hai CHECK mới quét `attempts` và `assignments` một lần. Mọi dòng P2 có `student_id` khác null, `guest_id` null và `audience = 'students'` nên đều hợp lệ.
  - drizzle-kit có thể sinh FK `attempts.guest_id → guests` trước `CREATE TABLE guests`. Đọc lại SQL và sửa thứ tự nếu cần.
  - Quay lui chỉ an toàn khi chưa có khách nào: `SET NOT NULL` sẽ lỗi nếu đã có attempt của khách.

- [ ] **Step 1: Viết test thất bại** `schema-p3.test.ts`:
  - **Nâng cấp DB có dữ liệu P2:** tạo PGlite, chạy lần lượt `0000`–`0003` (đọc file `.sql`, bỏ `--> statement-breakpoint`, `client.exec`), chèn 1 teacher, 1 student, 1 exam, 1 assignment, 1 attempt `submitted` bằng SQL thô, rồi chạy `0004`. Attempt còn nguyên với `guest_id` null, assignment có `audience = 'students'`.
  - attempt có cả `studentId` lẫn `guestId` thì lỗi check; attempt không có cả hai cũng lỗi check;
  - 2 attempt cùng `guestId` thì lần hai lỗi unique;
  - 2 khách cùng `(linkId, phone)` thì lần hai lỗi unique; cùng SĐT ở hai link khác nhau thì chèn được;
  - xoá link thì khách và attempt của khách bị xoá theo (cascade); xoá exam còn link thì lỗi FK (qua assignment `restrict`);
  - `guest_links.kind = 'other'` thì lỗi check;
  - `seedGuestLink` tạo assignment với `audience = 'guests'` và không có dòng `assignment_targets` nào.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- schema-p3`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Sửa schema, sinh migration `0004`, đọc lại SQL. Sửa các chỗ TypeScript báo lỗi vì `attempts.studentId` thành `string | null` bằng guard tối thiểu (ví dụ `classNameFor` trả `null` khi `studentId` null). Không đổi hành vi P2.
- [ ] **Step 4:** Chạy `pnpm -r test && pnpm -r typecheck`. Kết quả mong đợi: PASS, gồm toàn bộ test P1 và P2.
- [ ] **Step 5:** Commit `feat(db): P3 schema (guest_links, guests, teacher_settings) + attempt owner student|guest`.

---

### Task 2: Kiểu payload P3 và helper khách ở core

**Files:**
- Create: `packages/core/src/guest.ts`, `packages/core/test/guest.test.ts`
- Modify: `packages/core/src/{api-types,phone,index}.ts`, `packages/core/test/phone.test.ts`, `apps/web/src/lib/teacher-errors.ts` (re-export `maskPhone` từ core), `apps/web/test/maskPhone.test.ts` (import từ core)

**Interfaces:**
- Consumes: `ResultView`, `TeacherOverview` (P2).
- Produces, hàm:
  - `maskPhone(p: string): string` chuyển từ web vào `phone.ts`, giữ nguyên hành vi: `"0987654321"` → `"0987 xxx 321"`, chuỗi không phải 10 chữ số thì trả nguyên.
  - Trong `guest.ts`:
    - `guestLevel(score: number, maxScore: number): GuestLevel`, theo Global Constraints. `maxScore = 0` thì trả "Cần cố gắng".
    - `tagVerdicts(byTag: ResultView["byTag"]): GuestTagVerdict[]`, theo Global Constraints.
    - `teacherRef(displayName: string): string`: viết thường chữ đầu, `"Thầy Long"` → `"thầy Long"`.
    - `consentText(teacherName: string): string`, trả `` `Thông tin chỉ dùng để ${teacherRef(teacherName)} liên hệ tư vấn.` ``.
    - `GUEST_STATUS_LABEL: Record<GuestStatus, string>` với 4 nhãn ở Global Constraints.
    - `DEFAULT_CTA: { title: string; body: string }` = `{ title: "Muốn tăng điểm nhanh hơn?", body: "Thầy sẽ gọi tư vấn lộ trình riêng dựa trên bài làm này — miễn phí, không ràng buộc." }`.
- Produces, `api-types.ts` (hợp đồng API ↔ web, tên và trường phải đúng):

```ts
export type GuestLinkKind = "invite" | "public";
export type GuestLinkStatus = "open" | "used" | "expired" | "locked";
export type GuestStatus = "new" | "wants_callback" | "called_enrolled" | "called_pending";
export type GuestLevel = "Giỏi" | "Khá" | "Trung bình" | "Cần cố gắng";
export type GuestCta = { title: string; body: string; zaloUrl: string | null; facebookUrl: string | null };
export type GuestLinkSummary = { id: string; name: string; code: string; kind: GuestLinkKind; examId: string; examTitle: string;
  showAnswers: boolean; expiresAt: string; status: GuestLinkStatus; openCount: number; attemptCount: number;
  callbackCount: number; createdAt: string };
export type GuestLinkCreate = { examId: string; name: string; kind: GuestLinkKind; expiresAt: string; showAnswers: boolean };
export type GuestMine =
  | { state: "in_progress"; attemptId: string; deadlineAt: string }
  | { state: "submitted"; attemptId: string; maskedPhone: string; submittedAt: string };
export type GuestLinkState = {
  link: { code: string; kind: GuestLinkKind; status: GuestLinkStatus; examTitle: string; questionCount: number;
    durationMinutes: number; teacherName: string; logoUrl: string | null; consentText: string; cta: GuestCta };
  mine: GuestMine | null };
export type GuestStartBody = { name: string; phone: string; grade?: string; school?: string; src?: string };
export type GuestStartResult = { attemptId: string; resumed: boolean };
export type GuestAlreadySubmitted = { error: "already_submitted"; maskedPhone: string; submittedAt: string };
export type GuestTagVerdict = { tag: string; verdict: "good" | "improve"; correct: number; total: number };
export type GuestResultView = { result: ResultView; guestName: string; level: GuestLevel; strengths: GuestTagVerdict[];
  showAnswers: boolean; cta: GuestCta; teacherName: string; callbackRequested: boolean };
export type GuestRow = { id: string; name: string; phone: string; school: string | null; grade: string | null;
  linkId: string; linkName: string; src: string | null; attemptId: string | null; score: number | null;
  maxScore: number | null; startedAt: string; submittedAt: string | null; status: GuestStatus; callbackRequestedAt: string | null };
export type GuestListView = { total: number; counts: { all: number; wants_callback: number; new: number };
  page: number; pageSize: number; rows: GuestRow[] };
export type TeacherDefaults = { shuffle: boolean; revealAfterDue: boolean; autoApprove: boolean };
export type TeacherSettings = { displayName: string; username: string; logoUrl: string | null; cta: GuestCta; defaults: TeacherDefaults };
export type TeacherSettingsInput = { displayName: string; logoAssetId?: string | null; cta: GuestCta; defaults: TeacherDefaults };
```

  - `TeacherOverview` thêm `guests: { new7d: number; uncontacted: number }` và `openGuestLinks: GuestLinkSummary[]`.

- [ ] **Step 1: Viết test thất bại** `guest.test.ts`:
  - `guestLevel(31, 50)` là `"Khá"`; `(40, 50)` là `"Giỏi"`; `(20, 50)` là `"Trung bình"`; `(19.5, 50)` là `"Cần cố gắng"`; `(0, 0)` là `"Cần cố gắng"`;
  - `tagVerdicts([{tag:"a",correct:4,total:5},{tag:"b",correct:1,total:4},{tag:"c",correct:1,total:1},{tag:"d",correct:3,total:5},{tag:"e",correct:2,total:2},{tag:"f",correct:0,total:3}])` trả đúng thứ tự `e (good), a (good), f (improve), b (improve)`, không có `c` (total < 2) và không có `d` (good nhưng đã đủ 2);
  - `consentText("Thầy Long")` là `"Thông tin chỉ dùng để thầy Long liên hệ tư vấn."`;
  - `phone.test.ts`: `maskPhone("0987654321")` là `"0987 xxx 321"`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/core test`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết `guest.ts`, thêm kiểu vào `api-types.ts`, export tất cả từ `@ttc/core`. Web giữ `export { maskPhone } from "@ttc/core"` trong `teacher-errors.ts` để không phải sửa chỗ import cũ.
- [ ] **Step 4:** Chạy `pnpm -r test && pnpm -r typecheck`. Kết quả mong đợi: PASS. Nếu typecheck của API hoặc web báo `TeacherOverview` thiếu trường thì tạm trả `guests: {new7d: 0, uncontacted: 0}, openGuestLinks: []` ở `routes/teacher.ts` và sửa fixture web; Task 7 làm thật.
- [ ] **Step 5:** Commit `feat(core): P3 guest api types, level banding, tag verdicts, maskPhone`.

---

### Task 3: Tách thao tác attempt dùng chung, kết quả cho khách, lọc assignment ẩn

**Files:**
- Create: `apps/api/src/attempts/ops.ts`, `apps/api/test/attempt-ops.test.ts`
- Modify: `apps/api/src/routes/{attempts,me,assignments,teacher}.ts`, `apps/api/src/attempts/result.ts`

**Interfaces:**
- Consumes: `finalizeAttempt`, `finalizeExpired`, `isExpired`, `buildQuestionOrder`, `buildChoiceOrders`, `examMaxScores`, `buildAttemptView` (P2); bảng `guests`, `assignments.audience` (Task 1).
- Produces, trong `ops.ts` (chuyển nguyên logic từ route P2 sang, route P2 chỉ còn gọi hàm):
  - `type AttemptOwner = { studentId: string } | { guestId: string }`
  - `createAttempt(db: Db, asg: AssignmentRow, owner: AttemptOwner, attemptNo: number, now: Date, rand: () => number): Promise<string>`. Dựng `questionOrder`, `choiceOrders`, `deadlineAt` và `maxScore` như `POST /me/assignments/:id/attempts` của P2, insert và trả `attemptId`. Lỗi unique ném nguyên cho bên gọi xử lý. Nhận được `tx` (ép kiểu như cách P2 truyền `tx as unknown as Db`).
  - `saveAnswers(db: Db, a: AttemptRow, body: unknown, now: Date): Promise<{ ok: true; savedAt: string } | { error: "invalid_body" | "attempt_closed" | "already_checked" }>`. Gồm kiểm tra body, gộp theo số câu, transaction `for update`, luật practice `already_checked`, và chốt khi quá hạn, đúng như `PUT /attempts/:id/answers` của P2.
  - `submitAttempt(db: Db, a: AttemptRow, now: Date): Promise<{ attemptId: string; status: "submitted"; score: number; maxScore: number; autoSubmitted: boolean }>`
  - `studentAudience: SQL` bằng `eq(assignments.audience, "students")`.
- Produces, `result.ts`:
  - `Viewer = { role: "teacher" | "student"; id: string } | { role: "guest"; guestId: string }`.
  - `buildResult` đổi `innerJoin(users)` thành `leftJoin(users)` cộng `leftJoin(guests)`. `studentName` là `coalesce(users.display_name, guests.name)`. Người xem là khách chỉ thấy attempt có `guestId` của mình. Quy tắc `reveal` của khách giống học sinh (`after_submit` → `"full"`, `never` → `"score_only"`).
- Produces, thay đổi hành vi P2 (chỉ thêm bộ lọc `studentAudience`):
  - `listAssignments` và `GET /classes/:id/assignments` không trả assignment ẩn.
  - `owned()` trong `routes/assignments.ts` không nhận assignment ẩn: scores, PATCH, DELETE của assignment ẩn trả 404.
  - `GET /teacher/overview`: `openAssignments` và `submissions7d`/`submissionsPrev7d` chỉ tính assignment của học sinh.
  - `POST /exams/:id/unpublish` và `DELETE /exams/:id` vẫn trả 409 `exam_assigned` khi đề có link khách (assignment ẩn vẫn là assignment). Đây là hành vi mong muốn.

- [ ] **Step 1: Viết test thất bại** `attempt-ops.test.ts`:
  - `createAttempt` với `{guestId}` trên assignment ẩn `durationMinutes: 75` tạo attempt có `studentId` null, `deadlineAt = now + 75 phút`, `maxScore` bằng tổng điểm đề;
  - `saveAnswers` rồi `submitAttempt` trên attempt của khách cho `score` đúng như chấm của học sinh (dùng lại tình huống điểm `1 + 0 + 0.5` của P2);
  - `saveAnswers` với `{answers: [{number: 999}]}` trả `{error: "invalid_body"}`; ở `deadline + 31 giây` trả `{error: "attempt_closed"}` và attempt đã được chốt `autoSubmitted`;
  - `buildResult(db, id, {role: "guest", guestId})` trả `studentName` bằng tên khách; với `guestId` khác trả `null`; assignment `reveal: "never"` cho `reveal: "score_only"`, `questions` rỗng và `byTag` vẫn có số liệu;
  - giáo viên sở hữu link gọi `buildResult(..., {role: "teacher", id})` trên attempt của khách nhận `"full"`;
  - `GET /assignments` của giáo viên có 1 assignment thường và 1 link khách chỉ trả 1 phần tử; `GET /assignments/<id ẩn>/scores` nhận 404;
  - `GET /teacher/overview`: bài nộp của khách trong 7 ngày không làm tăng `submissions7d`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- attempt-ops`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết `ops.ts` bằng cách **chuyển** code từ `routes/attempts.ts` và `routes/me.ts` (không chép thành hai bản). Sửa `result.ts`, thêm bộ lọc `studentAudience`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS, gồm `attempts`, `practice-result`, `scores`, `e2e-p2` không phải sửa.
- [ ] **Step 5:** Commit `refactor(api): shared attempt ops (create/save/submit), guest viewer in buildResult, hide guest assignments`.

---

### Task 4: API giáo viên: tạo, liệt kê, khoá link khách

**Files:**
- Create: `apps/api/src/guests/{codes,links}.ts`, `apps/api/src/routes/guest-links.ts`, `apps/api/test/guest-links.test.ts`
- Modify: `apps/api/src/app.ts` (gắn `/guest-links`)

**Interfaces:**
- Consumes: `studentAudience` (Task 3), bảng `guestLinks`, `guests`, `teacherSettings` (Task 1), `GuestLinkSummary`, `GuestLinkCreate` (Task 2).
- Produces, hàm:
  - `inviteCode(rand: () => number): string` và `publicCode(name: string, rand: () => number): string`, theo Global Constraints. `slugify` bỏ dấu tiếng Việt (NFD rồi bỏ dấu kết hợp, `đ` → `d`), chữ thường, ký tự khác `[a-z0-9]` thành `-`, gộp `-` liên tiếp, bỏ `-` ở hai đầu.
  - `linkStatus(l: { kind: GuestLinkKind; lockedAt: Date | null; expiresAt: Date }, submitted: number, now: Date): GuestLinkStatus`. Thứ tự: `lockedAt` → `"locked"`; `kind = invite` và `submitted > 0` → `"used"`; `expiresAt <= now` → `"expired"`; còn lại `"open"`.
  - `linkSummaries(db: Db, teacherId: string, now: Date, ids?: string[]): Promise<GuestLinkSummary[]>`. Một truy vấn gộp đếm `attemptCount` (attempt của khách đã nộp) và `callbackCount` (khách có `callbackRequestedAt`). Mới nhất trước.
- Produces, route (giáo viên; link của giáo viên khác trả 404 `not_found`):
  - `POST /guest-links` body `GuestLinkCreate`, trả 201 `GuestLinkSummary`.
    - `name` trim, 1–80 ký tự; `kind` sai, `expiresAt` không phải ISO, `expiresAt <= now` hoặc quá `now + 365 ngày`: 400 `invalid_body`.
    - Đề không thuộc giáo viên: 404 `not_found`. Đề chưa xuất bản: 409 `exam_not_published`. Đề không có `durationMinutes`: 409 `exam_no_duration`.
    - Trong một transaction: tạo assignment ẩn (`audience: 'guests'`, `mode: 'test'`, `durationMinutes` của đề, `opensAt = now`, `dueAt = null`, `maxAttempts = null`, `shuffleQuestions = shuffleChoices = defaults.shuffle` từ `teacher_settings` (thiếu dòng thì `true`), `reveal = showAnswers ? 'after_submit' : 'never'`), rồi tạo link. Trùng `code` thì sinh lại, tối đa 3 lần.
    - Trước khi tạo gọi `finalizeExpired(db, {teacherId}, now)` để số liệu đúng.
  - `GET /guest-links` trả `GuestLinkSummary[]`.
  - `POST /guest-links/:id/lock` trả 204, idempotent (đã khoá thì giữ `lockedAt` cũ).

- [ ] **Step 1: Viết test thất bại** `guest-links.test.ts`:
  - `inviteCode` chạy 50 lần: mỗi kết quả khớp `/^m-[A-Za-z0-9]{8}$/`; `publicCode("Test HSA tháng 12", rand cố định)` khớp `/^test-hsa-thang-12-[a-z0-9]{4}$/`; `publicCode("!!!", …)` bắt đầu bằng `de-`;
  - `linkStatus`: link mời có 1 bài nộp là `"used"`; link công khai có 1 bài nộp, còn hạn là `"open"`; quá hạn là `"expired"`; đã khoá và quá hạn là `"locked"`;
  - tạo link công khai đề đã xuất bản: 201, `status: "open"`, `openCount: 0`, `attemptCount: 0`; assignment ẩn có `reveal: "after_submit"`; tạo với `showAnswers: false` thì assignment có `reveal: "never"`;
  - giáo viên có `teacher_settings.defaultShuffle = false` thì assignment ẩn có `shuffleQuestions: false`;
  - đề nháp nhận 409 `exam_not_published`; `expiresAt` ở quá khứ nhận 400; `name` 81 ký tự nhận 400;
  - giáo viên B gọi `POST /guest-links/<link A>/lock` nhận 404; `GET /guest-links` của B rỗng; B tạo link với đề của A nhận 404;
  - `lock` hai lần đều 204 và `status` là `"locked"`;
  - sau khi tạo link, `POST /exams/:id/unpublish` của đề đó nhận 409 `exam_assigned`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- guest-links`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): guest links (create, list, lock) backed by hidden assignments`.

---

### Task 5: API công khai: trạng thái link, bắt đầu, vào lại giữa chừng

**Files:**
- Create: `apps/api/src/guests/session.ts`, `apps/api/src/settings/load.ts`, `apps/api/src/routes/guest-public.ts`, `apps/api/test/guest-public.test.ts`
- Modify: `apps/api/src/auth/throttle.ts` (thêm `guestMiss`, `guestStart`, `guestCallback`), `apps/api/src/app.ts` (gắn `/public/k`), `apps/api/test/harness.ts`

**Interfaces:**
- Consumes: `createAttempt` (Task 3), `linkStatus` (Task 4), `normalizePhone`, `maskPhone`, `consentText`, `DEFAULT_CTA`, `GuestLinkState`, `GuestStartBody`, `GuestStartResult`, `GuestAlreadySubmitted` (Task 2), `randomToken`, `sha256Hex` (P1), helper throttle (P2-hardening).
- Produces, hàm:
  - `loadSettings(db: Db, teacherId: string, config: { zaloUrl: string | null }): Promise<{ cta: GuestCta; logoUrl: string | null; defaults: TeacherDefaults }>`. Thiếu dòng hoặc trường null thì dùng `DEFAULT_CTA`, `zaloUrl` lấy `config.zaloUrl`, `logoUrl = null`, defaults `{shuffle: true, revealAfterDue: true, autoApprove: false}`. Có `logoAssetId` thì `logoUrl = "/api/v1/assets/<id>"`.
  - `GUEST_COOKIE = "ttc_guest"`; `setGuestCookie(c, code: string, token: string): void`; `guestFromCookie(c, linkId: string): Promise<GuestRow | null>` (kiểu dòng `typeof guests.$inferSelect`), so khớp SHA-256 của token và `linkId`.
  - `findLink(db: Db, code: string): Promise<{ link: GuestLinkRow; examTitle: string; questionCount: number; durationMinutes: number; teacherName: string } | null>`. Mã sai định dạng trả `null` mà không truy vấn.
  - Trong harness: `guestCookie(res: Response): string` lấy `ttc_guest=…` từ `set-cookie`; `req` nhận thêm header `cf-connecting-ip` qua `o.headers`.
- Produces, route (không cần đăng nhập). Mọi route đầu tiên kiểm tra `blockedFor(guestMiss theo IP)` (bị chặn thì 429 `too_many_attempts`), sau đó tìm link (không có thì cộng `guestMiss` và trả 404 `link_not_found`), rồi gọi `finalizeExpired(db, {assignmentId: link.assignmentId}, now)`.
  - `GET /public/k/:code` trả `GuestLinkState`.
    - `mine` lấy từ cookie: attempt đang làm thì `{state: "in_progress", attemptId, deadlineAt}`, đã nộp thì `{state: "submitted", attemptId, maskedPhone, submittedAt}`.
    - `status` tính bằng `linkStatus`, với `submitted` là số bài khách đã nộp.
    - `mine = null` thì tăng `openCount` lên 1.
    - Payload không có SĐT thô, không có `id` của link hay của giáo viên.
  - `POST /public/k/:code/start` body `GuestStartBody`, xử lý theo thứ tự:
    1. `consume(guestStart theo IP)`. Vượt ngưỡng thì 429.
    2. Kiểm tra body theo Global Constraints; SĐT không chuẩn hoá được hoặc tên sai độ dài thì 400 `invalid_body`.
    3. Mở transaction, `select … for update` dòng `guest_links` (khoá theo link nên hai request đồng thời của cùng link chạy lần lượt).
    4. Đã có khách `(link, phone)`:
       - attempt `in_progress`: sinh token mới, cập nhật `resumeTokenHash`, đặt cookie, trả 200 `{attemptId, resumed: true}`;
       - attempt `submitted`: trả 409 `GuestAlreadySubmitted`.
    5. Link `locked` thì 410 `link_locked`; `expired` hoặc `used` thì 410 `link_expired` / `link_used`.
    6. Link mời đã có khách khác: 410 `link_used`.
    7. Tạo khách (`status: 'new'`, `consentAt = now`, `consentText = consentText(teacherName)`, `src` đã lọc) và `createAttempt(…, {guestId}, 1, …)` trong cùng transaction, đặt cookie, trả 201 `{attemptId, resumed: false}`.
    8. Bắt lỗi unique (`isUniqueViolation`) ngoài transaction: đọc lại khách `(link, phone)` và trả như bước 4.
  - Body không bao giờ chứa token. Token chỉ nằm trong `Set-Cookie`.

- [ ] **Step 1: Viết test thất bại** `guest-public.test.ts` (link công khai và link mời tạo bằng `seedGuestLink`):
  - `GET /public/k/<code>` trả `examTitle`, `questionCount`, `durationMinutes: 90`, `status: "open"`, `consentText` có `"liên hệ tư vấn"`, `mine: null`; gọi 2 lần thì `openCount` của link là 2; `deepKeys(json)` không có `phone`, `teacherId`, `answer`;
  - mã không tồn tại nhận 404 `link_not_found`; mã `"a b"` cũng nhận 404; 31 lần mã sai từ cùng `cf-connecting-ip` thì lần 31 nhận 429, còn IP khác vẫn nhận 404;
  - `start` với `{name: "Trần Gia Bảo", phone: "0987 654 321", grade: "12", src: "fb-thang12"}` nhận 201, có `set-cookie` chứa `ttc_guest=` và `Path=/api/v1/public/k/<code>`, `HttpOnly`; body không có khoá `token`; DB có khách với `phone: "0987654321"`, `src: "fb-thang12"`, `consentAt` khác null;
  - `src: "<script>"` thì lưu `src: null` và vẫn 201;
  - **Review Focus 3:** nộp bài (qua `submitAttempt`), rồi `start` không cookie với `"+84 987.654.321"` nhận 409 `{error: "already_submitted", maskedPhone: "0987 xxx 321", submittedAt}`; với `"84987654321"` cũng vậy;
  - SĐT khác trên link công khai nhận 201 với `attemptId` khác;
  - **Review Focus 2:** `start` rồi gọi lại `start` cùng SĐT, không gửi cookie nhận 200 `{resumed: true}` cùng `attemptId`; `deadlineAt` của attempt không đổi; cookie cũ không còn dùng được (`GET /public/k/<code>` với cookie cũ có `mine: null`), cookie mới có `mine.state = "in_progress"`;
  - **Review Focus 1:** `Promise.all` hai `start` cùng SĐT: DB có đúng 1 khách và 1 attempt, một response 201 và một 200 cùng `attemptId`. Trên link mời, `Promise.all` hai SĐT khác nhau: một 201, một 410 `link_used`;
  - link mời: khách 1 bắt đầu, khách 2 nhận 410 `link_used`; khách 1 nộp xong thì `GET` của người lạ có `status: "used"`;
  - link quá hạn: SĐT mới nhận 410 `link_expired`; link khoá: 410 `link_locked`;
  - **Review Focus 5:** `name` 5.000 ký tự nhận 400 `invalid_body`; `name: "A"` nhận 400; `phone: "12345"` nhận 400;
  - 61 lần `start` từ một IP trong 1 giờ thì lần 61 nhận 429 `too_many_attempts`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- guest-public`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. `start` chỉ băm SHA-256, không băm PBKDF2.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): public guest link state, start, resume by cookie or phone, rate limits`.

---

### Task 6: API công khai: làm bài, nộp, kết quả của khách

**Files:**
- Create: `apps/api/src/guests/result.ts`, `apps/api/test/guest-attempt.test.ts`
- Modify: `apps/api/src/routes/guest-public.ts`

**Interfaces:**
- Consumes: `saveAnswers`, `submitAttempt`, `buildResult` với `{role: "guest"}` (Task 3), `buildAttemptView` (P2), `guestFromCookie`, `findLink`, `loadSettings` (Task 5), `guestLevel`, `tagVerdicts`, `GuestResultView` (Task 2).
- Produces:
  - `buildGuestResult(db: Db, guest: GuestRow, linkCtx: NonNullable<Awaited<ReturnType<typeof findLink>>>, config, now: Date): Promise<GuestResultView>`. `level = guestLevel(score, maxScore)`, `strengths = tagVerdicts(result.byTag)`, `showAnswers = link.showAnswers`, `callbackRequested = guest.callbackRequestedAt != null`.
  - Route, mọi route cần cookie hợp lệ cho đúng link; thiếu hoặc sai thì 401 `guest_unauthorized`. Mọi route đi qua `guestMiss` và `finalizeExpired` như Task 5.
    - `GET /public/k/:code/attempt` trả `AttemptView` (`className: null`, `checked: []`).
    - `PUT /public/k/:code/answers` body `{answers}` như P2. Kết quả của `saveAnswers` ánh xạ: `ok` → 200 `{savedAt, serverNow}`; `invalid_body` → 400; `attempt_closed` → 409 `{error: "attempt_closed", attemptId}`.
    - `POST /public/k/:code/submit` trả 200 như `POST /attempts/:id/submit`.
    - `GET /public/k/:code/result` trả `GuestResultView`. Chưa nộp thì 409 `not_submitted`.
  - Link `locked` hoặc `expired` **không** chặn bốn route trên.

- [ ] **Step 1: Viết test thất bại** `guest-attempt.test.ts`:
  - `GET …/attempt` với cookie trả đủ `items`, `deadlineAt = startedAt + 90 phút`; `deepKeys` không có `answer`, `accept`, `solution`, `videoUrl`;
  - không cookie nhận 401 `guest_unauthorized`; cookie của link khác (cùng giáo viên) nhận 401;
  - lưu câu 1 và câu 2, GET lại thấy cả hai; ở `deadline + 31 giây` PUT nhận 409 `attempt_closed`;
  - nộp đúng giờ nhận `autoSubmitted: false`; nộp lần hai trả cùng điểm;
  - **link `showAnswers: false`**: `GET …/result` có `result.reveal: "score_only"`, `result.questions` rỗng, `deepKeys(json)` không có `answer`, `solution`, `videoUrl`, `accept`; `strengths` có dữ liệu; `level` đúng theo điểm;
  - **link `showAnswers: true`**: `result.reveal: "full"` và câu có `answer`;
  - `result.attempt.studentName` là tên khách; `guestName` là tên khách; `cta.zaloUrl` lấy từ `config.zaloUrl` của harness khi giáo viên chưa có cài đặt;
  - **Review Focus 4:** khách bắt đầu, rồi giáo viên khoá link (và ở test khác, dời `clock` qua `expiresAt`): PUT vẫn 200, submit vẫn 200, `GET …/result` vẫn 200; SĐT mới nhận 410;
  - bỏ dở bài: dời `clock` tới `deadline + 5 phút`, `GET /public/k/<code>` với cookie trả `mine.state: "submitted"`; trên link mời, người lạ thấy `status: "used"`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- guest-attempt`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Route chỉ gọi hàm của Task 3, không viết lại logic lưu/nộp.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): guest attempt view, autosave, submit, result with level and tag verdicts`.

---

### Task 7: Yêu cầu gọi lại, danh sách khách, thẻ khách ở tổng quan

**Files:**
- Create: `apps/api/src/routes/guests.ts`, `apps/api/test/guests.test.ts`
- Modify: `apps/api/src/routes/guest-public.ts` (callback), `apps/api/src/routes/teacher.ts`, `apps/api/src/app.ts` (gắn `/teacher/guests`)

**Interfaces:**
- Consumes: `guestFromCookie`, `findLink`, `LIMITS.guestCallback` (Task 5), `linkSummaries` (Task 4), `GuestListView`, `GuestRow`, `GuestStatus`, `TeacherOverview` (Task 2).
- Produces:
  - `POST /public/k/:code/callback` body `{phone?: string}`, luôn trả 204 nếu không bị chặn tần suất.
    - `consume(guestCallback theo IP)`; vượt thì 429.
    - Nhận diện khách bằng cookie; không có cookie thì bằng `normalizePhone(body.phone)` trong link đó. Không tìm thấy thì vẫn 204, không thay đổi gì (không lộ SĐT nào đã làm).
    - Tìm thấy: đặt `callbackRequestedAt` nếu đang null; `status = 'wants_callback'` chỉ khi đang `new` (không ghi đè trạng thái đã gọi).
  - `GET /teacher/guests?q=&link=&status=&page=` trả `GuestListView`. Chỉ khách có `teacherId` là giáo viên hiện tại.
    - `q` trim, tối đa 80 ký tự. Bỏ ký tự không phải số mà còn ≥ 3 chữ số thì tìm `phone LIKE %digits%`, ngược lại tìm `name ILIKE %q%`. Escape `%`, `_`, `\`.
    - `link` phải là uuid của link thuộc giáo viên, không thì 404.
    - `status` thuộc 4 giá trị `GuestStatus`, sai thì 400 `invalid_body`.
    - `pageSize = 50`, `page` từ 1. Sắp theo `createdAt` giảm dần.
    - `counts` tính trên bộ lọc `q` + `link` nhưng không lọc `status`.
    - `attemptId`, `score`, `submittedAt` lấy từ attempt của khách; chưa nộp thì `score: null`, `submittedAt: null`.
  - `PATCH /teacher/guests/:id {status: GuestStatus}` trả 200 `GuestRow`. Status `called_*` thì đặt `contactedAt = now`. Khách của giáo viên khác trả 404.
  - `GET /teacher/overview` thêm:
    - `guests.new7d`: số khách tạo trong `[now − 7 ngày, now)`;
    - `guests.uncontacted`: số khách có `status in ('new','wants_callback')`;
    - `openGuestLinks`: `linkSummaries` lọc `status = "open"`, tối đa 2.

- [ ] **Step 1: Viết test thất bại** `guests.test.ts`:
  - khách có cookie gọi callback nhận 204; khách chuyển `status: "wants_callback"`, `callbackRequestedAt` khác null; gọi lại lần nữa thì `callbackRequestedAt` không đổi;
  - callback không cookie với `{phone: "0987 654 321"}` của khách có thật thì khách được đánh dấu; với SĐT không có thì vẫn 204 và DB không đổi;
  - khách đã `called_enrolled` gọi callback thì `status` giữ `called_enrolled`;
  - 11 lần callback từ một IP thì lần 11 nhận 429;
  - danh sách: 3 khách (1 `wants_callback`, 2 `new`), `counts = {all: 3, wants_callback: 1, new: 2}`; `?status=new` trả 2 dòng và `counts` vẫn như trên;
  - `?q=654` tìm theo SĐT; `?q=gia bảo` tìm theo tên (không phân biệt hoa thường); `?q=50%` không lỗi và không khớp tất cả;
  - `?link=<link A1>` chỉ trả khách của link đó; `?link=<link của giáo viên B>` nhận 404;
  - **cách ly giáo viên:** giáo viên B gọi `GET /teacher/guests` nhận `total: 0`, gọi `PATCH /teacher/guests/<khách của A>` nhận 404;
  - `PATCH {status: "called_pending"}` trả dòng có `status: "called_pending"` và `contactedAt` khác null; `{status: "foo"}` nhận 400;
  - overview: 2 khách trong 7 ngày và 1 khách 10 ngày trước cho `guests.new7d = 2`; 1 link mở và 1 link đã khoá cho `openGuestLinks` có 1 phần tử.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- guests`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Danh sách và các số đếm dùng SQL gộp, không truy vấn lặp theo từng dòng.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): guest callback requests, guest list with filters, overview guest stats`.

---

### Task 8: API cài đặt giáo viên và nối các mặc định

**Files:**
- Create: `apps/api/src/routes/settings.ts`, `apps/api/test/settings.test.ts`
- Modify: `apps/api/src/app.ts` (gắn `/teacher/settings`), `apps/api/src/routes/{auth,me,public}.ts`, `apps/api/src/settings/load.ts`

**Interfaces:**
- Consumes: `loadSettings` (Task 5), bảng `teacherSettings`, `assets` (P1), `TeacherSettings`, `TeacherSettingsInput` (Task 2).
- Produces:
  - `GET /teacher/settings` trả `TeacherSettings`.
  - `PUT /teacher/settings` body `TeacherSettingsInput`, trả `TeacherSettings`.
    - `displayName` trim, 1–60 ký tự, ghi vào `users.displayName`.
    - `cta.title` ≤ 120 ký tự, `cta.body` ≤ 500 ký tự; chuỗi rỗng lưu `null` (dùng mặc định).
    - `cta.zaloUrl` và `cta.facebookUrl`: rỗng thì `null`; không có scheme thì thêm `https://`; sau đó phải parse được bằng `new URL` với protocol `https:` hoặc `http:`, không thì 400 `invalid_url`. `javascript:…` bị từ chối.
    - `logoAssetId`: `null` xoá logo; uuid thì asset phải tồn tại với `mime` thuộc `image/png`, `image/jpeg`, `image/webp`, không thì 400 `invalid_logo`. Không gửi khoá này thì giữ nguyên.
    - Upsert một dòng `teacher_settings`.
  - `normalizeUrl(s: string): string | null | "invalid"` trong `settings/load.ts`.
  - `siteZaloUrl(db: Db, config): Promise<string | null>`: `zaloUrl` trong cài đặt của giáo viên tạo sớm nhất, nếu không có thì `config.zaloUrl`. Hệ thống hiện chỉ có một giáo viên.
  - Thay đổi P2:
    - `GET /public/config` trả `{zaloUrl: await siteZaloUrl(...)}`.
    - `POST /auth/register` và `POST /me/classes/join`: nếu giáo viên của lớp có `defaultAutoApprove = true` thì tạo membership `active` (đặt `decidedAt = now`) và trả `{status: "active"}` (201). Ngược lại giữ `{status: "pending"}` như P2.
  - Mặc định trộn câu và hiện lời giải sau hạn chỉ do client đọc (Task 13); link khách mới đọc `defaults.shuffle` ở Task 4.

- [ ] **Step 1: Viết test thất bại** `settings.test.ts`:
  - `GET` khi chưa có dòng trả `cta.title` bằng `DEFAULT_CTA.title`, `cta.zaloUrl` bằng `config.zaloUrl` của harness, `defaults = {shuffle: true, revealAfterDue: true, autoApprove: false}`, `username: "thaylong"` (hoặc username của seed);
  - `PUT` với `zaloUrl: "zalo.me/0900000001"` lưu thành `"https://zalo.me/0900000001"`; `facebookUrl: "javascript:alert(1)"` nhận 400 `invalid_url`;
  - `PUT` đổi `displayName: "Thầy Long TTC"` thì `GET /auth/me` có `displayName` mới;
  - upload PNG qua `upload()` rồi `PUT {logoAssetId}` thì `logoUrl` là `/api/v1/assets/<id>`; asset PDF nhận 400 `invalid_logo`;
  - sau `PUT`, `GET /public/k/<code>` trả `cta.title` mới, và `GET /public/config` trả `zaloUrl` mới;
  - `autoApprove: true`: học sinh đăng ký bằng mã lớp nhận 201 `{status: "active"}` và đăng nhập được ngay; `join` lớp khác của cùng giáo viên cũng `active`;
  - giáo viên B `GET` chỉ thấy cài đặt của mình (đổi của A không ảnh hưởng B);
  - học sinh gọi `GET /teacher/settings` nhận 403.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- settings`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS, `auth-p2` và `classes` không phải sửa (mặc định `autoApprove = false`).
- [ ] **Step 5:** Commit `feat(api): teacher settings (profile, CTA, logo, defaults), auto-approve self registration`.

---

### Task 9: Web: khách nhập thông tin, link đã dùng, làm bài dùng chung `TestSession`

**Files:**
- Create: `apps/web/src/lib/guest.ts`, `apps/web/src/pages/guest/{Entry,LinkUsed,GuestTest}.tsx`, `apps/web/src/components/guest/CtaBox.tsx`, `apps/web/test/{GuestEntry,GuestTest}.test.tsx`
- Modify: `apps/web/src/pages/student/TakeTest.tsx`, `apps/web/src/router.tsx`, `apps/web/src/lib/format.ts`, `apps/web/test/helpers.tsx` (fixture `guestState`)

**Interfaces:**
- Consumes: route của Task 5 và Task 6 qua `mockApi`; các kiểu `GuestLinkState`, `GuestStartBody`, `GuestStartResult`, `GuestAlreadySubmitted`, `AttemptView`; `MobileFrame`, `PRIMARY`, `FIELD` (P2); `createAutosaver`, `AnswerPatch` (P2).
- Produces:
  - `guestApi` trong `lib/guest.ts`: `state(code)`, `start(code, body: GuestStartBody)`, `attempt(code)`, `save(code, answers: AnswerPatch[])`, `submit(code)`, `result(code)`, `callback(code, phone?: string)`. Đường dẫn `/public/k/${encodeURIComponent(code)}…`. `guestKey(code) = ["guest", code]`.
  - `formatHmDayMonth(iso: string): string`, ví dụ `"21:05, 14/12"` (giờ Việt Nam), trong `lib/format.ts`.
  - `TakeTest.tsx` export `TestSession({ view, endpoints }: { view: AttemptView; endpoints: AttemptEndpoints })` và `type AttemptEndpoints = { save(answers: AnswerPatch[]): Promise<unknown>; submit(): Promise<unknown>; resultPath: string; invalidate?: QueryKey[] }`. Trang học sinh truyền endpoint `/attempts/:id…` và `invalidate: [["me"]]` như cũ. Không đổi hành vi P2.
  - `CtaBox({ heading, body?, primaryLabel, onPrimary?, primaryDone?, zaloUrl, teacherName })`: nút đỏ `#C0392B` và nút Zalo "Nhắn Zalo <teacherRef>" (ẩn khi `zaloUrl` null, mở tab mới với `rel="noopener noreferrer"`). `primaryDone` thì nút chính thành "Đã gửi · thầy sẽ gọi lại sớm" và bị disabled. `onPrimary` không có thì ẩn nút chính.
  - Route nằm ngoài mọi layout có đăng nhập:
    - **`/k/:code` (`Entry`, design `KhachVao`):**
      - `mine.state = "in_progress"` thì chuyển tới `/k/:code/test`.
      - `mine.state = "submitted"` thì hiện `LinkUsed` biến thể `used`, có nút "Xem lại kết quả của tôi" tới `/k/:code/result`.
      - Không có `mine` mà `status` khác `open` thì hiện `LinkUsed` biến thể `expired`.
      - Còn lại là form theo design: logo (`logoUrl` hoặc `/logo-ttc.png`), "TOÁN THỰC CHIẾN", tiêu đề là `examTitle`, ba chip "N câu", "M phút", "Có điểm ngay"; câu dẫn "Điền thông tin để lưu kết quả và nhận nhận xét từ thầy."; các ô "Họ và tên", "Số điện thoại" (`type="tel"`, placeholder "09xx xxx xxx", ghi chú "Mỗi số điện thoại làm được 1 lần với đề này." chỉ hiện với link công khai), "Lớp", "Trường" (placeholder "THPT…"); khung cảnh báo "Đồng hồ chạy ngay khi bấm bắt đầu và **không dừng** khi thoát. Bài được tự lưu, mở lại link là làm tiếp."; nút "Bắt đầu làm bài"; dòng `consentText`.
      - `src` lấy từ `?src=` của URL lúc vào trang và gửi trong body `start`. Không đưa tên hay SĐT vào URL.
      - Kết quả `start`: 200 hoặc 201 thì chuyển tới `/k/:code/test`; 409 `already_submitted` thì hiện `LinkUsed` biến thể `used` với `maskedPhone`, `submittedAt` lấy từ body (không có nút xem kết quả); 410 thì biến thể `expired`; 400 thì báo lỗi tại chỗ "Kiểm tra lại họ tên và số điện thoại."; 429 thì "Bạn thao tác quá nhanh, thử lại sau ít phút."
    - **`LinkUsed` (design `KhachLinkDaDung`, không có hai nút chuyển trạng thái của bản design):**
      - Biến thể `used`: "Bạn đã làm đề này rồi", "Số **<maskedPhone>** đã nộp bài lúc <formatHmDayMonth>. Mỗi số điện thoại chỉ làm được 1 lần."
      - Biến thể `expired`: "Link này không còn hiệu lực", "Link mời đã được dùng hoặc đã quá hạn. Nếu bạn chưa làm bài, hãy nhắn thầy để nhận link mới."
      - Bên dưới là `CtaBox` với heading "Muốn học cùng Toán Thực Chiến?" và nút "Nhận tư vấn lộ trình". Nút này gọi `callback(code, phone?)`: có `phone` khi đến từ 409, không cần khi có `mine`, ẩn ở biến thể `expired`.
    - **`/k/:code/test` (`GuestTest`):** tải `guestApi.attempt`; 401 thì chuyển tới `/k/:code`; `status = "submitted"` thì chuyển tới `/k/:code/result`; còn lại render `TestSession` với `endpoints = { save: (l) => guestApi.save(code, l), submit: () => guestApi.submit(code), resultPath: "/k/:code/result" }` trong `MobileFrame`.

- [ ] **Step 1: Viết test thất bại** (`renderRoute`, `mockApi`):
  - `GuestEntry`: vào `/k/hsa-thang12?src=fb` hiện "50 câu", "75 phút", dòng đồng ý "Thông tin chỉ dùng để thầy Long liên hệ tư vấn."; điền form rồi bấm "Bắt đầu làm bài" thì gửi `POST /public/k/hsa-thang12/start` với body `{name, phone, grade, school, src: "fb"}` và chuyển tới `/k/hsa-thang12/test`;
  - URL sau khi bắt đầu không chứa SĐT;
  - `start` nhận 409 `{error:"already_submitted", maskedPhone:"0987 xxx 321", submittedAt:"2026-12-14T14:05:00Z"}` thì hiện "Bạn đã làm đề này rồi" và "đã nộp bài lúc 21:05, 14/12", không có "Xem lại kết quả của tôi"; bấm "Nhận tư vấn lộ trình" gửi `POST …/callback` với `{phone}` đã nhập;
  - state có `mine.state = "submitted"` thì hiện ngay màn đã làm, có link "Xem lại kết quả của tôi" tới `/k/hsa-thang12/result`;
  - state có `mine.state = "in_progress"` thì chuyển thẳng tới `/k/hsa-thang12/test`;
  - state `status: "expired"`, `mine: null` thì hiện "Link này không còn hiệu lực" và không có nút "Nhận tư vấn lộ trình";
  - `cta.zaloUrl: null` thì không có "Nhắn Zalo thầy Long";
  - link mời không có dòng "Mỗi số điện thoại làm được 1 lần với đề này.";
  - `GuestTest`: chọn phương án câu 1 thì sau 1,5 giây có `PUT /public/k/hsa-thang12/answers`; nộp bài gọi `POST /public/k/hsa-thang12/submit` rồi chuyển tới `/k/hsa-thang12/result`; `GET …/attempt` nhận 401 thì về `/k/hsa-thang12`;
  - test `TakeTest` cũ của học sinh vẫn PASS không sửa.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: FAIL ở test mới.
- [ ] **Step 3:** Tách `TestSession` (chỉ thay các lời gọi `api(...)` cứng bằng `endpoints`), rồi viết các trang khách theo design `KhachVao`, `KhachLinkDaDung`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test && pnpm --filter @ttc/web typecheck`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): guest entry, link-used page, guest test-taking via shared TestSession`.

---

### Task 10: Web: kết quả của khách và kêu gọi tư vấn

**Files:**
- Create: `apps/web/src/pages/guest/GuestResult.tsx`, `apps/web/test/GuestResult.test.tsx`
- Modify: `apps/web/src/pages/student/Result.tsx` (export `ReviewSection`), `apps/web/src/router.tsx`

**Interfaces:**
- Consumes: `guestApi.result`, `guestApi.callback`, `CtaBox` (Task 9), `GuestResultView`, `formatScore` (P2).
- Produces:
  - `Result.tsx` export `ReviewSection({ r }: { r: ResultView })`: chính là mục "Xem lại từng câu" (lưới số câu và chi tiết câu) đang có trong `ResultBody`. `ResultBody` gọi lại component này, hành vi P2 không đổi.
  - Route `/k/:code/result` (`GuestResult`, design `KhachKetQua`):
    - Header nền navy: "<guestName> · <examTitle>", điểm lớn `formatScore(score)` kèm "/ <maxScore> điểm", dòng "Mức đánh giá: <level>".
    - Mục "Điểm mạnh & điểm cần cải thiện": mỗi `strengths[i]` một dòng gồm tag và nhãn "Tốt" (xanh `#1E6B45`) hoặc "Cần cải thiện" (đỏ `#A3341F`). `strengths` rỗng thì ẩn cả mục.
    - Link "Xem đáp án từng câu ›" chỉ hiện khi `showAnswers`. Bấm vào thì mở `ReviewSection` ngay tại chỗ.
    - `CtaBox` với `heading = cta.title`, `body = cta.body`, nút "Gọi lại tư vấn cho tôi" (gọi `callback(code)` rồi chuyển sang `primaryDone`; `callbackRequested` từ đầu thì đã ở `primaryDone`), nút Zalo.
    - Dòng cuối "Kết quả đã được lưu. Mở lại link này để xem lại."
    - 401 thì chuyển tới `/k/:code`; 409 `not_submitted` thì chuyển tới `/k/:code/test`.

- [ ] **Step 1: Viết test thất bại:**
  - kết quả 31/50, `level: "Khá"` hiện "31", "/ 50 điểm", "Mức đánh giá: Khá";
  - `strengths` có 2 dòng `good` và 2 dòng `improve` thì có đúng 2 chữ "Tốt" và 2 chữ "Cần cải thiện";
  - `showAnswers: false` thì không có "Xem đáp án từng câu"; `showAnswers: true` thì bấm vào hiện lưới số câu;
  - bấm "Gọi lại tư vấn cho tôi" gửi `POST /public/k/hsa-thang12/callback`, sau đó nút disabled với chữ "Đã gửi";
  - `callbackRequested: true` thì nút đã disabled từ đầu;
  - `cta.title: "Tăng lên 40+ điểm trong 8 tuần?"` hiện đúng tiêu đề đó;
  - test `Result` cũ của học sinh vẫn PASS.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design `KhachKetQua`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): guest result with level, strengths, answers toggle, callback CTA`.

---

### Task 11: Web giáo viên: link khách, sao chép, mã QR, sidebar P3

**Files:**
- Create: `apps/web/src/pages/teacher/GuestLinks.tsx`, `apps/web/src/components/teacher/QrDialog.tsx`, `apps/web/src/lib/qr.ts`, `apps/web/test/GuestLinks.test.tsx`
- Modify: `apps/web/src/components/TeacherSidebar.tsx`, `apps/web/src/pages/teacher/Layout.tsx`, `apps/web/src/router.tsx`, `apps/web/package.json` (`qrcode-generator`), `apps/web/test/Layout.test.tsx`, `docs/design/GvLinkKhach.dc.html` (thêm ô "Tên link")

**Interfaces:**
- Consumes: `GET /exams` (lọc `published`), `GET|POST /guest-links`, `POST /guest-links/:id/lock`; các kiểu `GuestLinkSummary`, `GuestLinkCreate`.
- Produces:
  - `qrSvg(text: string): Promise<{ size: number; path: string }>` trong `lib/qr.ts`. Dùng `import("qrcode-generator")` động, mức sửa lỗi `M`, `typeNumber = 0` (tự chọn). Trả kích thước module và path SVG để render bằng `<svg viewBox>`. Không dùng `innerHTML`.
  - `QrDialog({ url, onClose })`: hộp thoại có mã QR 240px, URL bên dưới, nút "Đóng".
  - **Sidebar (`GvSidebar`):** `SidebarKey` thêm `"link" | "khach" | "caidat"`. Thêm nhóm `KHÁCH` gồm "Link khách" (`/teacher/guest-links`) và "Danh sách khách" (`/teacher/guests`), đặt giữa LỚP HỌC và HỆ THỐNG. HỆ THỐNG thêm "Cài đặt" (`/teacher/settings`) sau "Khoá API". Các mục P4 (Ngân hàng câu hỏi, Tài liệu) vẫn ẩn. `activeKey` trong `Layout.tsx` ánh xạ ba đường dẫn mới.
  - **Route `/teacher/guest-links` (`GvLinkKhach`):**
    - Tiêu đề "Link khách", phụ đề "Cho người chưa có tài khoản làm thử đề, để lại tên và số điện thoại".
    - Khối "Tạo link mới":
      - "Đề" là ô chọn đề đã xuất bản, nhãn "<title> (<questionCount> câu)".
      - **Ô "Tên link"** (thêm so với design, vì cột Link của bảng cần tên; cập nhật `GvLinkKhach.dc.html` trong cùng commit).
      - "Hết hạn" là `type="date"`, mặc định hôm nay + 14 ngày, gửi lên là 23:59:59 giờ Việt Nam của ngày đó (ISO UTC).
      - Hai thẻ chọn loại: "Link công khai" / "Đăng lên Facebook, nhóm Zalo. Mỗi số điện thoại làm 1 lần." và "Link mời 1 người" / "Gửi riêng cho 1 phụ huynh hoặc học sinh. Dùng xong thì khoá." Thẻ đang chọn có viền `#1F6FB2`, nền `#EAF3FB`.
      - Ô "Hiện đáp án sau khi nộp" (mặc định bật) và nút "Tạo link".
      - Tạo xong hoặc bấm tên một dòng trong bảng thì hiện khung `<origin>/k/<code>` với nút "Sao chép" (`navigator.clipboard.writeText`, sau đó nút đổi thành "Đã chép" trong 2 giây) và nút "Mã QR" (mở `QrDialog`).
      - Lỗi: `exam_no_duration` → "Đề chưa có thời gian làm bài. Đặt thời gian ở trang xem trước đề."; `exam_not_published` → "Đề chưa xuất bản."
    - Bảng có các cột Link (tên), Loại ("Công khai" / "Mời 1 người"), Lượt mở, Đã làm (link tới `/teacher/guests?link=<id>`), Hết hạn (`dd/MM`), Trạng thái (chip "Đang mở" / "Đã dùng" / "Hết hạn" / "Khoá", kèm link "Khoá" khi `open`).
    - Bấm "Khoá" mở `confirm("Khoá link này? Người đang làm dở vẫn nộp được bài.")`, đồng ý thì gọi `lock` rồi refetch.

- [ ] **Step 1: Viết test thất bại:**
  - sidebar có "Link khách", "Danh sách khách", "Cài đặt"; ở `/teacher/guests` thì mục "Danh sách khách" có `aria-current="page"`; không có "Ngân hàng câu hỏi";
  - tạo link: chọn đề, nhập tên "Test HSA tháng 12", chọn "Link mời 1 người", bỏ tick hiện đáp án, bấm "Tạo link" thì gửi body `{examId, name, kind: "invite", showAnswers: false, expiresAt}`, trong đó `expiresAt` kết thúc bằng `T16:59:59.000Z`; sau đó hiện `/k/m-7Kq2xP9a`;
  - bấm "Sao chép" gọi `navigator.clipboard.writeText` (mock) với URL đầy đủ và nút đổi thành "Đã chép";
  - bấm "Mã QR" hiện hộp thoại có `<svg>` (mock `qrSvg`);
  - bảng: dòng `status: "used"` hiện "Đã dùng" và không có link "Khoá"; dòng `open` bấm "Khoá" (mock `confirm` trả `true`) thì gọi `POST /guest-links/<id>/lock`; cột "Đã làm" có link tới `/teacher/guests?link=<id>`;
  - nhận 409 `exam_no_duration` thì hiện "Đề chưa có thời gian làm bài".
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** `pnpm --filter @ttc/web add qrcode-generator`. Viết code theo design. Cập nhật test `Layout` cũ nếu bị ảnh hưởng bởi sidebar mới.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test && pnpm --filter @ttc/web build`. Kết quả mong đợi: PASS, và `qrcode-generator` nằm trong một chunk riêng (không nằm trong chunk chính).
- [ ] **Step 5:** Commit `feat(web): guest links page (create, copy, QR, lock), P3 sidebar`.

---

### Task 12: Web giáo viên: danh sách khách, thẻ khách ở tổng quan

**Files:**
- Create: `apps/web/src/pages/teacher/Guests.tsx`, `apps/web/test/Guests.test.tsx`
- Modify: `apps/web/src/pages/teacher/Overview.tsx`, `apps/web/test/Overview.test.tsx`, `apps/web/src/router.tsx`

**Interfaces:**
- Consumes: `GET /teacher/guests`, `PATCH /teacher/guests/:id`, `GET /guest-links`, `GET /teacher/overview`; các kiểu `GuestListView`, `GuestRow`, `GUEST_STATUS_LABEL`, `formatPhone`, `formatDayMonthHm`.
- Produces:
  - **Route `/teacher/guests` (`GvDanhSachKhach`):**
    - Tiêu đề "Danh sách khách", phụ đề "Người đã làm đề qua link khách · <total> người". Không render nút "Xuất Excel" (P4).
    - Ô tìm (aria-label "Tìm theo tên hoặc số điện thoại", placeholder "Tên hoặc số điện thoại", debounce 300 ms), ô chọn link ("Tất cả link" và các link), các chip "Tất cả", "Muốn tư vấn (<counts.wants_callback>)", "Chưa liên hệ (<counts.new>)".
    - Bộ lọc nằm trên query string (`?q=&link=&status=&page=`), để link "Đã làm" của Task 11 mở đúng bộ lọc. `q` chỉ là chữ giáo viên gõ trong trang của giáo viên, không phải dữ liệu khách.
    - Bảng có các cột Họ tên (link tới `/teacher/attempts/<attemptId>` khi đã nộp, chưa nộp thì chữ thường), Số điện thoại (`formatPhone`), Trường · lớp (`[school, grade]` nối bằng `" · "`, rỗng thì "—"), Điểm (`formatScore` hoặc "Đang làm"), Làm lúc (`formatDayMonthHm(submittedAt ?? startedAt)`), Trạng thái (chip theo `GUEST_STATUS_LABEL`).
    - Dòng `new` hoặc `wants_callback` có thêm link "Đánh dấu đã gọi", bấm vào hiện hai nút "Đăng ký lớp" (`called_enrolled`) và "Chưa chốt" (`called_pending`). Chọn xong thì gọi `PATCH` và refetch.
    - `total > pageSize` thì có "‹ Trang trước" / "Trang sau ›".
    - Ghi chú cuối trang: "Số điện thoại chỉ thầy xem được. Khách đồng ý cho liên hệ khi bắt đầu làm bài."
    - Mọi chữ do khách nhập hiển thị bằng text React, không dùng `dangerouslySetInnerHTML`.
  - **Overview (`GvTongQuan`):**
    - Thẻ "Khách mới 7 ngày" với số `guests.new7d` và dòng "<uncontacted> chưa liên hệ", đặt giữa thẻ "Bài nộp 7 ngày" và thẻ điểm TB.
    - Việc cần làm "Khách chưa được liên hệ" kèm "Gọi ›" tới `/teacher/guests`, chỉ hiện khi `uncontacted > 0`.
    - "Bài giao đang mở" thêm mỗi `openGuestLinks` một dòng "Link khách: <name>", nhãn "công khai" / "mời 1 người", dòng "<openCount> lượt mở · <attemptCount> khách làm bài · <callbackCount> bấm nhận tư vấn", link tới `/teacher/guest-links`.

- [ ] **Step 1: Viết test thất bại:**
  - danh sách có 4 dòng như design: hiện "0987 654 321", "THPT Kim Liên · 12", "Muốn tư vấn (12)", "Chưa liên hệ (9)", phụ đề "· 189 người";
  - không có nút "Xuất Excel";
  - bấm chip "Muốn tư vấn" gọi `GET /teacher/guests?status=wants_callback`; gõ "0987" thì sau 300 ms gọi với `q=0987`;
  - vào `/teacher/guests?link=l1` thì request đầu tiên có `link=l1` và ô chọn link đang chọn `l1`;
  - bấm "Đánh dấu đã gọi" rồi "Đăng ký lớp" gửi `PATCH /teacher/guests/g1` với `{status: "called_enrolled"}`;
  - **Review Focus 5:** khách tên `<img src=x onerror=alert(1)>` hiển thị đúng chuỗi đó dưới dạng chữ, trong bảng không có phần tử `img` nào;
  - Overview: `guests: {new7d: 24, uncontacted: 9}` hiện "Khách mới 7 ngày", "24", "9 chưa liên hệ" và việc "Khách chưa được liên hệ"; `uncontacted: 0` thì không có việc đó; `openGuestLinks` có 1 link thì hiện "Link khách: Test HSA tháng 12" và "112 lượt mở · 58 khách làm bài · 12 bấm nhận tư vấn".
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design `GvDanhSachKhach` và `GvTongQuan`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): guest list (search, link filter, status chips, mark called), overview guest card`.

---

### Task 13: Web giáo viên: cài đặt và nối các mặc định

**Files:**
- Create: `apps/web/src/pages/teacher/Settings.tsx`, `apps/web/test/Settings.test.tsx`
- Modify: `apps/web/src/router.tsx`, `apps/web/src/pages/teacher/{Assign,Layout}.tsx`, `apps/web/src/components/TeacherSidebar.tsx` (prop `logoUrl`), `apps/web/src/pages/auth/Register.tsx`, `apps/web/src/pages/student/Account.tsx`, `apps/web/test/{Assign,auth-pages,student-home}.test.tsx`

**Interfaces:**
- Consumes: `GET|PUT /teacher/settings`, `PUT /assets`, `POST /auth/register`, `POST /me/classes/join`; các kiểu `TeacherSettings`, `TeacherSettingsInput`; `ME_KEY` (P2).
- Produces:
  - `SETTINGS_KEY = ["teacher-settings"]` và `useTeacherSettings()` trong `Settings.tsx` (export để dùng ở Layout và Assign), `staleTime` 5 phút.
  - **Route `/teacher/settings` (`GvCaiDat`):**
    - Khối "Hồ sơ giáo viên": logo hiện tại (`logoUrl` hoặc `/logo-ttc.png`) với nút "Đổi logo". Nút mở input file ẩn, `accept="image/png,image/jpeg,image/webp"`; file > 1 MB thì báo "Logo tối đa 1 MB"; hợp lệ thì gọi `PUT /assets` với body là file và `Content-Type` của file, giữ `id` trả về để gửi khi lưu. Ô "Tên hiển thị"; ô "Tên đăng nhập" ở dạng `readOnly` (đổi tên đăng nhập không thuộc P3); link "Đổi mật khẩu ›" tới `/change-password`.
    - Khối "Kêu gọi tư vấn cho khách" với phụ đề "Hiện ở màn kết quả của khách và khi link đã dùng", các ô "Tiêu đề", "Nội dung" (textarea 2 dòng), "Link Zalo", "Link Facebook".
    - Khối "Mặc định khi giao đề" với 3 ô: "Trộn thứ tự câu và phương án" (`shuffle`), "Chỉ hiện lời giải sau hạn nộp" (`revealAfterDue`), "Cho học sinh tự đăng ký không cần duyệt" (`autoApprove`).
    - Nút "Huỷ" đặt lại form về dữ liệu đã tải; nút "Lưu thay đổi" gọi `PUT`, rồi invalidate `SETTINGS_KEY` và `ME_KEY`, hiện "Đã lưu". Lỗi `invalid_url` → "Link không hợp lệ"; `invalid_logo` → "Logo phải là ảnh PNG, JPG hoặc WebP".
  - `TeacherSidebar` nhận `logoUrl?: string | null`; `Layout` truyền `useTeacherSettings().data?.logoUrl`.
  - **Assign:** giá trị ban đầu `shuffleQuestions = shuffleChoices = defaults.shuffle`, `reveal = defaults.revealAfterDue ? "after_due" : "after_submit"` (luật `effReveal` của P2 vẫn đổi về `after_submit` khi chưa có hạn nộp). Chỉ áp dụng khi cài đặt đã tải xong và người dùng chưa chạm vào các ô đó.
  - **Register:** `POST /auth/register` trả `{status: "active"}` thì chuyển tới `/login` với `state.notice = "Đã vào lớp. Đăng nhập để bắt đầu."`, và `Login` hiện thông báo này phía trên form. Trả `pending` thì giữ luồng P2.
  - **Account:** `join` trả `active` thì lớp hiện nhãn "Đang học" sau khi refetch (không cần sửa nếu nhãn đã lấy theo `status` từ server).

- [ ] **Step 1: Viết test thất bại:**
  - Settings tải dữ liệu rồi hiện đúng các giá trị; sửa "Tiêu đề", bỏ tick "Trộn thứ tự câu và phương án", bấm "Lưu thay đổi" thì gửi `PUT /teacher/settings` với body đúng (`defaults.shuffle: false`, `cta.title` mới, không có khoá `logoAssetId` khi chưa đổi logo);
  - chọn file PNG 2 KB thì gọi `PUT /assets` với `content-type: image/png`, sau đó "Lưu thay đổi" gửi `logoAssetId` nhận được; file 2 MB thì hiện "Logo tối đa 1 MB" và không gọi API;
  - bấm "Huỷ" sau khi sửa thì ô "Tiêu đề" trở về giá trị cũ;
  - `PUT` nhận 400 `invalid_url` thì hiện "Link không hợp lệ";
  - Assign với `defaults: {shuffle: false, revealAfterDue: true}`: hai ô trộn không tick; khi có hạn nộp thì lựa chọn "Sau hạn nộp" đang được chọn;
  - Register nhận `{status: "active"}` thì chuyển tới màn đăng nhập có dòng "Đã vào lớp. Đăng nhập để bắt đầu.";
  - sidebar dùng `logoUrl` của cài đặt khi có.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design `GvCaiDat`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test && pnpm --filter @ttc/web typecheck`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): teacher settings (profile, logo, CTA, defaults) wired into assign and registration`.

---

### Task 14: E2E toàn luồng khách, dữ liệu demo, tài liệu, chạy thử

**Files:**
- Create: `apps/api/test/e2e-p3.test.ts`
- Modify: `apps/api/scripts/dev-server.ts`, `docs/progress.md`, `docs/runbook.md`, `docs/design/README.md`, `README.md`

**Interfaces:**
- Consumes: toàn bộ route của Task 3–8.
- Produces:
  - `dev-server`:
    - Khi DB trống: seed thêm `teacher_settings` của giáo viên demo với `ctaTitle: "Tăng lên 40+ điểm trong 8 tuần?"`, `ctaBody: "Thầy Long gọi tư vấn lộ trình riêng dựa trên bài làm này — miễn phí, không ràng buộc."`, `zaloUrl` lấy từ env `ZALO_URL`.
    - Mỗi lần khởi động: nếu giáo viên có ít nhất một đề đã xuất bản (có `durationMinutes`) mà chưa có link khách nào, tạo link công khai tên "Link demo", mã `demo-khach`, hết hạn sau 30 ngày, rồi in `http://localhost:8787/k/demo-khach`.
  - Cột route trong `docs/design/README.md`: `KhachVao` → `/k/:code`; `KhachLinkDaDung` → `/k/:code` (trạng thái); thêm dòng làm bài của khách `/k/:code/test` (dùng `HsLamBai`); `KhachKetQua` → `/k/:code/result`; ghi chú "Xuất Excel danh sách khách: P4".

- [ ] **Step 1: Viết test e2e thất bại** `e2e-p3.test.ts`, đi theo một chuỗi:
  1. Giáo viên A import và publish `makeBundle`, lưu cài đặt CTA với Zalo.
  2. A tạo link công khai `P` (`showAnswers: false`, `expiresAt = now + 1 ngày`, để bước 11 vẫn nằm trong cửa sổ 7 ngày) và link mời `M` (`showAnswers: true`).
  3. Khách 1 mở `P?src=fb-thang12`, bắt đầu với `"0987 654 321"`, lưu 2 câu, rồi **mất cookie** và bắt đầu lại với `"+84987654321"`: cùng `attemptId`, 2 câu còn nguyên, `deadlineAt` không đổi. Nộp bài. Khách được lưu với `src: "fb-thang12"`.
  4. Khách 1 bắt đầu lại lần nữa thì nhận 409 `already_submitted` với `maskedPhone: "0987 xxx 321"`.
  5. Khách 2 (SĐT khác) làm `P` và bỏ dở. Dời `clock` thêm 91 phút: `GET /teacher/guests` cho thấy khách 2 có điểm (đã tự chốt).
  6. **Bảo mật:** gom mọi response gửi khách 1 và khách 2 (state, start, attempt, answers, submit, result); `deepKeys` không có `answer`, `accept`, `solution`, `videoUrl`, và không có `phone`.
  7. Khách 3 dùng `M` và nộp; khách 4 mở `M` thì thấy `status: "used"`, `start` nhận 410 `link_used`. Kết quả của khách 3 có `reveal: "full"`.
  8. Khách 1 gọi callback: `GET /teacher/guests?status=wants_callback` có khách 1. A đánh dấu `called_enrolled`.
  9. Dời `clock` qua `expiresAt` của `P`: SĐT mới nhận 410 `link_expired`, `GET /guest-links` có `status: "expired"`.
  10. **Cách ly:** giáo viên B nhận rỗng ở `GET /guest-links` và `GET /teacher/guests`, nhận 404 ở `PATCH /teacher/guests/<khách 1>` và ở `GET /attempts/<attempt khách 1>/result`.
  11. `GET /teacher/overview` của A có `guests.new7d = 3` (khách 1, 2, 3), và `submissions7d` không tính bài của khách.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- e2e-p3`. Mong đợi PASS nếu Task 1–8 đã đúng. Nếu FAIL thì sửa ở task gốc kèm test hồi quy, không sửa test e2e cho khớp.
- [ ] **Step 3:** Cập nhật `dev-server`. Cập nhật tài liệu:
  - `docs/progress.md`: chức năng P3, số test, giới hạn đã biết (tag hiển thị nguyên văn; lượt mở đếm cả khi tải lại trang; người biết link và SĐT của khách có thể làm tiếp lượt đang dở của khách đó).
  - `docs/runbook.md`: cách thử luồng khách trên điện thoại, mục rủi ro migration `0004` (copy từ Task 1).
  - `README.md`: dòng trạng thái.
- [ ] **Step 4: Chạy thử bằng trình duyệt** với `pnpm --filter @ttc/web build && pnpm --filter @ttc/api dev`:
  - giáo viên sửa CTA ở Cài đặt, tạo link công khai, sao chép link và mở mã QR;
  - ở viewport 390×844, khách mở `/k/<code>?src=test`, bắt đầu, làm vài câu, xoá cookie, mở lại link và nhập lại SĐT (làm tiếp đúng câu), nộp bài, xem kết quả, bấm "Gọi lại tư vấn cho tôi";
  - mở lại link: màn "Bạn đã làm đề này rồi" có "Xem lại kết quả của tôi";
  - giáo viên thấy khách ở Danh sách khách với "Muốn tư vấn", đánh dấu đã gọi; Tổng quan có thẻ "Khách mới 7 ngày".
- [ ] **Step 5:** Chạy `pnpm -r test && pnpm -r typecheck && pnpm --filter @ttc/web build`. Kết quả mong đợi: tất cả PASS.
- [ ] **Step 6:** Commit `test(api): P3 end-to-end; docs: P3 progress, guest demo link`.

---

## Ngoài phạm vi P3 (đã có design, làm ở phase sau)

- **P4:** xuất Excel/CSV danh sách khách (nút "Xuất Excel" của `GvDanhSachKhach`), thống kê câu và chuyên đề sai nhiều, tên hiển thị cho tag (thay cho tag nguyên văn), tài liệu PDF, ngân hàng câu hỏi, tự đánh thức DB trước giờ thi.
- **Chưa làm:** sửa link sau khi tạo (đổi hạn, bật/tắt hiện đáp án, mở khoá), xoá link, form tư vấn cho người chưa từng làm bài, đổi tên đăng nhập của giáo viên.

## Tự rà soát (đã chạy, đã sửa trong plan)

- **Độ phủ spec:** §2/§8 link A và B → Task 4, 5; quy tắc "1 lần" và vào lại giữa chừng → Task 5, 6, 14; form khách (Họ tên, SĐT, Lớp/Trường, `?src=`) → Task 5, 9; lời giải theo cấu hình link → Task 4 (ánh xạ `reveal`), Task 6, 10; CTA (Zalo hoặc form tư vấn, do giáo viên cấu hình) → Task 7, 8, 10, 13; danh sách khách → Task 7, 12; §7 chấm điểm dùng lại `gradeQuestion` qua `finalizeAttempt` → Task 3; §9 `guest_links`, `guests` → Task 1; §10 đáp án không tới trình duyệt → Task 6, 14; tự lưu và giờ máy chủ → dùng lại P2 qua Task 3 và Task 9.
- **Thống nhất kiểu:** `GuestLinkState.mine`, `GuestAlreadySubmitted`, `GuestResultView.callbackRequested`, `AttemptEndpoints`, `Viewer` với `{role: "guest"}`, `linkStatus(l, submitted, now)`, `loadSettings(db, teacherId, config)` dùng cùng tên ở mọi task.
- **Review Focus:** 5 dòng, mỗi dòng có test ở task sở hữu (Task 5, 6, 12, 14).
