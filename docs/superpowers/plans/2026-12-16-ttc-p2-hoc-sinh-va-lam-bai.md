# TTC P2: Học sinh và làm bài — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thầy Long tạo lớp, cấp tài khoản hoặc duyệt học sinh tự đăng ký, giao đề đã xuất bản cho lớp hoặc từng em. Học sinh làm bài trên điện thoại ở chế độ Ôn tập hoặc Kiểm tra: tự lưu, đồng hồ do máy chủ quyết định, tự nộp khi hết giờ, chấm tự động, xem kết quả và xem lại bài theo cấu hình của thầy.

**Architecture:** Giữ nguyên kiến trúc P1, gồm một Worker Hono, Neon qua Drizzle và SPA Vite.
- **API:** thêm 6 bảng và các nhóm route `classes`, `assignments`, `attempts`, `me`, `teacher`, `public`.
- **Kiểu payload:** mọi kiểu dữ liệu API mới khai báo một lần ở `packages/core/src/api-types.ts`. API và web cùng import nên hai bên không lệch nhau, và phía web có thể làm song song với API ngay sau Task 1.
- **Chấm điểm:** dùng lại `gradeQuestion` của core.
- **Tự chốt bài:** không cần job nền. Bài quá hạn được chốt lười, tức là chốt ngay khi có bất kỳ lượt đọc hoặc ghi nào chạm tới nó.

**Tech Stack:** như P1: TypeScript 5, Hono 4, Drizzle (PGlite khi test), React 19, React Router 7, TanStack Query 5, Tailwind 4, Vitest và Testing Library. Không thêm dependency mới.

**Spec:** `docs/superpowers/specs/2026-12-16-toan-thuc-chien-design.md` (§2, §7, §8 phần teacher/student, §8 phần tự lưu, §9, §10)

**Design:** `docs/design/`, các màn có cột phase P2 trong `docs/design/README.md`: `DangKy`, `ChoDuyet`, `QuenMatKhau`, `DoiMatKhau`, `HsTabBar`, `HsTrangChu`, `HsChiTietDe`, `HsLamBai`, `HsNopBai`, `HsOnTap`, `HsKetQua`, `HsTaiKhoan`, `GvTongQuan`, `GvLopHoc`, `GvChiTietLop`, `GvGiaoDe`, `GvBangDiem`, cùng `Main` (đăng nhập) và `GvSidebar`.

## Global Constraints

- Mọi ràng buộc trong Global Constraints của plan P1 vẫn áp dụng: TypeScript strict, Worker không dùng API của Node, ≤ 10 ms CPU mỗi lượt gọi, lỗi có dạng `{ "error": "<snake_case>" }`, giao diện tiếng Việt và làm theo `docs/design/`.
- **Đáp án và lời giải không bao giờ có trong payload gửi học sinh** trước thời điểm cấu hình cho phép. Các trường bị loại là `answer`, `accept`, `solution`, `videoUrl`. Mọi payload phía học sinh đi qua bộ chuyển đổi riêng ở `apps/api/src/attempts/view.ts`.
- **Giờ do máy chủ quyết định:** `deadline_at = min(started_at + durationMinutes, due_at)`. Máy chủ còn nhận lưu và nộp tới `deadline_at + 30 giây`. Quá mốc đó thì bài bị chốt tự động với `auto_submitted = true` và `submitted_at = deadline_at`.
- **Tự lưu:** debounce 1500 ms, gộp nhiều câu vào một lượt gọi `PUT /attempts/:id/answers`. Thay đổi chưa gửi được giữ ở localStorage, khoá `ttc:pending:<attemptId>`, và được gửi lại khi tải lại trang hoặc khi có mạng lại.
- **Mỗi request băm mật khẩu nhiều nhất 1 lần** (PBKDF2 100k vòng tốn gần hết 10 ms CPU). Vì vậy không có endpoint tạo hàng loạt tài khoản trong một request.
- Mật khẩu tối thiểu 8 ký tự. Mật khẩu tạm gồm 8 ký tự lấy ngẫu nhiên (bằng `crypto.getRandomValues`) từ bảng chữ `abcdefghjkmnpqrstuvwxyz23456789`.
- Mã học sinh là `TTC-` cộng 4 chữ số, tăng dần (`TTC-0001`, `TTC-0002`, …) và cũng chính là `users.username` của học sinh.
- Mã lớp được trim và viết hoa, phải khớp `/^[A-Z0-9-]{3,20}$/`.
- SĐT được chuẩn hoá về `0` cộng 9 chữ số. Các dạng `+84…`, `84…`, có dấu cách, dấu chấm hoặc gạch ngang đều chấp nhận.
- Thang đúng/sai lấy `exam.tfScale`, nếu không có thì dùng `DEFAULT_TF_SCALE`. Điểm hiển thị là điểm thô trên điểm tối đa (`38 / 50`). Điểm TB của lớp quy về thang 10 (`score / maxScore * 10`), làm tròn 1 chữ số, hiển thị bằng dấu phẩy (`7,1`).
- Trộn câu không được tách nhóm câu có đoạn dẫn chung: các câu cùng `groupId` luôn liền nhau và giữ thứ tự gốc. Trộn phương án chỉ áp dụng cho `mcq`, không áp dụng cho 4 ý của `true_false`.
- Giao diện học sinh dùng khung điện thoại như design (README phần học sinh). Giao diện giáo viên giữ sidebar `TeacherSidebar`.
- Không đưa nội dung đề thật vào test hay fixture. Dùng `makeBundle` của test API P1.

## Review Focus

1. **Tải lại trang hoặc rớt mạng giữa bài.** Câu đã chọn phải còn nguyên, đồng hồ chạy tiếp, thay đổi chưa gửi được gửi lại. Test ở Task 10 (`autosave`) và Task 15 (e2e).
2. **Đồng hồ trên máy học sinh sai lệch** (nhanh hoặc chậm 10 phút). Đồng hồ hiển thị phải tính theo độ lệch so với `serverNow`, còn máy chủ chỉ dựa vào `deadline_at`. Test ở Task 5 (nộp lúc +29 giây và +31 giây) và Task 10 (`remainingMs`).
3. **Hạn nộp đến sớm hơn thời gian làm bài**, ví dụ hạn còn 20 phút mà đề 75 phút. `deadline_at` phải bị cắt về `due_at`. Bấm bắt đầu sau hạn nhận 409 `past_due`. Test ở Task 5.
4. **Lộ đáp án.** Mọi payload học sinh (xem bài, lưu, nộp, kết quả khi `after_due` chưa tới hạn, hay `never`) không được chứa khoá `answer`, `accept`, `solution`, `videoUrl`. Test duyệt đệ quy JSON ở Task 5 và Task 6.
5. **Thầy sửa đáp án sai sau khi học sinh đã nộp.** Các bài đã nộp phải được chấm lại, nhờ đó đáp án sai không còn tác động tới học sinh, đúng phản mục tiêu ở spec §2. Test ở Task 7.

---

## File Structure

```
packages/core/src/{phone,api-types}.ts · src/grading.ts (thêm isBlank) · test/{phone,blank}.test.ts
apps/api/src/db/schema.ts (+6 bảng, +cột users) · drizzle/0001_*.sql
apps/api/src/auth/{middleware,passwords-temp}.ts · src/routes/auth.ts (sửa)
apps/api/src/classes/{access,students}.ts · src/routes/{classes,students,public,me}.ts
apps/api/src/assignments/access.ts · src/routes/assignments.ts
apps/api/src/attempts/{shuffle,view,finalize,result,regrade}.ts · src/routes/attempts.ts
apps/api/src/routes/teacher.ts · src/routes/exams.ts (chặn gỡ/xoá đề đã giao, chấm lại)
apps/api/test/{schema-p2,auth-p2,classes,assignments,attempts,practice-result,scores,e2e-p2}.test.ts · test/harness.ts (+seed)
apps/web/src/router.tsx · src/lib/{clock,autosave}.ts
apps/web/src/pages/auth/{Register,Pending,Forgot,ChangePassword}.tsx · src/pages/Login.tsx (sửa)
apps/web/src/pages/student/{Layout,Home,AssignmentDetail,TakeTest,Practice,Result,History,Account}.tsx
apps/web/src/components/student/{TabBar,AnswerInput,QuestionNavSheet,Timer}.tsx
apps/web/src/pages/teacher/{Overview,Classes,ClassDetail,Assign,Scores}.tsx · components/TeacherSidebar.tsx (sửa)
apps/api/scripts/dev-server.ts (seed lớp và học sinh demo) · docs/{progress,runbook}.md · docs/design/README.md (cột route)
```

**Thứ tự và làm song song:** Task 1 phải xong trước tiên vì nó chốt schema và kiểu payload. Sau đó có hai luồng chạy song song:
- **Luồng API:** Task 2 → 3 → 4 → 5 → 6 → 7. Các task cùng sửa `app.ts` và `harness.ts` nên phải làm tuần tự.
- **Luồng web:** Task 8 → (9, 13 làm song song) → (10, 11, 12, 14 làm song song). Web test bằng `mockApi`, không cần API chạy thật.

Task 15 chạy sau cùng.

---

### Task 1: Schema P2, migration và kiểu payload dùng chung

**Files:**
- Modify: `apps/api/src/db/schema.ts`, `apps/api/test/helpers.ts`, `apps/api/test/harness.ts`, `packages/core/src/index.ts`
- Create: `apps/api/drizzle/0001_*.sql` (sinh bằng `pnpm --filter @ttc/api exec drizzle-kit generate`), `packages/core/src/{phone,api-types}.ts`, `packages/core/test/{phone,blank}.test.ts`, `apps/api/test/schema-p2.test.ts`

**Interfaces:**
- Produces, DB (dùng `ts()`, `id()`, `jsonb()` sẵn có trong schema):
  - `users`: thêm `phone text unique null`, `school text null`, `grade text null`, `lastLoginAt ts null`, `resetRequestedAt ts null`.
  - `classes`: `id`, `teacherId → users`, `name`, `code unique`, `selfRegister bool default true`, `archivedAt ts null`, `createdAt`.
  - `class_members`: `classId → classes (cascade)`, `userId → users (cascade)`, `status`, `requestedAt`, `decidedAt null`. PK `(classId, userId)`. Check `status in ('pending','active','rejected')`.
  - `assignments`: `id`, `examId → exams (restrict)`, `teacherId`, `mode`, `durationMinutes int null`, `opensAt not null`, `dueAt null`, `maxAttempts int null` (null nghĩa là không giới hạn), `shuffleQuestions bool`, `shuffleChoices bool`, `reveal`, `createdAt`. Check `mode in ('test','practice')`, `reveal in ('after_submit','after_due','never')`.
  - `assignment_targets`: `id`, `assignmentId (cascade)`, `classId null`, `studentId null`. Check đúng một trong hai cột khác null. Unique `(assignmentId, classId)` và `(assignmentId, studentId)`.
  - `attempts`: `id`, `assignmentId (cascade)`, `studentId`, `attemptNo int`, `status`, `startedAt`, `deadlineAt null`, `submittedAt null`, `autoSubmitted bool default false`, `questionOrder integer[] not null` (danh sách `number` theo thứ tự hiển thị), `choiceOrders jsonb null` (dạng `Record<string, ("A"|"B"|"C"|"D")[]>`), `score numeric null`, `maxScore numeric not null`.
    - Unique `(assignmentId, studentId, attemptNo)`.
    - Unique index `attempts_one_open` trên `(assignmentId, studentId)` với điều kiện `status = 'in_progress'`.
    - Check `status in ('in_progress','submitted')`.
  - `attempt_answers`: `attemptId (cascade)`, `questionNumber int`, `response jsonb null`, `flagged bool default false`, `checkedAt ts null`, `correct bool null`, `points numeric null`, `updatedAt`. PK `(attemptId, questionNumber)`.
- Produces, core:
  - `normalizePhone(s: string): string | null`
  - `formatPhone(p: string): string`, ví dụ `"0912345678"` → `"0912 345 678"`
  - `isBlank(r: Response | null): boolean`, đặt trong `grading.ts`
- Produces, test API:
  - `seedStudent(db, {code?, phone?, password?, mustChange?, name?})`, trả `{id, username, password}`
  - `seedClass(db, teacherId, {code, name?, selfRegister?, members?: {userId, status}[]})`, trả `{id, code}`
  - Trong harness: `loginWith(username, password)`, trả `cookie`
- Produces, `api-types.ts` (import `Block`, `QuestionInput`, `AnswerResponse` từ các file của core): chính là hợp đồng giữa API và web. Tên và trường phải đúng như dưới đây.

```ts
export type Letter = "A" | "B" | "C" | "D";
export type AssignmentMode = "test" | "practice";
export type Reveal = "after_submit" | "after_due" | "never";
export type Me = { id: string; role: "teacher" | "student"; username: string; displayName: string;
  phone: string | null; mustChangePassword: boolean };
export type StudentItem = { position: number; number: number; type: "mcq" | "true_false" | "short_answer";
  groupKey: string | null; content: Block[]; choices?: { key: Letter; content: Block[] }[]; statements?: Block[][] };
export type SavedAnswer = { number: number; response: AnswerResponse | null; flagged: boolean };
export type Reveal1 = { number: number; correct: boolean; points: number; answer: QuestionInput["answer"];
  accept?: string[]; solution?: Block[]; videoUrl?: string | null };
export type AttemptView = { attempt: { id: string; assignmentId: string; mode: AssignmentMode; status: "in_progress" | "submitted";
  startedAt: string; deadlineAt: string | null; serverNow: string; examTitle: string; className: string | null };
  groups: { key: string; content: Block[] }[]; items: StudentItem[]; answers: SavedAnswer[]; checked: Reveal1[] };
export type ResultQuestion = StudentItem & { response: AnswerResponse | null; correct: boolean; points: number;
  answer?: QuestionInput["answer"]; accept?: string[]; solution?: Block[]; videoUrl?: string | null };
export type ResultView = { attempt: { id: string; mode: AssignmentMode; startedAt: string; submittedAt: string;
  autoSubmitted: boolean; durationSeconds: number; score: number; maxScore: number; examTitle: string; studentName: string };
  summary: { correct: number; wrong: number; blank: number }; byTag: { tag: string; correct: number; total: number }[];
  reveal: "full" | "pending" | "score_only"; revealAt: string | null; questions: ResultQuestion[] };
export type StudentAssignment = { id: string; examTitle: string; mode: AssignmentMode; className: string | null;
  questionCount: number; durationMinutes: number | null; opensAt: string; dueAt: string | null; maxAttempts: number | null;
  attemptsUsed: number; tags: string[]; state: "not_started" | "in_progress" | "done" | "closed";
  current: { attemptId: string; answered: number; deadlineAt: string | null } | null;
  best: { attemptId: string; score: number; maxScore: number; submittedAt: string; durationMinutes: number } | null };
export type StudentAssignmentDetail = StudentAssignment & { description: string | null; reveal: Reveal;
  shuffleQuestions: boolean; shuffleChoices: boolean; topics: string[] };
export type HistoryItem = { attemptId: string; examTitle: string; mode: AssignmentMode; score: number; maxScore: number; submittedAt: string };
export type ClassSummary = { id: string; name: string; code: string; selfRegister: boolean; archivedAt: string | null;
  studentCount: number; pendingCount: number; openAssignments: number; avg10: number | null };
export type ClassMember = { userId: string; name: string; username: string; phone: string | null; school: string | null;
  grade: string | null; status: "pending" | "active" | "rejected"; lastLoginAt: string | null; requestedAt: string;
  submittedCount: number; avg10: number | null; resetRequested: boolean };
export type ClassDetail = { class: ClassSummary; members: ClassMember[]; pending: ClassMember[] };
export type AssignmentSummary = { id: string; examId: string; examTitle: string; mode: AssignmentMode; targetsLabel: string;
  opensAt: string; dueAt: string | null; submitted: number; targeted: number; avgScore: number | null; maxScore: number };
export type ScoreRow = { studentId: string; name: string; username: string; attemptId: string | null; score: number | null;
  durationMinutes: number | null; submittedAt: string | null; autoSubmitted: boolean };
export type ScoresView = { assignment: AssignmentSummary; stats: { submitted: number; targeted: number;
  avgScore: number | null; topScore: number | null; avgDurationMinutes: number | null }; rows: ScoreRow[] };
export type TeacherOverview = { students: number; openClasses: number; submissions7d: number; submissionsPrev7d: number;
  topClass: { name: string; avg10: number } | null;
  todos: { pendingMembers: number; pendingClassId: string | null; flaggedExams: number; flaggedQuestions: number; resetRequests: number };
  openAssignments: AssignmentSummary[] };
```

- [ ] **Step 1: Viết test thất bại.**
  - `phone.test.ts`:
    - `normalizePhone` của `"0912 345 678"`, `"+84 912.345.678"`, `"84912345678"`, `"0912-345-678"` đều cho `"0912345678"`;
    - `"12345"`, `"09123456789"`, `"abc"` cho `null`;
    - `formatPhone("0912345678")` là `"0912 345 678"`.
  - `blank.test.ts`: `isBlank` trả `true` cho `null`, `{tf:[null,null,null,null]}`, `{text:"  "}`, và `false` cho `{choice:"A"}`, `{tf:[true,null,null,null]}`, `{text:"0"}`.
  - `schema-p2.test.ts` (PGlite, đã áp migration):
    - chèn 2 attempt `in_progress` cùng `(assignmentId, studentId)` thì lần thứ hai lỗi unique;
    - một attempt `in_progress` và một attempt `submitted` thì chèn được;
    - target có cả `classId` lẫn `studentId` thì lỗi check;
    - xoá exam còn assignment thì lỗi FK;
    - `seedClass` với `members` tạo đúng số dòng `class_members`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/core test && pnpm --filter @ttc/api test -- schema-p2`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
  - Sửa schema rồi sinh migration `0001`.
  - Viết `phone.ts`, `isBlank` và `api-types.ts`. Export tất cả từ `@ttc/core`.
  - Viết các seed helper.
  - `createTestDb` phải áp cả hai migration.
- [ ] **Step 4:** Chạy `pnpm -r test && pnpm -r typecheck`. Kết quả mong đợi: PASS, gồm cả 427 test của P1.
- [ ] **Step 5:** Commit `feat(db): P2 schema (classes, assignments, attempts) + shared api types`.

---

### Task 2: Đăng nhập cho học sinh, đổi mật khẩu, quên mật khẩu

**Files:**
- Modify: `apps/api/src/auth/middleware.ts`, `apps/api/src/auth/session.ts` (`AuthUser` thêm `mustChangePassword`), `apps/api/src/routes/auth.ts`
- Create: `apps/api/src/auth/passwords-temp.ts`, `apps/api/test/auth-p2.test.ts`

**Interfaces:**
- Consumes: `normalizePhone` và `Me` (Task 1), `hashPassword`, `verifyPassword`, `DUMMY_HASH`.
- Produces:
  - `generateTempPassword(): string`, theo Global Constraints.
  - `RequireUserOpts` thêm `allowMustChange?: boolean`. Thứ tự kiểm tra: xác thực (401), rồi must-change (403), rồi vai trò (403 `forbidden`). Mặc định là chặn: user có `mustChangePassword` thì nhận 403 `{error:"must_change_password"}`. Các route `/auth/me`, `/auth/logout` và `/auth/change-password` bật `allowMustChange`.
  - `POST /auth/login {username, password}`:
    - Nếu `normalizePhone(username)` khác null thì tìm theo `users.phone`, không thì tìm theo `username`, trong đó học sinh so không phân biệt hoa thường.
    - Học sinh không có membership `active` nào nhưng có ít nhất một `pending` thì nhận 403 `{error:"pending_approval"}` và không tạo phiên.
    - Thành công thì cập nhật `lastLoginAt` và trả `{user: Me}`.
  - `GET /auth/me` trả `{user: Me}`.
  - `POST /auth/change-password {currentPassword?, newPassword}`:
    - `newPassword` dưới 8 ký tự thì 400 `weak_password`.
    - Bắt buộc gửi `currentPassword` khi `mustChangePassword = false`; sai thì 401 `invalid_credentials`.
    - Thành công: đặt `mustChangePassword = false`, xoá mọi phiên khác của user (giữ phiên hiện tại) và trả 204.
  - `POST /auth/forgot {phone}`: luôn trả 204. Nếu có học sinh mang SĐT đó thì đặt `resetRequestedAt = now`.

- [ ] **Step 1: Viết test thất bại:**
  - học sinh đăng nhập được bằng `"0912 345 678"`, bằng `"ttc-0001"` (chữ thường) và bằng `"TTC-0001"`;
  - học sinh chỉ có membership `pending` nhận 403 `pending_approval` và response không có `set-cookie`;
  - đăng nhập thành công thì `lastLoginAt` khác null;
  - học sinh có `mustChange` gọi `GET /exams` nhận 403 `must_change_password` (không phải `forbidden`, vì kiểm tra must-change chạy trước kiểm tra vai trò), còn `GET /auth/me` thì 200 với `mustChangePassword: true`;
  - đổi mật khẩu khi `mustChange` không cần `currentPassword` và trả 204, sau đó `/auth/me` có `mustChangePassword: false`;
  - một phiên khác của cùng user nhận 401 sau khi đổi mật khẩu;
  - `newPassword: "1234567"` nhận 400 `weak_password`;
  - khi không có `mustChange`, thiếu hoặc sai `currentPassword` nhận 401;
  - `forgot` với SĐT không tồn tại nhận 204 và không có thay đổi gì; với SĐT có thật nhận 204 và `resetRequestedAt` được đặt;
  - `generateTempPassword()` chạy 50 lần: mỗi kết quả khớp `/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- auth`. Kết quả mong đợi: FAIL ở test mới, test cũ ở `auth.test.ts` vẫn PASS.
- [ ] **Step 3:** Viết code. Login vẫn luôn băm đúng một lần, kể cả khi không tìm thấy user.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): student login, change/forgot password, must-change guard`.

---

### Task 3: Lớp, học sinh, đăng ký bằng mã lớp

**Files:**
- Create: `apps/api/src/classes/{access,students}.ts`, `apps/api/src/routes/{classes,students,public,me}.ts`, `apps/api/test/classes.test.ts`
- Modify: `apps/api/src/app.ts` (gắn route; `AppDeps` thêm `config?: { zaloUrl?: string | null }`), `apps/api/src/index.ts` và `scripts/dev-server.ts` (truyền `zaloUrl` lấy từ env `ZALO_URL`)

**Interfaces:**
- Consumes: `generateTempPassword` (Task 2), `normalizePhone`, các kiểu `ClassSummary`, `ClassDetail`, `ClassMember` (Task 1).
- Produces, hàm:
  - `nextStudentCode(db): Promise<string>`. Lấy số lớn nhất hiện có cộng 1. Gặp lỗi unique thì thử lại tối đa 3 lần.
  - `ownsClass(db, teacherId, classId): Promise<boolean>`
  - `teacherOwnsStudent(db, teacherId, studentId): Promise<boolean>`: đúng khi học sinh là thành viên (mọi status) của một lớp do giáo viên này tạo.
- Produces, route của giáo viên. Mọi route lớp đều kiểm tra quyền sở hữu; lớp không thuộc giáo viên thì trả 404 `not_found`.
  - `POST /classes {name, code, selfRegister}`:
    - 201 trả `ClassSummary`.
    - Mã lớp sai định dạng thì 400 `invalid_body`. Trùng mã thì 409 `class_code_exists`.
  - `GET /classes` trả `ClassSummary[]`. Lớp đang mở xếp trước, lớp lưu trữ xếp sau.
  - `GET /classes/:id` trả `ClassDetail`.
  - `PATCH /classes/:id {name?, selfRegister?, archived?}`. `archived: true` thì đặt `archivedAt` và tắt `selfRegister`.
  - `POST /classes/:id/members/:userId/approve` và `POST /classes/:id/members/:userId/reject` trả 204.
  - `POST /classes/:id/approve-all` trả `{approved: n}`.
  - `POST /classes/:id/students {name, phone?, school?, grade?}`:
    - Tạo học sinh với `mustChangePassword = true` và membership `active`.
    - 201 trả `{userId, username, tempPassword}`.
    - SĐT đã có người dùng thì 409 `phone_exists`.
  - `POST /students/:id/reset-password`:
    - Kiểm tra bằng `teacherOwnsStudent`.
    - Trả `{tempPassword}`. Đặt `mustChange = true`, xoá `resetRequestedAt` và xoá mọi phiên của học sinh.
  - `GET /students?q=` trả `{userId, name, username, classNames}[]`: học sinh `active` thuộc các lớp của giáo viên, tìm theo tên, username hoặc SĐT, tối đa 20 kết quả.
- Produces, route công khai và route của học sinh:
  - `GET /public/classes/:code`: trả `{name, teacherName}`. Không có lớp hoặc lớp đã lưu trữ thì 404 `class_not_found`. Lớp tắt `selfRegister` thì 403 `registration_closed`.
  - `GET /public/config` trả `{zaloUrl: string | null}`.
  - `POST /auth/register {classCode, name, phone, grade?, school?, password}`:
    - Tạo học sinh cùng membership `pending`, trả 201 `{status:"pending"}`.
    - SĐT sai thì 400 `invalid_body`. Mật khẩu dưới 8 ký tự thì 400 `weak_password`.
    - SĐT đã có người dùng thì 409 `phone_exists`.
    - Mã lớp gặp lỗi giống như ở `GET /public/classes/:code`.
  - `GET /me/classes` (học sinh) trả `{id, name, teacherName, studentCount, status}[]`.
  - `POST /me/classes/join {code}`:
    - Tạo membership `pending`, trả 201.
    - Đã là thành viên (`pending` hoặc `active`) thì 409 `already_member`. Trước đó bị `rejected` thì đặt lại thành `pending`.

- [ ] **Step 1: Viết test thất bại:**
  - tạo lớp với `code: " hsa-k25 "` thì lưu thành `HSA-K25`; tạo lần hai cùng mã nhận 409;
  - giáo viên B gọi `GET /classes/<id lớp của A>` nhận 404;
  - `POST /classes/:id/students` hai lần cho ra `TTC-0001` rồi `TTC-0002`; `tempPassword` dùng đăng nhập được và `/auth/me` báo `mustChangePassword: true`;
  - register qua mã lớp thì `ClassDetail.pending` có 1 người và đăng nhập nhận `pending_approval`; sau `approve` thì đăng nhập được, sau `reject` thì đăng nhập không còn bị chặn pending nhưng `GET /me/classes` không có lớp ở trạng thái `active`;
  - `approve-all` với 3 người chờ trả `{approved: 3}`;
  - `reset-password`: phiên cũ của học sinh nhận 401, `resetRequestedAt` về null, mật khẩu tạm mới đăng nhập được;
  - giáo viên B reset học sinh của A nhận 404;
  - `GET /public/classes/HSA-K25` trả tên lớp và tên giáo viên; lớp lưu trữ trả 404; lớp tắt tự đăng ký trả 403;
  - `join` lần hai nhận 409 `already_member`;
  - `ClassMember.avg10` là null khi học sinh chưa nộp bài nào.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- classes`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Các số liệu đếm trong `ClassSummary` và `ClassMember` (`submittedCount`, `avg10`, `openAssignments`) tính bằng một truy vấn gộp cho mỗi danh sách, không truy vấn lặp theo từng dòng. Bảng `attempts` chưa có dữ liệu cho tới Task 5 nên lúc này các số liệu đều bằng 0 hoặc null.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): classes, student accounts, self-registration`.

---

### Task 4: Giao đề

**Files:**
- Create: `apps/api/src/assignments/access.ts`, `apps/api/src/routes/assignments.ts`, `apps/api/test/assignments.test.ts`
- Modify: `apps/api/src/routes/me.ts`, `apps/api/src/routes/exams.ts`, `apps/api/src/app.ts`

**Interfaces:**
- Consumes: `ownsClass`, `teacherOwnsStudent` (Task 3), các kiểu `AssignmentSummary`, `StudentAssignment`, `StudentAssignmentDetail` (Task 1).
- Produces, hàm:
  - `studentAssignmentIds(db, studentId): SQL`: subquery các assignment mà học sinh được nhận, gồm target trực tiếp là học sinh, hoặc target là lớp mà học sinh đang `active`.
  - `canAccessAssignment(db, assignmentId, studentId): Promise<boolean>`
- Produces, route của giáo viên:
  - `POST /assignments {examId, targets: {classIds: string[], studentIds: string[]}, mode, durationMinutes?, opensAt?, dueAt?, maxAttempts: number | null, shuffleQuestions, shuffleChoices, reveal}`. Trả 201 `AssignmentSummary`. Các lỗi:
    - Đề chưa xuất bản: 409 `exam_not_published`.
    - Không có target nào, hoặc target không thuộc giáo viên: 400 `invalid_target`.
    - `mode = "test"` mà không có `durationMinutes` và đề cũng không có `durationMinutes`: 400 `invalid_body`.
    - `dueAt <= opensAt`: 400 `invalid_body`.
    - `reveal = "after_due"` mà không có `dueAt`: 400 `invalid_body`.
    - `maxAttempts` không phải null hoặc số nguyên 1–20: 400 `invalid_body`.
    - `opensAt` mặc định là `now`.
  - `GET /assignments?classId=` trả `AssignmentSummary[]`, mới nhất trước. `targetsLabel` có dạng `"Lớp HSA K25 + 1 học sinh"`.
  - `GET /classes/:id/assignments` cũng trả `AssignmentSummary[]`.
  - `PATCH /assignments/:id {opensAt?, dueAt?, reveal?}`. Ràng buộc như khi tạo.
  - `DELETE /assignments/:id` trả 204. Đã có attempt thì 409 `has_attempts`.
  - Thay đổi P1: `POST /exams/:id/unpublish` và `DELETE /exams/:id` trả 409 `exam_assigned` khi đề có assignment.
- Produces, route của học sinh:
  - `GET /me/assignments` trả `StudentAssignment[]`. Chỉ gồm assignment có `opensAt <= now`, sắp theo hạn nộp gần nhất trước, assignment không có hạn xếp cuối. Cách tính `state`:
    - `in_progress`: có attempt đang mở.
    - `done`: có ít nhất 1 attempt đã nộp, và hoặc đã hết lượt làm, hoặc đã quá hạn nộp.
    - `closed`: đã quá hạn nộp mà chưa có attempt nào.
    - `not_started`: các trường hợp còn lại, kể cả khi đã nộp nhưng vẫn còn lượt.
  - `GET /me/assignments/:id` trả `StudentAssignmentDetail`. Không được nhận đề, hoặc đề chưa mở, thì 404. `topics` là các tag câu hỏi khác nhau của đề, theo thứ tự xuất hiện.

- [ ] **Step 1: Viết test thất bại:**
  - giao đề nháp nhận 409 `exam_not_published`;
  - giao cho lớp có 2 học sinh `active` và 1 học sinh `pending`, cộng thêm 1 học sinh lẻ, thì `targeted = 3`;
  - học sinh `pending` gọi `GET /me/assignments` nhận danh sách rỗng;
  - `opensAt` ở tương lai thì học sinh không thấy đề; dời `clock.now` qua mốc đó thì thấy;
  - `reveal: "after_due"` không có `dueAt` nhận 400;
  - giáo viên B giao cho lớp của A nhận 400 `invalid_target`;
  - gỡ xuất bản đề đã giao nhận 409 `exam_assigned`;
  - `DELETE` assignment chưa có attempt nhận 204;
  - `GET /me/assignments/:id` của assignment không giao cho mình nhận 404;
  - `mode: "test"` mà thiếu `durationMinutes` thì lấy 90 từ `exam.durationMinutes` (bundle `makeBundle`).
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- assignments`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Tạo assignment và các target trong cùng một transaction.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): assignments (targets, config) + student assignment list`.

---

### Task 5: Làm bài: bắt đầu, xem đề, tự lưu, nộp, tự chốt

**Files:**
- Create: `apps/api/src/attempts/{shuffle,view,finalize}.ts`, `apps/api/src/routes/attempts.ts`, `apps/api/test/attempts.test.ts`
- Modify: `apps/api/src/routes/me.ts`, `apps/api/src/app.ts`

**Interfaces:**
- Consumes: `canAccessAssignment` (Task 4), `gradeQuestion`, `isBlank`, `rowToQuestion` (P1), các kiểu `AttemptView`, `StudentItem`, `SavedAnswer` (Task 1).
- Produces, hàm:
  - `buildQuestionOrder(qs: {number: number; groupKey: string | null}[], shuffle: boolean, rand: () => number): number[]`
    - Mỗi đơn vị là một nhóm (các câu của nhóm xếp theo `number` tăng dần) hoặc một câu lẻ.
    - Không trộn thì các đơn vị xếp theo `number` nhỏ nhất của đơn vị.
    - Có trộn thì dùng Fisher–Yates trên các đơn vị.
  - `buildChoiceOrders(mcqNumbers: number[], shuffle: boolean, rand: () => number): Record<string, Letter[]> | null`
  - `toStudentItems(questions, groupKeys, order, choiceOrders): StudentItem[]`. Chỉ giữ các trường của `StudentItem`. `choices[i].key` là chữ cái gốc, còn chữ cái hiển thị (A–D theo vị trí) do client tự đánh.
  - `finalizeAttempt(db, attemptId, now, auto: boolean): Promise<{score: number; maxScore: number}>`. Chấm mọi câu, ghi `correct` và `points` vào `attempt_answers` (câu chưa trả lời cũng có dòng với `correct = false`, `points = 0`), sau đó đặt `status = 'submitted'` và `score`. `submittedAt` lấy `deadlineAt` khi `auto`, ngược lại lấy `now`.
  - `finalizeExpired(db, filter: {studentId?: string; assignmentId?: string}, now): Promise<number>`. Chốt mọi attempt `in_progress` có `deadlineAt + 30 giây < now`. Phải gọi hàm này ở đầu `GET /me/assignments`, `GET /me/assignments/:id`, `GET /attempts/:id`, `PUT …/answers`, cùng mọi route điểm, kết quả, tổng quan của Task 6 và Task 7.
- Produces, route (chỉ học sinh chủ attempt gọi được; attempt của người khác thì 404):
  - `POST /me/assignments/:id/attempts`. Đã có attempt đang mở thì trả 200 `{attemptId, mode}` của attempt đó. Ngược lại kiểm tra lần lượt:
    - `opensAt > now`: 409 `not_opened`.
    - `dueAt <= now`: 409 `past_due`.
    - Số attempt ≥ `maxAttempts`: 409 `max_attempts_reached`.
    - Qua hết thì tạo attempt mới, trả 201 `{attemptId, mode}`. Mode `test`: `deadlineAt = min(now + durationMinutes, dueAt)`. Mode `practice`: `deadlineAt = null`.
    - Hai request đồng thời đụng unique index thì bắt lỗi và trả attempt đang mở.
  - `GET /attempts/:id` trả `AttemptView`. Trường `checked` chỉ có dữ liệu ở mode practice. `serverNow` lấy từ `c.get("now")()`.
  - `PUT /attempts/:id/answers {answers: {number, response?, flagged?}[]}`:
    - Mỗi request tối đa 200 phần tử. Upsert từng dòng: chỉ ghi đè `response` nếu body có khoá đó, chỉ ghi đè `flagged` nếu body có khoá đó.
    - `number` không có trong đề: 400 `invalid_body`.
    - Attempt đã nộp, hoặc đã quá `deadlineAt + 30 giây`: chốt (nếu chưa chốt) rồi trả 409 `{error:"attempt_closed", attemptId}`.
    - Mode practice: đổi `response` của câu đã `checkedAt` thì 409 `already_checked`.
    - Thành công trả 200 `{savedAt, serverNow}`.
  - `POST /attempts/:id/submit`:
    - Còn trong `deadlineAt + 30 giây` (hoặc là practice): chốt với `auto = false`.
    - Quá mốc đó: chốt với `auto = true`.
    - Đã nộp rồi thì trả lại kết quả cũ.
    - Luôn trả 200 `{attemptId, status:"submitted", score, maxScore, autoSubmitted}`.

- [ ] **Step 1: Viết test thất bại.** Thêm vào `test/harness.ts` hàm `deepKeys(v: unknown): Set<string>`, trả mọi tên khoá có trong một giá trị JSON (duyệt đệ quy).
  - `buildQuestionOrder`: với 6 câu, trong đó câu 2, 3, 4 thuộc nhóm `g1`, và `rand` cố định cho 100 seed: mọi kết quả đều chứa đúng `[2,3,4]` liền nhau, đủ cả 6 số, không trùng. Khi `shuffle = false` kết quả là `[1,2,3,4,5,6]`.
  - Bắt đầu bài: nhận 201; gọi lại nhận 200 cùng `attemptId`. Với `durationMinutes: 75` và `dueAt = now + 20 phút` thì `deadlineAt = now + 20 phút`.
  - Gọi `Promise.all` hai lần bắt đầu: chỉ có 1 attempt trong DB.
  - `GET /attempts/:id`: dùng `deepKeys(json)` duyệt đệ quy mọi khoá, kết quả không chứa `answer`, `accept`, `solution`, `videoUrl`. Có `shuffleChoices` thì `choices.map(c => c.key)` là một hoán vị của ABCD và giữ nguyên qua hai lần GET.
  - Lưu: lưu câu 1 rồi lưu câu 2 và đánh dấu câu 1, sau đó GET thấy cả hai câu và `flagged` của câu 1 là `true`.
  - Nộp đúng giờ: ở `clock = deadline + 29 giây` thì nộp được với `autoSubmitted: false` và có `score`.
  - Nộp muộn: ở `clock = deadline + 31 giây` thì PUT nhận 409 `attempt_closed`, nộp nhận 200 với `autoSubmitted: true` và `submittedAt` bằng `deadlineAt`.
  - `GET /me/assignments` ở `deadline + 5 phút`, chưa từng gọi nộp: attempt đã được chốt, `state` là `done` (với `maxAttempts = 1`).
  - Lượt làm: `maxAttempts: 1` thì sau khi nộp, bắt đầu lại nhận 409 `max_attempts_reached`. `maxAttempts: null` thì bắt đầu được lần 2 với `attemptNo = 2`.
  - Học sinh khác gọi `GET /attempts/:id` nhận 404.
  - Điểm: trả lời đúng mcq và sai short_answer, đúng 3 ý true_false thì `score = 1 + 0 + 0.5`, `maxScore = 3`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- attempts`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
  - `rand` mặc định lấy từ `crypto.getRandomValues`. Route cho phép tiêm `rand` qua `AppDeps.rand?: () => number` để test cố định kết quả.
  - Lưu bài và nộp bài chạy trong transaction, đọc attempt bằng `select … for update`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): attempts (start, shuffle, autosave, submit, lazy auto-submit)`.

---

### Task 6: Ôn tập (kiểm tra từng câu), kết quả và lịch sử

**Files:**
- Create: `apps/api/src/attempts/result.ts`, `apps/api/test/practice-result.test.ts`
- Modify: `apps/api/src/routes/{attempts,me}.ts`

**Interfaces:**
- Consumes: `finalizeAttempt`, `toStudentItems` (Task 5), các kiểu `ResultView`, `Reveal1`, `HistoryItem` (Task 1).
- Produces:
  - `POST /attempts/:id/check {number, response}`, chỉ dành cho practice. Assignment ở mode test thì 400 `not_practice`.
    - Câu đã kiểm tra rồi thì 409 `already_checked`.
    - Thành công: lưu `response`, `checkedAt`, `correct`, `points` và trả `Reveal1`.
  - `buildResult(db, attemptId, viewer: {role, id}, now): Promise<ResultView>`. Quy tắc `reveal`:
    - Người xem là giáo viên sở hữu assignment: `"full"`.
    - Học sinh, `reveal = after_submit` hoặc mode practice: `"full"`.
    - Học sinh, `after_due`: `"full"` nếu `now >= dueAt`, ngược lại `"pending"` với `revealAt = dueAt`.
    - Học sinh, `never`: `"score_only"`.
    - `"pending"`: `questions` có `response`, `correct`, `points` nhưng không có `answer`, `accept`, `solution`, `videoUrl`.
    - `"score_only"`: `questions = []`.
    - `summary`: `blank` đếm theo `isBlank`, `correct` đếm theo `correct = true`, còn lại là `wrong`.
    - `byTag`: mỗi tag của câu tính một lần cho mỗi câu, theo thứ tự xuất hiện đầu tiên.
  - `GET /attempts/:id/result`. Học sinh chủ attempt hoặc giáo viên sở hữu assignment gọi được. Attempt chưa nộp thì 409 `not_submitted`.
  - `GET /me/attempts` trả `HistoryItem[]`: các attempt đã nộp, mới nhất trước.

- [ ] **Step 1: Viết test thất bại:**
  - `check` câu mcq đúng trả `{correct: true, answer: "C"}` kèm `solution`; `check` lại câu đó nhận 409; sau đó `PUT` đổi `response` của câu đó nhận 409 `already_checked`;
  - `check` trên assignment test nhận 400 `not_practice`;
  - `GET /attempts/:id` của practice có `checked` gồm đúng 1 phần tử;
  - kết quả `after_submit`: `reveal: "full"` và câu có `answer`;
  - `after_due` trước hạn: `reveal: "pending"` và `deepKeys` không có `answer`, `solution`; dời `clock` qua `dueAt` thì thành `"full"`;
  - `never`: `questions` rỗng nhưng `summary` vẫn đúng;
  - giáo viên xem bài có `reveal: "never"` vẫn nhận `"full"`;
  - đề 3 câu (1 đúng, 1 sai, 1 bỏ trống) cho `summary` là `{1, 1, 1}`;
  - `byTag` với câu gắn `["ham-so", "vd"]` cho ra 2 dòng;
  - `GET /me/attempts` có 1 phần tử sau khi nộp.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- practice-result`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): practice check, result reveal rules, history`.

---

### Task 7: Bảng điểm, tổng quan giáo viên, chấm lại khi sửa đáp án

**Files:**
- Create: `apps/api/src/attempts/regrade.ts`, `apps/api/src/routes/teacher.ts`, `apps/api/test/scores.test.ts`
- Modify: `apps/api/src/routes/{assignments,exams}.ts`, `apps/api/src/app.ts`

**Interfaces:**
- Consumes: `finalizeExpired`, `gradeQuestion`, các kiểu `ScoresView`, `TeacherOverview` (Task 1).
- Produces:
  - `GET /assignments/:id/scores` trả `ScoresView`.
    - Mỗi học sinh được nhận đề có đúng một dòng, lấy attempt đã nộp có điểm cao nhất; bằng điểm thì lấy bài nộp sớm hơn.
    - Sắp theo điểm giảm dần, học sinh chưa làm xếp cuối.
    - `durationMinutes = round((submittedAt − startedAt) / 60000)`.
  - `GET /teacher/overview` trả `TeacherOverview`.
    - `students`: số học sinh `active` khác nhau, chỉ tính lớp chưa lưu trữ.
    - `submissions7d`: số bài nộp trong `[now − 7 ngày, now)`; `submissionsPrev7d`: số bài nộp trong `[now − 14 ngày, now − 7 ngày)`.
    - `topClass`: lớp đông học sinh nhất, `avg10` tính trên các bài nộp của lớp; lớp chưa có bài nộp thì `null`.
    - `openAssignments`: assignment có `dueAt` null hoặc `dueAt > now`, tối đa 5.
    - `todos.flaggedExams`: số đề nháp có câu mang tag `can-kiem-tra`; `todos.flaggedQuestions`: tổng số câu đó.
  - `regradeQuestion(db, examId, number, now): Promise<number>`. Chấm lại câu `number` ở mọi attempt đã nộp của các assignment dùng đề này, cập nhật `attempt_answers.correct` và `points`, rồi tính lại `attempts.score` bằng tổng `points` của attempt. Trả số attempt đã đổi.
  - Thay đổi P1: `PATCH /exams/:id/questions/:number` gọi `regradeQuestion` khi body đổi `answer`, `accept` hoặc `points`, và response thêm trường `regraded: n`.

- [ ] **Step 1: Viết test thất bại:**
  - 3 học sinh được giao, 2 em nộp với 2 và 1 điểm: `stats` là `{submitted: 2, targeted: 3, avgScore: 1.5, topScore: 2}`, có 3 dòng và dòng cuối có `score: null`;
  - học sinh làm 2 lượt (1 điểm, 3 điểm) thì dòng của em có `score: 3`;
  - attempt bị chốt tự động có `autoSubmitted: true` trong dòng điểm;
  - `overview`: 2 lớp (1 lớp lưu trữ), 1 học sinh `pending` và 1 yêu cầu đặt lại mật khẩu cho `todos.pendingMembers = 1`, `todos.resetRequests = 1`, và `openClasses` là 1;
  - bài nộp lúc `now − 3 ngày` và `now − 10 ngày` cho `submissions7d = 1`, `submissionsPrev7d = 1`;
  - sửa đáp án câu mcq của đề đã giao từ `C` sang `B`: học sinh từng chọn `B` tăng 1 điểm, học sinh chọn `C` giảm 1 điểm, response có `regraded: 2`, và `GET /attempts/:id/result` của học sinh phản ánh điểm mới;
  - giáo viên B gọi scores của assignment do A giao nhận 404.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- scores`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Số liệu thống kê tính bằng SQL gộp. Riêng phần chấm lại phải chạy bằng JS (vì cần `gradeQuestion`), nhưng chỉ đọc các dòng của đúng một câu.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): scoreboard, teacher overview, regrade on answer edit`.

---

### Task 8: Web: điều hướng theo vai trò và các màn tài khoản

**Files:**
- Modify: `apps/web/src/router.tsx`, `apps/web/src/pages/Login.tsx`, `apps/web/src/lib/auth.ts` (`AuthUser` đổi thành `Me` của core)
- Create: `apps/web/src/pages/auth/{Register,Pending,Forgot,ChangePassword}.tsx`, `apps/web/src/pages/student/Layout.tsx`, `apps/web/src/components/student/TabBar.tsx`, `apps/web/test/{auth-pages,StudentLayout}.test.tsx`

**Interfaces:**
- Consumes: hợp đồng route của Task 2 và Task 3 (qua `mockApi`), kiểu `Me`.
- Produces:
  - Route `/register`, `/pending`, `/forgot`, `/change-password` nằm ngoài layout.
  - `/` dùng `StudentLayout`, có tab bar. Các route con được thêm ở Task 9–12.
  - `StudentLayout` đọc `useMe()`:
    - 401 thì chuyển tới `/login`.
    - `role = teacher` thì chuyển tới `/teacher`.
    - `mustChangePassword` thì chuyển tới `/change-password`.
  - `TabBar` có các tab Trang chủ (`/`), Kết quả (`/history`) và Tài khoản (`/me`). Tab Tài liệu ẩn cho tới P4.
  - Login:
    - Nhãn ô nhập là "Số điện thoại hoặc mã học sinh" như design `Main`.
    - Thành công thì giáo viên vào `/teacher`, học sinh vào `/change-password` nếu `mustChangePassword`, ngược lại vào `/`.
    - Gặp 403 `pending_approval` thì chuyển tới `/pending`.
    - Link "Quên mật khẩu?" trỏ tới `/forgot`, link "Đăng ký vào lớp" trỏ tới `/register`.
  - Register (`DangKy`):
    - Ô mã lớp gọi `GET /public/classes/:code` khi blur; tìm thấy thì hiện "✓ <tên lớp> · <tên giáo viên>".
    - Gửi form thì chuyển tới `/pending`, truyền tên lớp qua `state`.
    - Lỗi `phone_exists` hiện "Số điện thoại đã có tài khoản. Hãy đăng nhập rồi tham gia lớp bằng mã trong mục Tài khoản."
  - Pending (`ChoDuyet`) và Forgot (`QuenMatKhau`): nút Zalo chỉ hiện khi `GET /public/config` trả `zaloUrl` khác null.
  - ChangePassword (`DoiMatKhau`):
    - Hai ô nhập phải khớp nhau và đủ 8 ký tự; sai thì hiện lỗi ngay tại chỗ.
    - Khi `mustChangePassword = false` (người dùng mở từ trang Tài khoản) thì hiện thêm ô "Mật khẩu hiện tại".
    - Lưu xong thì invalidate `ME_KEY` rồi chuyển tới `/`.

- [ ] **Step 1: Viết test thất bại** (dùng `renderRoute` và `mockApi` có sẵn trong `test/helpers.tsx`; thêm fixture `student: Me` cạnh `teacher`):
  - login học sinh chuyển tới `/`; login với `mustChangePassword` chuyển tới `/change-password`; login nhận 403 `pending_approval` hiện màn Pending;
  - mở `/` khi đang đăng nhập bằng giáo viên thì chuyển tới `/teacher`;
  - Register: blur ô mã lớp gọi `GET /public/classes/HSA-K25` và hiện tên lớp; submit gửi đúng body và hiện màn Pending;
  - ChangePassword: hai ô không khớp thì không gọi API; khớp thì gọi `POST /auth/change-password` rồi chuyển tới `/`;
  - Forgot: submit gọi `POST /auth/forgot` và hiện "Đã gửi.";
  - không có `zaloUrl` thì không có nút "Nhắn thầy qua Zalo".
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: FAIL ở test mới.
- [ ] **Step 3:** Viết code theo design các màn `Main`, `DangKy`, `ChoDuyet`, `QuenMatKhau`, `DoiMatKhau`, `HsTabBar`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test && pnpm --filter @ttc/web typecheck`. Kết quả mong đợi: PASS, test cũ của `Login` đã được cập nhật theo luồng mới.
- [ ] **Step 5:** Commit `feat(web): role routing, register/pending/forgot/change-password`.

---

### Task 9: Web: trang chủ học sinh, chi tiết đề, lịch sử, tài khoản

**Files:**
- Create: `apps/web/src/pages/student/{Home,AssignmentDetail,History,Account}.tsx`, `apps/web/test/student-home.test.tsx`
- Modify: `apps/web/src/router.tsx`

**Interfaces:**
- Consumes: `GET /me/assignments`, `GET /me/assignments/:id`, `POST /me/assignments/:id/attempts`, `GET /me/attempts`, `GET /me/classes`, `POST /me/classes/join`; các kiểu `StudentAssignment`, `StudentAssignmentDetail`, `HistoryItem`.
- Produces: các route `/` (Home), `/assignments/:id`, `/history`, `/me`.
  - **Home (`HsTrangChu`):**
    - Nếu có assignment `in_progress` mode test thì hiện banner "ĐANG LÀM DỞ · còn N phút" với nút "Làm tiếp", dẫn tới `/attempts/:attemptId`.
    - Có các bộ lọc Tất cả, Chưa làm (`not_started` hoặc `in_progress`), Đã xong (`done`), và "Chuyên đề ▾" (lọc theo `tags`). Tất cả lọc ở phía client.
    - Thẻ đề có nhãn KIỂM TRA hoặc ÔN TẬP và dòng trạng thái như design: "Chưa làm · Bắt đầu ›", "12/30 câu · Ôn tiếp ›", "Đã xong · 38/50 điểm · Xem lại ›".
  - **AssignmentDetail (`HsChiTietDe`):**
    - Các ô thông tin: số câu, số phút ("không giới hạn" nếu practice), lượt đã làm trên tối đa ("∞" nếu `maxAttempts = null`).
    - Phần "Lưu ý khi làm bài" sinh từ cấu hình: có trộn thì hiện câu về trộn; dòng về lời giải lấy theo `reveal` ("Lời giải mở sau hạn nộp" / "Xem đáp án ngay khi nộp" / "Chỉ xem điểm").
    - Nút "Bắt đầu làm bài" gọi `POST .../attempts`, rồi chuyển tới `/attempts/:id` nếu test, `/practice/:id` nếu practice.
    - Lỗi 409 hiện bằng tiếng Việt: `past_due` → "Đã hết hạn nộp", `max_attempts_reached` → "Bạn đã dùng hết lượt làm", `not_opened` → "Đề chưa mở".
  - **History:** danh sách `HistoryItem`, bấm vào dẫn tới `/attempts/:id/result`.
  - **Account (`HsTaiKhoan`):** thông tin cá nhân (SĐT hiển thị bằng `formatPhone`, mã học sinh), danh sách lớp kèm trạng thái "Đang học" hoặc "Chờ duyệt", và các mục "Đổi mật khẩu" (→ `/change-password`), "Tham gia lớp khác bằng mã" (hộp nhập gọi `join`), "Liên hệ thầy (Zalo)" (ẩn nếu không có `zaloUrl`), "Đăng xuất".

- [ ] **Step 1: Viết test thất bại:**
  - Home với 3 assignment mẫu (mỗi state một cái): bấm "Đã xong" chỉ còn 1 thẻ, thẻ đó chứa "38/50";
  - banner "Làm tiếp" có link tới `/attempts/at1`;
  - AssignmentDetail: bấm "Bắt đầu làm bài" với mode practice chuyển tới `/practice/at2`; nhận 409 `max_attempts_reached` thì hiện "Bạn đã dùng hết lượt làm";
  - Account: nhập mã `HKG-01` rồi gửi thì gọi `POST /me/classes/join` với body `{code:"HKG-01"}`, và lớp mới xuất hiện với nhãn "Chờ duyệt" sau khi refetch.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): student home, assignment detail, history, account`.

---

### Task 10: Web: làm bài kiểm tra (đồng hồ, tự lưu, danh sách câu, nộp)

**Files:**
- Create: `apps/web/src/lib/{clock,autosave}.ts`, `apps/web/src/components/student/{AnswerInput,QuestionNavSheet,Timer}.tsx`, `apps/web/src/pages/student/TakeTest.tsx`, `apps/web/test/{clock,autosave,TakeTest}.test.ts(x)`
- Modify: `apps/web/src/router.tsx`

**Interfaces:**
- Consumes: `GET /attempts/:id`, `PUT /attempts/:id/answers`, `POST /attempts/:id/submit`; các kiểu `AttemptView`, `SavedAnswer`; các component `RichContent` và `choiceLayout` của P1.
- Produces, hàm:
  - `serverOffsetMs(serverNowIso: string, clientNowMs: number): number`
  - `remainingMs(deadlineIso: string, offsetMs: number, clientNowMs: number): number`. Không bao giờ âm.
  - `formatClock(ms: number): string`, ví dụ `"52:14"`; từ 1 giờ trở lên thì `"1:05:09"`.
  - `createAutosaver(o: {attemptId: string; send: (answers: AnswerPatch[]) => Promise<void>; storage: Storage; delayMs?: number}): {set(p: AnswerPatch): void; flush(): Promise<void>; pending(): AnswerPatch[]; dispose(): void}`
    - Kiểu `AnswerPatch = {number: number; response?: AnswerResponse | null; flagged?: boolean}`.
    - Gộp theo `number`, thay đổi sau ghi đè thay đổi trước.
    - Ghi trạng thái chờ gửi xuống `storage` dưới khoá `ttc:pending:<attemptId>` ngay khi `set`.
    - Gửi sau `delayMs` (mặc định 1500 ms).
    - Gửi thành công thì xoá đúng các mục đã gửi; mục nào bị sửa lại trong lúc đang gửi thì giữ lại.
    - Gửi lỗi thì giữ nguyên và thử lại theo chu kỳ 5 giây. Sự kiện `online` cũng kích hoạt gửi lại.
    - Khi tạo mới mà `storage` đã có dữ liệu chờ thì gửi ngay.
  - `AnswerInput({item, value, onChange, disabled})`: mcq là 4 ô chọn hiển thị chữ A–D theo vị trí; true_false là 4 hàng Đ/S; short_answer là ô nhập kèm phím `−`, `/`, `,` như design `HsOnTap`.
- Produces, route `/attempts/:id` (`HsLamBai`):
  - Một câu mỗi màn hình. Thanh trên có đồng hồ, "Câu N/Tổng", trạng thái lưu ("Đang lưu…" / "Đã lưu" / "Chưa lưu được · sẽ thử lại"). Nút đánh dấu câu. Nút "‹ Câu trước" và "Câu sau ›".
  - Câu thuộc nhóm có đoạn dẫn thì hiện đoạn dẫn ở trên, kèm nhãn "Đoạn dẫn chung · câu a–b" (theo vị trí hiển thị).
  - Bấm vào "Câu N/Tổng" mở `QuestionNavSheet` (`HsNopBai`): lưới số câu tô màu đã làm / đánh dấu / chưa làm, dòng cảnh báo "Bạn còn k câu chưa làm (câu …)", và các nút "Làm tiếp", "Nộp bài".
  - Nộp bài: gọi `flush()` rồi `submit`, sau đó chuyển tới `/attempts/:id/result`.
  - Đồng hồ về 0 thì tự gọi `flush()` rồi `submit`.
  - Lưu nhận 409 `attempt_closed` thì chuyển tới trang kết quả.
  - Attempt có `mode = practice` thì chuyển tới `/practice/:id`. Attempt đã nộp thì chuyển tới trang kết quả.
  - Khi tải trang: câu trả lời hiển thị là câu trả lời của server, đè lên bởi dữ liệu chờ gửi trong localStorage.

- [ ] **Step 1: Viết test thất bại:**
  - `clock`: server `10:00:00`, client `10:10:00` (máy chạy nhanh 10 phút), deadline `10:30:00` thì `remainingMs` là 30 phút; `formatClock(3134000)` là `"52:14"`;
  - `autosave` (fake timers, `storage` là localStorage của jsdom):
    - `set` câu 1 rồi câu 2 trong 1 giây, sau 1,5 giây `send` được gọi đúng 1 lần với 2 phần tử;
    - `send` lỗi thì `storage` vẫn còn 2 mục, sau 5 giây có lượt gửi lại;
    - tạo autosaver mới khi `storage` có sẵn dữ liệu chờ thì `send` được gọi ngay;
    - `set` câu 1 lần nữa trong lúc đang gửi thì sau khi gửi xong, câu 1 vẫn còn trong `pending()`;
  - `TakeTest` (`mockApi`):
    - chọn phương án ở câu 1 thì sau 1,5 giây có `PUT /attempts/at1/answers` với `{number, response:{choice:<chữ cái gốc>}}`, và nhãn chuyển thành "Đã lưu";
    - mở sheet, thấy cảnh báo số câu chưa làm; bấm "Nộp bài" thì gọi `submit` và chuyển tới `/attempts/at1/result`;
    - `deadlineAt` bằng `serverNow + 2 giây`: sau khi tua timer, `submit` được gọi;
    - localStorage có sẵn câu 3 chờ gửi thì lúc vào trang câu 3 đã được chọn và có lượt `PUT` gửi câu 3.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design `HsLamBai` và `HsNopBai`. `TakeTest` lưu offset với server ngay lần tải đầu, sau đó đếm bằng `setInterval` 1 giây.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): test-taking (server clock, autosave, nav sheet, submit)`.

---

### Task 11: Web: chế độ ôn tập

**Files:**
- Create: `apps/web/src/pages/student/Practice.tsx`, `apps/web/test/Practice.test.tsx`
- Modify: `apps/web/src/router.tsx`

**Interfaces:**
- Consumes: `AnswerInput`, `createAutosaver` (Task 10); `POST /attempts/:id/check`, `POST /attempts/:id/submit`; các kiểu `AttemptView`, `Reveal1`.
- Produces: route `/practice/:id` (`HsOnTap`).
  - Đầu trang là "ÔN TẬP · <tên đề> · k/Tổng", trong đó k là số câu đã kiểm tra.
  - Nút chính (`mainLabel`) có 3 trạng thái:
    - "Kiểm tra" khi câu đã có trả lời mà chưa kiểm tra;
    - "Câu tiếp ›" khi câu đã kiểm tra;
    - "Kết thúc ôn tập" ở câu cuối đã kiểm tra.
  - Bấm "Kiểm tra" gọi `check`. Đúng thì hiện "Chính xác! Đáp án: …", sai thì hiện "Chưa đúng. Đáp án: …". Sau đó hiện "Lời giải." qua `RichContent` và link "Xem video chữa bài" nếu có `videoUrl`. Câu đã kiểm tra thì khoá ô trả lời.
  - Câu đã kiểm tra từ trước (`AttemptView.checked`) hiển thị luôn ở trạng thái đã kiểm tra.
  - Đánh dấu câu khó dùng autosaver và chỉ gửi `flagged`.
  - "Kết thúc ôn tập" gọi `submit` rồi chuyển tới `/attempts/:id/result`.

- [ ] **Step 1: Viết test thất bại:**
  - câu short_answer: gõ `-3` rồi bấm "Kiểm tra" thì gửi `POST check` với body `{number, response:{text:"-3"}}`, hiện "Chính xác! Đáp án: -3" và lời giải, ô nhập bị disabled, nút đổi thành "Câu tiếp ›";
  - `AttemptView.checked` chứa câu 1 thì lúc vào trang câu 1 đã hiện đáp án;
  - chưa trả lời thì nút "Kiểm tra" bị disabled.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design `HsOnTap`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): practice mode`.

---

### Task 12: Web: kết quả và xem lại bài

**Files:**
- Create: `apps/web/src/pages/student/Result.tsx`, `apps/web/test/Result.test.tsx`
- Modify: `apps/web/src/router.tsx`

**Interfaces:**
- Consumes: `GET /attempts/:id/result`, kiểu `ResultView`, `RichContent`.
- Produces: component `Result`, dùng chung cho hai route `/attempts/:id/result` (trong layout học sinh) và `/teacher/attempts/:id` (trong layout giáo viên). Theo design `HsKetQua`:
  - Điểm hiển thị lớn dạng `score / maxScore`, kèm "Làm trong N phút" và "Nộp dd/MM, HH:mm". Bài tự nộp thì thêm "· tự nộp".
  - Ba ô Đúng, Sai, Bỏ trống.
  - Mục "Theo chuyên đề" với các thanh `correct/total`.
  - Mục "Xem lại từng câu": lưới số câu tô màu đúng / sai / trống; bấm vào số nào thì hiện câu đó với "Bạn chọn" và "Đáp án đúng", cùng link "Xem lời giải chi tiết ›" (mở rộng ngay tại chỗ).
  - `reveal = "pending"`: lưới chỉ có màu đúng/sai, không có đáp án, và hiện dòng "Đáp án và lời giải mở sau <revealAt>".
  - `reveal = "score_only"`: ẩn hẳn phần xem lại, hiện dòng "Thầy chỉ cho xem điểm ở bài này".
  - Khối CTA "CHỈ HIỆN VỚI KHÁCH" không làm ở P2.

- [ ] **Step 1: Viết test thất bại:**
  - kết quả `full` hiện "38", "/ 50", ba số 38, 9, 3; bấm ô câu 3 thì hiện "Bạn chọn" và "Đáp án đúng";
  - kết quả `pending` không có chữ "Đáp án đúng" nào và có dòng "mở sau";
  - kết quả `score_only` không có lưới số câu;
  - điểm `7.5` hiển thị là `7,5`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): attempt result & review`.

---

### Task 13: Web giáo viên: tổng quan, lớp, chi tiết lớp

**Files:**
- Create: `apps/web/src/pages/teacher/{Overview,Classes,ClassDetail}.tsx`, `apps/web/test/{Overview,Classes,ClassDetail}.test.tsx`
- Modify: `apps/web/src/router.tsx` (route index của `/teacher` đổi sang `Overview`, xoá `Home.tsx`), `apps/web/src/components/TeacherSidebar.tsx`

**Interfaces:**
- Consumes: `GET /teacher/overview`, `GET|POST|PATCH /classes…`, `POST /classes/:id/students`, `POST /students/:id/reset-password`, approve, reject, approve-all; các kiểu `TeacherOverview`, `ClassSummary`, `ClassDetail`.
- Produces:
  - **Sidebar:** các nhóm CHUNG (Tổng quan), NỘI DUNG (Đề thi, Nhập đề), LỚP HỌC (Lớp & học sinh `/teacher/classes`, Giao đề `/teacher/assign`, Bảng điểm `/teacher/scores`), HỆ THỐNG (Khoá API). Các mục của P3 và P4 chưa hiện.
  - **Overview (`GvTongQuan`):**
    - Lời chào và ngày hiện tại dạng "Thứ Tư, 16/12/2026".
    - Ba thẻ số liệu: Học sinh, Bài nộp 7 ngày (kèm "+k so với tuần trước"), Điểm TB lớp <tên lớp>. Thẻ "Khách mới" làm ở P3.
    - "Việc cần làm": chỉ hiện các mục có số lớn hơn 0. Học sinh chờ duyệt dẫn tới `/teacher/classes/:pendingClassId`; đề nháp có câu cần kiểm tra dẫn tới `/teacher/exams`; yêu cầu đặt lại mật khẩu dẫn tới `/teacher/classes`.
    - "Bài giao đang mở" kèm nút "+ Giao đề".
  - **Classes (`GvLopHoc`):** thẻ lớp hiện mã lớp, số học sinh, số bài đang mở, điểm TB và huy hiệu "k chờ duyệt"; lớp đã lưu trữ có nhãn "Lưu trữ". Form "Tạo lớp mới" (tên, mã, ô "Cho học sinh tự đăng ký bằng mã lớp (thầy duyệt)"); lỗi `class_code_exists` hiện "Mã lớp đã tồn tại".
  - **ClassDetail (`GvChiTietLop`):**
    - Đầu trang: mã lớp, số học sinh, "tự đăng ký: bật/tắt".
    - Khối "k học sinh xin vào lớp" với các nút Duyệt, Từ chối, "Duyệt tất cả k ›".
    - Các tab Học sinh, Bài đã giao. Tab "Tài liệu của lớp" làm ở P4.
    - Bảng học sinh có các cột theo design.
    - Thao tác "Đặt lại mật khẩu": nếu học sinh có `resetRequested` thì nút hiện "Xin đặt lại MK" ở dạng nổi bật; nếu chưa đăng nhập lần nào thì hiện "Cấp lại mật khẩu tạm".
    - Kết quả reset hiện trong hộp thoại "Mật khẩu tạm: xxxxxxxx", có nút sao chép và ghi chú "Chỉ hiện một lần".
    - Nút "+ Cấp tài khoản" mở form (họ tên, SĐT, trường, lớp) rồi hiện hộp thoại với mã học sinh và mật khẩu tạm.
    - Nút "Nhập danh sách từ Excel" làm ở P4, P2 chưa hiện.

- [ ] **Step 1: Viết test thất bại:**
  - Overview với `todos.pendingMembers = 3` hiện "Học sinh chờ duyệt" và link tới `/teacher/classes/c1`; `todos.resetRequests = 0` thì không có dòng yêu cầu đặt lại mật khẩu; `submissions7d = 126`, `submissionsPrev7d = 108` hiện "+18 so với tuần trước";
  - Classes: tạo lớp gửi `POST /classes` với `selfRegister: true`; nhận 409 thì hiện "Mã lớp đã tồn tại";
  - ClassDetail: bấm "Duyệt" gọi `approve` đúng `userId`; bấm "Đặt lại mật khẩu" hiện mật khẩu tạm nhận từ server; cấp tài khoản xong hiện `TTC-0003`;
  - Sidebar có link "Bảng điểm" tới `/teacher/scores`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design. Cập nhật test `Layout` cũ nếu bị ảnh hưởng bởi sidebar mới.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): teacher overview, classes, class detail`.

---

### Task 14: Web giáo viên: giao đề, bảng điểm

**Files:**
- Create: `apps/web/src/pages/teacher/{Assign,Scores}.tsx`, `apps/web/test/{Assign,Scores}.test.tsx`
- Modify: `apps/web/src/router.tsx`, `apps/web/src/pages/teacher/{Exams,ExamPreview}.tsx` (thêm nút "Giao đề" cho đề đã xuất bản)

**Interfaces:**
- Consumes: `GET /exams`, `GET /classes`, `GET /students?q=`, `POST /assignments`, `GET /assignments`, `GET /assignments/:id/scores`; các kiểu `AssignmentSummary`, `ScoresView`.
- Produces:
  - **Route `/teacher/assign?exam=<id>` (`GvGiaoDe`):**
    - Ô chọn đề chỉ liệt kê đề đã xuất bản.
    - Ô "Giao cho" là nơi nhập tìm lớp hoặc học sinh, mỗi lựa chọn thành một chip có nút ✕.
    - Chọn chế độ Kiểm tra hoặc Ôn tập. Ôn tập thì ẩn ô thời gian.
    - Các ô Thời gian (phút, mặc định lấy `durationMinutes` của đề), Mở đề (datetime-local, mặc định là bây giờ) và Hạn nộp.
    - "Số lần làm tối đa" có ba lựa chọn: 1 lần, 2 lần, Không giới hạn (gửi `null`).
    - Hai công tắc trộn câu và trộn phương án.
    - "Hiện đáp án và lời giải" có ba lựa chọn tương ứng `after_submit`, `after_due`, `never`. Khi chưa có hạn nộp thì lựa chọn `after_due` bị disabled.
    - Ô "Tóm tắt" ghi "N học sinh sẽ nhận đề". N tính ở client bằng tổng `studentCount` các lớp cộng số học sinh lẻ chưa có trong các lớp đó.
    - Giao xong thì chuyển tới `/teacher/scores?assignment=<id>`.
    - Thời gian gửi lên là ISO string theo UTC, chuyển từ giờ địa phương của trình duyệt.
  - **Route `/teacher/scores?assignment=<id>` (`GvBangDiem`):**
    - Ô chọn bài giao lấy từ `GET /assignments`; không có tham số thì chọn bài mới nhất.
    - Bốn thẻ Đã nộp, Điểm TB, Cao nhất, Thời gian TB.
    - Bảng xếp hạng có các cột #, Học sinh, Điểm, Thời gian, Nộp lúc ("· tự nộp" nếu `autoSubmitted`). Học sinh chưa làm hiện "—" và "Chưa làm". Bấm vào một dòng dẫn tới `/teacher/attempts/:attemptId`.
    - Nút "Xuất Excel" và khối "Câu sai nhiều nhất" làm ở P4.

- [ ] **Step 1: Viết test thất bại:**
  - Assign: chọn lớp có 38 học sinh rồi thêm 1 học sinh lẻ thì tóm tắt hiện "39 học sinh sẽ nhận đề";
  - chọn Ôn tập thì không còn ô "Thời gian (phút)";
  - chưa có hạn nộp thì lựa chọn "Sau hạn nộp" bị disabled;
  - bấm "Giao đề" gửi body đúng (`maxAttempts: null` khi chọn "Không giới hạn", `targets.classIds` và `targets.studentIds` đúng), rồi chuyển tới trang bảng điểm;
  - Scores: dòng chưa làm hiện "Chưa làm"; điểm TB `31.5` hiển thị là `31,5`; bấm vào dòng đầu chuyển tới `/teacher/attempts/<id>`;
  - Exams: đề đã xuất bản có link "Giao đề" tới `/teacher/assign?exam=<id>`, đề nháp không có.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): assign exam, scoreboard`.

---

### Task 15: E2E toàn luồng, dữ liệu demo, tài liệu, chạy thử

**Files:**
- Create: `apps/api/test/e2e-p2.test.ts`
- Modify: `apps/api/scripts/dev-server.ts`, `docs/progress.md`, `docs/runbook.md`, `docs/design/README.md`, `README.md`

**Interfaces:**
- Consumes: toàn bộ route của Task 1–7.
- Produces:
  - Khi DB trống, `dev-server` seed thêm: lớp `HSA-K25` "Luyện thi HSA K25" (bật tự đăng ký), học sinh `TTC-0001` "Học sinh Demo" với SĐT `0900000001`, mật khẩu `ttc-demo-123`, không bắt đổi mật khẩu. Nếu có env `ZALO_URL` thì truyền vào `config.zaloUrl`.
  - Cột route trong `docs/design/README.md`: `HsChiTietDe` → `/assignments/:id`; `HsLichSu` ghi "P2: danh sách `/history`; thống kê chuyên đề: P4".

- [ ] **Step 1: Viết test e2e thất bại** `e2e-p2.test.ts`, đi theo một chuỗi:
  1. Giáo viên import và publish `makeBundle`, tạo lớp, cấp tài khoản học sinh A.
  2. Học sinh B tự đăng ký bằng mã lớp và được giáo viên duyệt.
  3. A đăng nhập, bị yêu cầu đổi mật khẩu, đổi xong.
  4. Giáo viên giao đề mode test, `maxAttempts: 1`, `shuffleChoices`, `reveal: "after_due"`, `dueAt = now + 2 giờ`.
  5. A bắt đầu, lưu 2 lượt, tải lại view (câu đã chọn còn nguyên, không có khoá đáp án), rồi nộp. Kết quả lúc này `pending`.
  6. B bắt đầu và bỏ đó. Clock tiến `+91 phút` thì `GET /assignments/:id/scores` cho thấy B đã bị chốt tự động.
  7. Clock tiến qua `dueAt` thì kết quả của A chuyển thành `full`.
  8. Giáo viên sửa đáp án một câu thì điểm của A thay đổi theo.
  9. `GET /teacher/overview` có `submissions7d = 2`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- e2e-p2`. Mong đợi PASS nếu Task 1–7 đã đúng. Nếu FAIL thì sửa ở task gốc kèm test hồi quy, không sửa test e2e cho khớp.
- [ ] **Step 3:** Cập nhật `dev-server` để seed dữ liệu demo. Cập nhật `docs/progress.md` (chức năng P2, số test, giới hạn đã biết), `docs/runbook.md` (tài khoản demo, cách thử luồng học sinh trên điện thoại cùng mạng LAN) và `README.md` (dòng trạng thái).
- [ ] **Step 4: Chạy thử bằng trình duyệt** với `pnpm --filter @ttc/web build && pnpm --filter @ttc/api dev`:
  - giáo viên giao đề cho lớp `HSA-K25`;
  - ở viewport mobile, học sinh `0900000001` làm bài, tải lại giữa chừng (câu đã chọn còn), chờ tự lưu rồi nộp và xem kết quả;
  - giáo viên mở bảng điểm, bấm vào bài của học sinh.
- [ ] **Step 5:** Chạy `pnpm -r test && pnpm -r typecheck && pnpm --filter @ttc/web build`. Kết quả mong đợi: tất cả PASS.
- [ ] **Step 6:** Commit `test(api): P2 end-to-end; docs: P2 progress, demo data`.

---

## Ngoài phạm vi P2 (đã có design, làm ở phase sau)

- **P3:** link khách A/B, CTA ở trang kết quả, danh sách khách, thẻ "Khách mới" ở tổng quan, màn Cài đặt (sửa link Zalo trên giao diện thay cho env `ZALO_URL`).
- **P4:**
  - Xuất Excel bảng điểm, "Câu sai nhiều nhất" và thống kê từng câu.
  - Nhập danh sách học sinh từ Excel.
  - Màn `HsLichSu` đầy đủ với thống kê theo chuyên đề.
  - Tài liệu PDF.
  - Ngân hàng câu hỏi.
  - Tự đánh thức DB trước giờ mở đề.
- **Chưa có:** giới hạn số lần thử đăng nhập và đăng ký (chống dò mật khẩu). Ghi vào "Giới hạn đã biết" và làm trước khi mở đăng ký công khai rộng rãi.
