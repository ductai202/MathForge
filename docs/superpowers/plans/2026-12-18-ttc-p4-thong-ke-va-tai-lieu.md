# TTC P4: Thống kê và tài liệu — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thầy Long xem thống kê từng câu và chuyên đề, xuất bảng điểm và danh sách lớp ra Excel/CSV, nhập danh sách học sinh từ Excel, đăng tài liệu PDF hoặc video cho lớp hay công khai, lọc ngân hàng câu hỏi để ghép đề mới. Học sinh xem thống kê chuyên đề của mình và tải tài liệu. DB được đánh thức trước giờ mở đề.

**Architecture:** Giữ nguyên kiến trúc P1–P2, gồm một Worker Hono, Neon qua Drizzle, R2 và SPA Vite.
- **Thống kê:** tính bằng hàm thuần trong `apps/api/src/stats/compute.ts`. Dữ liệu vào lấy từ các truy vấn gộp có giới hạn ở `stats/queries.ts`, không truy vấn lặp theo dòng.
- **Bộ ghi bảng tính** (`toCsv`, `toXlsx`, `parseCsv`) đặt ở `packages/core/src/sheet.ts`, không có dependency. Worker dùng nó để xuất file, trình duyệt dùng nó để tạo file mẫu và file tài khoản.
- **Tài liệu PDF:** upload qua Worker, stream thẳng vào R2. Tải về qua Worker có kiểm tra quyền, không bao giờ dùng URL bucket công khai.
- **Ngân hàng câu hỏi:** truy vấn trên bảng `questions` sẵn có, không tạo bản sao.
- **Đánh thức DB:** Cron đọc lịch mở đề từ một object R2, nhờ vậy cron không tự đánh thức DB.

**Tech Stack:** như P2 (TypeScript 5, Hono 4, Drizzle với PGlite khi test, React 19, React Router 7, TanStack Query 5, Tailwind 4, Vitest, Testing Library). **Không thêm dependency runtime** cho `apps/api` và `packages/core`. Web dùng `fflate` sẵn có để đọc file `.xlsx`. `fflate` được thêm vào devDependencies của `core` và `api`, chỉ dùng trong test để mở lại file đã xuất.

**Spec:** `docs/superpowers/specs/2026-12-16-toan-thuc-chien-design.md` (§2, §3, §5, §8 phần teacher/student, §9 `documents`, §11 đánh thức DB, §12 dòng P4)

**Design:** các màn có cột phase P4 trong `docs/design/README.md`:
- màn mới: `GvNganHang`, `GvTaiLieu`, `HsTaiLieu`;
- phần P4 của các màn đã có: `HsLichSu` (thống kê), `GvBangDiem` (nút "Xuất Excel", khối "Câu sai nhiều nhất"), `GvChiTietLop` (nút "Nhập danh sách từ Excel", tab "Tài liệu của lớp"), `GvSidebar` (mục "Ngân hàng câu hỏi", "Tài liệu"), `HsTabBar` (tab "Tài liệu");
- `GvDanhSachKhach` (nút "Xuất Excel"), chỉ làm khi P3 đã merge.

## Global Constraints

- Mọi ràng buộc trong Global Constraints của plan P1 và P2 vẫn áp dụng:
  - TypeScript strict; Worker không dùng API của Node; ≤ 10 ms CPU mỗi lượt gọi; bundle Worker ≤ 3 MB sau nén (hiện 245 KiB).
  - Lỗi có dạng `{ "error": "<snake_case>" }`.
  - Giao diện tiếng Việt, làm theo `docs/design/`. Số hiển thị dùng dấu phẩy thập phân (`formatScore`).
  - Mỗi request băm mật khẩu nhiều nhất 1 lần.
  - Payload học sinh không chứa `answer`, `accept`, `solution`, `videoUrl` trước thời điểm cho phép.
- **Giới hạn theo giáo viên:** mọi route giáo viên lọc theo `assignments.teacher_id`, `classes.teacher_id` hoặc `documents.teacher_id` bằng người đang đăng nhập. Tài nguyên của giáo viên khác trả 404 `not_found`, không trả 403. Ngoại lệ duy nhất là ngân hàng câu hỏi (xem phần Quyết định).
- **Migration:** không ghi cứng số thứ tự. Sửa `schema.ts` rồi sinh bằng `pnpm --filter @ttc/api exec drizzle-kit generate`, đặt tên theo nội dung (ví dụ `--name p4_documents_bank`). Nếu P3 đã merge thì migration P4 đứng sau migration của P3. Test không được tìm migration theo số.
- **CSV:** UTF-8 có BOM (`﻿`), xuống dòng CRLF, dấu phân cách `,`, số dùng dấu chấm thập phân, trích dẫn theo RFC 4180 (ô chứa `,`, `"`, CR hoặc LF được bọc `"…"` và nhân đôi `"`).
  - **Chống chèn công thức:** ô chuỗi bắt đầu bằng `=`, `+`, `-`, `@`, TAB hoặc CR được thêm tiền tố `'`.
  - Ô số (JS `number`) không bị thêm tiền tố.
- **XLSX:** zip kiểu STORE (không nén) tự viết ở core, gồm `[Content_Types].xml`, `_rels/.rels`, `xl/workbook.xml`, `xl/_rels/workbook.xml.rels`, `xl/styles.xml`, `xl/worksheets/sheetN.xml`.
  - Chuỗi ghi kiểu `t="inlineStr"`, không bao giờ ghi `<f>`. Số là ô số.
  - SĐT và mã học sinh luôn là chuỗi.
  - Ký tự điều khiển XML không hợp lệ bị bỏ. Tên sheet ≤ 31 ký tự và không chứa `[]:*?/\`.
- Giờ trong file xuất theo `Asia/Ho_Chi_Minh`, dạng `dd/MM/yyyy HH:mm`. Tên file chỉ dùng ASCII, ví dụ `bang-diem-<exam.code>-<yyyymmdd>.xlsx`. Header `Content-Disposition` có cả `filename=` lẫn `filename*=UTF-8''…`, kèm `Cache-Control: no-store`.
- **Tài liệu PDF:**
  - Tối đa **50 MB** (`MAX_DOC_BYTES = 52_428_800`, theo design "Tối đa 50 MB mỗi file"), dưới giới hạn body 100 MB của Worker.
  - Bắt buộc `Content-Type: application/pdf`, có `Content-Length`, và 5 byte đầu là `%PDF-`.
  - Khoá R2: `documents/<uuid>.pdf`.
  - Học sinh không có quyền xem thì nhận 404. Tổng dung lượng R2 (documents cộng assets) không vượt 95% của `STORAGE_QUOTA_BYTES = 10 * 1024 ** 3`.
- **Nhập danh sách học sinh:** tối đa `ROSTER_MAX_ROWS = 300` dòng, file ≤ 2 MB.
  - Máy chủ chỉ kiểm tra danh sách, không băm mật khẩu. Tài khoản được tạo bằng cách gọi `POST /classes/:id/students` của P2 cho từng em. Như vậy vẫn giữ ràng buộc P2 "không có endpoint tạo hàng loạt tài khoản trong một request".
- **Nhãn chuyên đề:** gộp theo `tagKey(t) = t.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ")`. Nhãn hiển thị là dạng gốc gặp đầu tiên. Nhãn `can-kiem-tra` (`FLAG_TAG`) không bao giờ là chuyên đề.
- **Đánh thức DB:** cron `*/4 * * * *`.
  - Luôn ping trong giờ 11–15 UTC (18h–23h giờ Việt Nam).
  - Ngoài khung đó, chỉ ping khi tồn tại `opensAt` thoả `now ∈ [opensAt − 10 phút, opensAt + 2 phút]`.
  - Lịch đọc từ R2 `system/wake-schedule.json`, **không bao giờ đọc từ DB**.
- **Neon free tier (100 CU-giờ):** mọi truy vấn P4 đều có giới hạn, theo một bài giao, một học sinh, một trang 30 câu, hoặc một lớp.
  - Chỉ thêm 1 index: GIN trên `questions.tags`.
  - Tìm theo chữ trong ngân hàng quét tuần tự bảng `questions` (khoảng 1–5 nghìn dòng). Mức này chấp nhận được, ghi lại trong runbook kèm ngưỡng xem lại là 20 nghìn câu.

## Review Focus

1. **Tên học sinh hoặc khách bắt đầu bằng `=`, `+`, `-`, `@`** (ví dụ `=HYPERLINK("http://x","bấm")`). Trong CSV ô đó phải bắt đầu bằng `'`, còn XLSX giữ nguyên chữ ở dạng inlineStr, không có `<f>`. Test ở Task 4 (`toCsv`, route xuất với học sinh tên `=1+1`).
2. **Nhập 300 dòng Excel vượt 10 ms CPU.** `import-check` không được băm mật khẩu và chỉ dùng 2 truy vấn. 301 dòng nhận 400 `too_many_rows`. Test ở Task 9 (spy `hashPassword` được gọi 0 lần khi check 300 dòng).
3. **PDF quá lớn, sai kiểu, đổi đuôi, hoặc `Content-Length` nói dối.** Các trường hợp: 413 trước khi đọc body; 415 `unsupported_type`; 415 `not_pdf` khi 5 byte đầu khác `%PDF-` (ví dụ file PNG đổi tên `.pdf`); 400 `length_mismatch`. Không trường hợp nào để lại blob hay dòng DB. Test ở Task 5.
4. **Thống kê khi chưa ai nộp, hoặc `maxScore = 0`.** Không chia cho 0, không có `NaN`. `pctCorrect` và `avg10` là `null`, `mostMissed` là `[]`. Giao diện hiện "Chưa có bài nộp" hoặc "—". Test ở Task 2, Task 3, Task 11 và Task 12.
5. **Một chuyên đề viết khác nhau giữa các đề** (`"Hàm số"`, `" hàm  số"`, dạng NFD của `"Hàm số"`) phải gộp thành một dòng thống kê và một mục lọc trong ngân hàng, còn lọc vẫn khớp mọi biến thể. Test ở Task 1 (`tagKey`), Task 2 (`mergeTopics`) và Task 7 (facet có `variants`).

---

## Quyết định (đã chốt, không bàn lại)

- **Ngân hàng câu hỏi theo phạm vi P1.**
  - P1 coi đề là kho chung: `GET /exams` không lọc theo `createdBy`, và hệ thống hiện chỉ có một giáo viên. Vì vậy ngân hàng cho mọi giáo viên xem câu của mọi đề chưa `archived`.
  - Phạm vi này nằm trong một hàm duy nhất là `bankScope()`. Khi có nhiều giáo viên (Bản 2), chỉ cần sửa hàm đó.
  - Ngược lại, số liệu "% làm đúng" trong ngân hàng chỉ tính từ bài giao của chính giáo viên đang xem.
- **XLSX tự viết, không dùng thư viện.**
  - SheetJS khoảng 400 KB minified, exceljs cần API của Node, nên đều quá nặng cho Worker.
  - `fflate.zipSync` nhẹ (khoảng 8–10 KB) nhưng sẽ thêm dependency runtime cho core và tốn CPU nén deflate.
  - Zip STORE cộng CRC32 khoảng 80 dòng, không tốn CPU nén. File 300 dòng × 60 cột chưa nén khoảng 150 KB, chấp nhận được. Excel, LibreOffice và Google Sheets đều mở được zip STORE.
  - Bản ghi đặt ở core để Worker (xuất file) và trình duyệt (file mẫu, file tài khoản) dùng chung. Spec §5 có nói file Excel được tạo trên trình duyệt; P4 tạo trên Worker cho bảng điểm và danh sách lớp, vì cần kiểm quyền và dữ liệu đã có sẵn ở máy chủ, chi phí CPU dưới 3 ms.
- **CSV và Excel tiếng Việt:** Excel với locale Việt Nam dùng `;` làm dấu phân cách, nên mở CSV dấu `,` sẽ dồn hết vào một cột. Vì vậy nút chính "Xuất Excel" luôn tải `.xlsx`. CSV là lựa chọn phụ, dùng cho Google Sheets và công cụ khác. Không thêm dòng `sep=,`, vì dòng đó làm Excel bỏ qua BOM và hỏng dấu tiếng Việt.
- **Upload PDF đi qua Worker, stream thẳng vào R2.** Không dùng URL presigned.
  - Presigned cần thêm secret S3 của R2, chữ ký SigV4, cấu hình CORS cho bucket, và chỉ kiểm được magic bytes sau khi file đã nằm trên R2.
  - Stream qua Worker: CPU gần như bằng 0 vì byte chỉ chảy qua, không đọc vào JS. Không dùng `formData()`, vì cách đó đọc toàn bộ 50 MB vào bộ nhớ và tốn CPU phân tích multipart.
  - Metadata gửi qua query string đã URL-encode. Body là PDF thô.
- **Tài liệu gồm hai loại** theo design: `pdf` và `video` (link YouTube, chỉ lưu link theo spec §2). Có ba mức người xem:
  - `class`: một lớp;
  - `students` ("Mọi học sinh"): học sinh active của bất kỳ lớp nào của giáo viên;
  - `public` ("Công khai (cả khách)"): ai có link cũng tải được, không cần đăng nhập. P3 có thể liệt kê các tài liệu này cho khách sau.
- **Nhóm tài liệu** chọn trong `DOC_CATEGORIES = ["Lý thuyết", "Đề + đáp án", "Công thức", "Khác"]`.
- **Khách (P3):** bài làm của khách không tính vào thống kê từng câu của bài giao, thống kê học sinh hay "% làm đúng" ở ngân hàng, vì link khách không phải bài giao. Xuất danh sách khách và test loại trừ nằm ở Task 13, chỉ làm khi P3 đã merge.
- **Lệch so với design (ghi vào `docs/design/README.md` ở Task 14):**
  - "Tạo đề từ câu đã chọn" tạo một đề **nháp** rồi mở `/teacher/exams/:id`, thay vì đi thẳng tới `GvGiaoDe`. Lý do: spec §8 bắt buộc đề vào nháp, thầy xem rồi mới xuất bản.
  - "Xem thống kê từng câu ›" mở `/teacher/exams/:examId?assignment=<id>`, tức `GvXemTruoc` có thêm dòng thống kê dưới mỗi câu.
  - Thêm màn giáo viên xem một học sinh `/teacher/students/:id`, dùng lại các khối của `HsLichSu`.
  - `GvChiTietLop` thêm nút "Xuất danh sách". Sửa file `.dc.html` trước khi code, ở Task 12.
  - `GvBangDiem` có thêm link nhỏ "CSV" cạnh nút "Xuất Excel".
  - "Cần ôn thêm" dẫn tới `/?tag=<nhãn>` (trang chủ lọc theo chuyên đề), không dẫn tới `HsOnTap`, vì chưa có chức năng ôn theo chuyên đề.
  - Dòng "Câu đã đánh dấu khó" không bấm được (design để `href="#"`).

## Định nghĩa thống kê (nguồn duy nhất, mọi task dùng đúng định nghĩa này)

- **Bài được tính (counted attempt):** với mỗi cặp (bài giao, học sinh), lấy **một** attempt có `status = 'submitted'`, điểm cao nhất; bằng điểm thì lấy bài nộp sớm hơn. Quy tắc này giống bảng điểm P2.
  - Bài tự nộp (`autoSubmitted`) được tính.
  - Bài `in_progress` không được tính. Mọi route thống kê phải gọi `finalizeExpired` trước, như P2.
  - Bài giao mode practice được tính theo cùng quy tắc (mỗi bài giao chỉ có một mode).
- **Từng câu của một bài giao:** gọi `n` là số bài được tính.
  - `correct`: số bài có `attempt_answers.correct = true`. Với `true_false`, đúng nghĩa là đúng cả 4 ý, giống `summary` của P2. Giá trị đọc từ cột đã lưu (chấm lại ở P2 giữ cột này luôn mới), không chấm lại.
  - `blank`: số bài mà `isBlank(response)`, kể cả khi không có dòng nào.
  - `pctCorrect = round(correct * 100 / n)`, là số nguyên; bằng `null` khi `n = 0`.
  - "% sai" ở giao diện là `100 − pctCorrect`, đã gồm cả câu bỏ trống.
  - **mcq:** `choices[L]` là số bài chọn chữ cái **gốc** `L` (response lưu chữ cái gốc).
  - **true_false:** `statementsWrong[i]` là số bài có `tf[i] !== null` và `tf[i] !== answer[i]`.
  - **short_answer:** `topWrongTexts` gồm tối đa 3 câu trả lời sai và không trống khác nhau. Khoá gộp là chuỗi đã NFC, trim và gộp khoảng trắng. Sắp theo số lần giảm dần, bằng nhau thì theo thứ tự gặp đầu tiên.
  - `commonWrong`: lựa chọn sai có số lần lớn nhất (phương án, ý, hoặc chuỗi), chỉ khi số lần ≥ 2, ngược lại `null`.
    - Với mcq, `majority = count * 2 > (n − blank − correct)`.
    - Câu chữ hiển thị:
      - mcq có `majority`: "đa số chọn B";
      - mcq không có `majority`: "nhiều em chọn B";
      - true_false: "ý c sai nhiều";
      - short_answer: "nhiều em ghi 12".
  - `mostMissed`: tối đa 3 số câu có `n ≥ 1` và `pctCorrect < 100`, sắp theo `pctCorrect` tăng dần, bằng nhau thì theo `number` tăng dần.
- **Học sinh (`StudentStats`):** gọi B là tập bài được tính của học sinh, mỗi bài giao một bài. Với giáo viên, B chỉ gồm bài giao của chính giáo viên đó.
  - `doneCount = |B|`, mọi mode.
  - `avg10` là trung bình `score / maxScore * 10` trên các bài trong B có mode `test` và `maxScore > 0`, làm tròn 1 chữ số; không có bài thì `null`. Định nghĩa này khác `ClassMember.avg10` của P2 (mọi bài nộp, mọi mode), nên ở màn giáo viên nhãn ghi là "Điểm TB kiểm tra /10".
  - `delta30d` bằng `avg10` của bài test trong B nộp trong `[now − 30 ngày, now)`, trừ `avg10` của bài nộp trong `[now − 60 ngày, now − 30 ngày)`, làm tròn 1 chữ số. Một trong hai khoảng không có bài thì `null`.
  - `recentTests`: 6 bài test mới nhất trong B, xếp theo thời gian tăng dần (trái → phải), `score10` làm tròn 1 chữ số.
  - `topics`: với mọi câu của mọi bài trong B (mọi mode), mỗi tag là chuyên đề của câu được tính 1 lần cho tổng và 1 lần cho đúng nếu câu đúng. Gộp theo `tagKey`, bỏ `FLAG_TAG`. `pct = round(correct * 100 / total)`.
  - `weakTopics`: các chuyên đề có `total ≥ 5` và `pct < 70`, sắp `pct` tăng dần rồi `total` giảm dần, tối đa 3.
  - `flaggedCount`: số cặp (đề, số câu) khác nhau có `flagged = true` trong các attempt đã nộp của học sinh.
- **Ngân hàng:** `pctCorrect` của một câu tính trên mọi bài được tính, thuộc mọi bài giao của giáo viên đang xem dùng đề chứa câu đó. `null` khi không có bài.

---

## File Structure

```
packages/core/src/{api-types,tags,sheet,documents}.ts · src/index.ts · test/{tags,sheet}.test.ts
apps/api/src/db/schema.ts (+documents, +questions.search_text, +GIN tags) · drizzle/<sinh tự động>_p4_*.sql
apps/api/src/stats/{compute,queries}.ts · src/export/{sheets,respond}.ts
apps/api/src/documents/{upload,access,view}.ts · src/routes/documents.ts · src/storage.ts (putStream, delete)
apps/api/src/bank/{search-text,query,compose}.ts · src/routes/bank.ts · src/exams/mapping.ts (searchText)
apps/api/src/classes/roster.ts · src/cron.ts · src/worker.ts · wrangler.jsonc · src/auth/middleware.ts (optionalUser)
apps/api/src/routes/{assignments,classes,me,students,exams}.ts · src/app.ts
apps/api/scripts/{dev-server,backfill-search}.ts · package.json · .github/workflows/deploy.yml
apps/api/test/{schema-p4,stats-unit,stats-queries,stats-routes,export,documents,bank,roster,cron,e2e-p4}.test.ts · test/helpers.ts (+seedAssignment, seedSubmittedAttempt, minimalPdf)
apps/web/src/lib/{xlsx-read,roster,pdf}.ts · src/lib/format.ts (formatBytes, formatSigned)
apps/web/src/pages/teacher/{Documents,Bank,StudentStats}.tsx · Scores.tsx, ClassDetail.tsx, ExamPreview.tsx (sửa)
apps/web/src/pages/student/{Documents}.tsx · History.tsx, Home.tsx (sửa)
apps/web/src/components/teacher/{DocumentDialog,ImportStudentsDialog,ComposeDialog}.tsx · components/stats/StudentStatsBlocks.tsx
apps/web/src/components/{TeacherSidebar,student/TabBar}.tsx · src/router.tsx
apps/web/test/{xlsx-read,roster,pdf,Documents,StudentDocuments,Bank,ImportStudents,History,StudentStats,Scores-p4,ExamPreview-stats}.test.ts(x)
docs/{progress,runbook}.md · docs/design/{README.md,GvChiTietLop.dc.html} · README.md
```

**Thứ tự và làm song song:** Task 1 phải xong trước tiên vì nó chốt schema và kiểu payload. Sau đó:
- **Luồng API:** Task 2 → 3 → 4 → 5 → 7 → 9 (phần API) → 10. Các task cùng sửa `app.ts` và `test/helpers.ts` nên phải làm tuần tự.
- **Luồng web** (test bằng `mockApi`): Task 6, 8, 11, 12. Phần web của Task 9 cần `toXlsx`/`parseCsv` của Task 4.
- **Task 13** chỉ chạy khi P3 đã merge vào nhánh. **Task 14** chạy sau cùng.

---

### Task 1: Schema P4, migration và kiểu payload dùng chung

**Files:**
- Modify: `apps/api/src/db/schema.ts`, `packages/core/src/{api-types,index}.ts`, `apps/api/package.json` và `packages/core/package.json` (devDependency `fflate`)
- Create: migration sinh bằng `drizzle-kit generate --name p4_documents_bank`, `packages/core/src/{tags,documents}.ts`, `packages/core/test/tags.test.ts`, `apps/api/test/schema-p4.test.ts`

**Interfaces:**
- Produces, DB:
  - `documents`: `id`, `teacherId → users`, `title text not null`, `category text not null`, `kind text not null`, `r2Key text null`, `bytes int null`, `pageCount int null`, `videoUrl text null`, `videoMinutes int null`, `visibility text not null`, `classId → classes null` (không cascade), `downloads int not null default 0`, `createdAt`, `updatedAt`.
    - Check `kind in ('pdf','video')`, `visibility in ('class','students','public')`.
    - Check `(kind = 'pdf' and r2_key is not null and bytes is not null and video_url is null) or (kind = 'video' and video_url is not null and r2_key is null)`.
    - Check `(visibility = 'class') = (class_id is not null)`.
    - Index `(teacher_id, created_at)` và `(class_id)`.
  - `questions`: thêm `searchText text null`, và index `questions_tags_gin` bằng `.using("gin", t.tags)`.
- Produces, core (`tags.ts`):
  - `FLAG_TAG = "can-kiem-tra"`
  - `tagKey(t: string): string`
  - `isTopicTag(t: string): boolean`: sai với `FLAG_TAG` và chuỗi rỗng sau trim.
  - `foldVi(s: string): string`: NFD, bỏ dấu kết hợp, `đ`/`Đ` → `d`, chuyển chữ thường, gộp khoảng trắng.
  - `questionSearchText(q: QuestionInput): string`: `foldVi` của chữ trong `content`, `choices`, `statements` (block `text` và ô bảng), sau khi bỏ lệnh `\\[a-zA-Z]+` và các ký tự `$ { }`.
- Produces, core (`documents.ts`): `MAX_DOC_BYTES = 52_428_800`, `STORAGE_QUOTA_BYTES = 10 * 1024 ** 3`, `ROSTER_MAX_ROWS = 300`, `DOC_CATEGORIES`.
- Produces, `api-types.ts`: chính là hợp đồng giữa API và web. Tên và trường phải đúng như dưới đây.

```ts
export type QuestionType = "mcq" | "true_false" | "short_answer";
export type CommonWrong = { kind: "choice"; letter: Letter; count: number; majority: boolean }
  | { kind: "statement"; index: number; count: number } | { kind: "text"; text: string; count: number };
export type QuestionStat = { number: number; type: QuestionType; tags: string[]; level: string | null;
  counted: number; correct: number; blank: number; pctCorrect: number | null;
  choices?: Record<Letter, number>; statementsWrong?: [number, number, number, number];
  topWrongTexts?: { text: string; count: number }[]; commonWrong: CommonWrong | null };
export type QuestionStatsView = { assignment: AssignmentSummary; counted: number; questions: QuestionStat[]; mostMissed: number[] };
export type TopicStat = { key: string; tag: string; correct: number; total: number; pct: number };
export type StudentStats = { avg10: number | null; doneCount: number; delta30d: number | null;
  recentTests: { attemptId: string; examTitle: string; score10: number; submittedAt: string }[];
  topics: TopicStat[]; weakTopics: TopicStat[]; flaggedCount: number };
export type TeacherStudentStats = StudentStats & { student: { id: string; name: string; username: string;
  phone: string | null; classNames: string[] }; history: HistoryItem[] };
// HistoryItem (P2) thêm: durationMinutes: number; scale: number | null
export type DocKind = "pdf" | "video";
export type DocVisibility = "class" | "students" | "public";
export type TeacherDocument = { id: string; title: string; category: string; kind: DocKind; bytes: number | null;
  pageCount: number | null; videoUrl: string | null; videoMinutes: number | null; visibility: DocVisibility;
  classId: string | null; className: string | null; downloads: number; createdAt: string; updatedAt: string };
export type TeacherDocumentList = { items: TeacherDocument[]; usedBytes: number; quotaBytes: number };
export type StudentDocument = { id: string; title: string; category: string; kind: DocKind; bytes: number | null;
  pageCount: number | null; videoUrl: string | null; videoMinutes: number | null; audience: string;
  fileUrl: string | null; createdAt: string };
export type BankQuestion = { id: string; examId: string; examTitle: string; number: number; type: QuestionType;
  tags: string[]; level: string | null; content: Block[]; groupRange: [number, number] | null; flagged: boolean;
  counted: number; pctCorrect: number | null };
export type BankPage = { total: number; items: BankQuestion[]; nextOffset: number | null };
export type BankFacets = { totalQuestions: number; totalExams: number;
  tags: { key: string; label: string; count: number; variants: string[] }[]; levels: { level: string; count: number }[] };
export type BankQuestionDetail = { examId: string; examTitle: string; question: QuestionInput; group: Block[] | null };
export type RosterRow = { name: string; phone?: string; school?: string; grade?: string };
export type RosterCheck = { index: number; status: "ok" | "error" | "already_member"; phone: string | null;
  error?: "missing_name" | "name_too_long" | "invalid_phone" | "duplicate_in_file" | "phone_exists";
  dupOf?: number; username?: string };
```

- [ ] **Step 1: Viết test thất bại.**
  - `tags.test.ts`:
    - `tagKey("Hàm số")`, `tagKey(" hàm  số ")` và `tagKey("Hàm số".normalize("NFD"))` bằng nhau;
    - `isTopicTag("can-kiem-tra")` là `false`, `isTopicTag("  ")` là `false`;
    - `foldVi("Mũ – Lôgarit  ĐẠO HÀM")` là `"mu – logarit dao ham"`;
    - `questionSearchText` của câu mcq có nội dung `"Đạo hàm của $y=\\ln(3^x+2)$"` chứa `"dao ham cua"` và `"ln(3^x+2)"`, không chứa `"\\ln"` và cũng không chứa chữ `"text"`.
  - `schema-p4.test.ts` (PGlite, đã áp migration):
    - chèn document `kind: "pdf"` không có `r2Key` thì lỗi check;
    - `visibility: "class"` không có `classId` thì lỗi; `visibility: "public"` có `classId` thì lỗi;
    - document `video` có `videoUrl` thì chèn được;
    - `questions.search_text` nhận giá trị null;
    - index `questions_tags_gin` tồn tại (`select indexname from pg_indexes`).
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/core test && pnpm --filter @ttc/api test -- schema-p4`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Sửa schema, sinh migration, viết `tags.ts`, `documents.ts` và các kiểu mới. Export tất cả từ `@ttc/core`.
- [ ] **Step 4:** Chạy `pnpm -r test && pnpm -r typecheck`. Kết quả mong đợi: PASS, toàn bộ test P1–P2 vẫn xanh.
- [ ] **Step 5:** Commit `feat(db): P4 schema (documents, question search text, tags index) + shared types`.

---

### Task 2: Bộ tính thống kê (hàm thuần) và truy vấn nguồn

**Files:**
- Create: `apps/api/src/stats/{compute,queries}.ts`, `apps/api/test/{stats-unit,stats-queries}.test.ts`
- Modify: `apps/api/test/helpers.ts`

**Interfaces:**
- Consumes: `isBlank`, `tagKey`, `isTopicTag`, các kiểu của Task 1, `summarize(db, [assignment])` của P2 trong `routes/assignments.ts` (export ra nếu chưa export) để dựng `QuestionStatsView.assignment`.
- Produces, `compute.ts` (thuần, không đụng DB):
  - `type StatQuestion = { number: number; type: QuestionType; answer: QuestionInput["answer"]; tags: string[]; level: string | null }`
  - `type StatAnswer = { attemptId: string; number: number; response: AnswerResponse | null; correct: boolean | null }`
  - `computeQuestionStats(qs: StatQuestion[], countedIds: string[], answers: StatAnswer[]): QuestionStat[]`, xếp theo `number`.
  - `pickMostMissed(stats: QuestionStat[], k = 3): number[]`
  - `mergeTopics(rows: { tag: string; correct: number; total: number }[]): TopicStat[]`, sắp `pct` tăng dần rồi theo nhãn.
  - `pickWeakTopics(topics: TopicStat[]): TopicStat[]`
  - `type CountedAttempt = { attemptId: string; assignmentId: string; examTitle: string; mode: AssignmentMode; score: number; maxScore: number; submittedAt: Date }`
  - `summarizeStudent(best: CountedAttempt[], now: Date): Pick<StudentStats, "avg10" | "doneCount" | "delta30d" | "recentTests">`
- Produces, `queries.ts`:
  - `countedAttemptsSql(f: { assignmentId?: string; studentId?: string; teacherId?: string; examIds?: string[] }): SQL`. Là subquery `select distinct on (a.assignment_id, a.student_id) a.id, a.assignment_id, asg.exam_id … where a.status = 'submitted' … order by a.assignment_id, a.student_id, a.score desc nulls last, a.submitted_at asc`. Join `assignments` bằng inner join, nhờ đó bài không thuộc bài giao (khách ở P3) tự bị loại.
  - `loadQuestionStats(db, assignmentId): Promise<QuestionStatsView>`. Đúng 3 truy vấn: summary của bài giao, các câu của đề, và `attempt_answers` join `countedAttemptsSql`. Không kiểm quyền; route kiểm.
  - `loadStudentStats(db, studentId, now, scope?: { teacherId: string }): Promise<StudentStats>`:
    - bài được tính kèm `exam.title`, `mode`;
    - chuyên đề gộp ở SQL: `select unnest(q.tags) tag, count(*) total, count(*) filter (where aa.correct) correct …` trên các câu của đề thuộc bài được tính, left join `attempt_answers`;
    - `flaggedCount` đếm bằng một truy vấn riêng.
  - `loadExamCorrectness(db, teacherId, examIds: string[]): Promise<Map<string, { counted: number; correct: number }>>`, khoá là `` `${examId}:${number}` ``. Task 7 dùng hàm này.
- Produces, test helpers:
  - `seedAssignment(db, { examId, teacherId, mode?, opensAt?, dueAt?, classId?, studentIds? })`, trả `{ id }`.
  - `seedSubmittedAttempt(db, { assignmentId, studentId, attemptNo?, score, maxScore, startedAt?, submittedAt, status?, autoSubmitted?, answers: { number, response, correct, points, flagged? }[] })`, trả `{ id }`.

- [ ] **Step 1: Viết test thuần thất bại** (`stats-unit.test.ts`). Dữ liệu tính tay, 4 bài được tính `a1..a4`:
  - Câu 1 mcq, đáp án `C`. Trả lời `C`, `B`, `B`, bỏ trống. Kết quả: `{counted: 4, correct: 1, blank: 1, pctCorrect: 25, choices: {A:0, B:2, C:1, D:0}}`, `commonWrong = {kind:"choice", letter:"B", count:2, majority:true}`.
  - Câu 2 true_false, đáp án `[T,F,T,T]`. Trả lời `[T,F,T,T]` (đúng), `[T,T,T,T]`, `[F,T,T,null]`, `null`. Kết quả: `statementsWrong = [1,2,0,0]`, `correct = 1`, `blank = 1`, `commonWrong = {kind:"statement", index:1, count:2}`.
  - Câu 3 short_answer. Trả lời `"-3"` (đúng), `"12"`, `" 12 "`, `"4"`. Kết quả: `topWrongTexts = [{text:"12", count:2}, {text:"4", count:1}]`, `commonWrong` là text `"12"`.
  - Câu 4 mcq chỉ có 1 bài chọn sai (`A`): `commonWrong = null`.
  - `countedIds = []`: mọi câu có `pctCorrect: null`, `counted: 0`, `choices` toàn 0, và `pickMostMissed` trả `[]`.
  - `pickMostMissed` với `pctCorrect` lần lượt `[25, 50, 100, null, 25]` (câu 1–5) trả `[1, 5, 2]`.
  - `mergeTopics([{tag:"Hàm số",correct:1,total:2}, {tag:" hàm  số",correct:2,total:3}, {tag:"can-kiem-tra",correct:0,total:4}])` trả đúng 1 dòng `{tag:"Hàm số", correct:3, total:5, pct:60}`.
  - `pickWeakTopics`: chuyên đề có `total 4` và `pct 0` bị loại; `total 5` và `pct 69` được giữ; `pct 70` bị loại; tối đa 3 dòng.
  - `summarizeStudent`:
    - bài test 8/10 nộp lúc `now − 10 ngày`, bài test 6/10 nộp lúc `now − 40 ngày`, bài practice 10/10: `avg10 = 7`, `doneCount = 3`, `delta30d = 2`, `recentTests` có 2 phần tử, phần tử đầu là bài `now − 40 ngày`;
    - bài `maxScore = 0` bị bỏ khỏi `avg10`;
    - không có bài nào: `{avg10: null, doneCount: 0, delta30d: null, recentTests: []}`.
- [ ] **Step 2: Viết test truy vấn thất bại** (`stats-queries.test.ts`, PGlite, seed trực tiếp):
  - học sinh có 2 bài nộp (1 và 3 điểm): chỉ bài 3 điểm được tính;
  - hai bài cùng 2 điểm: bài nộp sớm hơn được tính;
  - bài `in_progress` không được tính; bài `autoSubmitted` được tính;
  - `loadQuestionStats` trên đề của `makeBundle` cho các con số trùng với tính tay;
  - `loadStudentStats(…, {teacherId: B})` không tính bài giao của giáo viên A;
  - `loadExamCorrectness` chỉ tính bài giao của đúng `teacherId`.
- [ ] **Step 3:** Chạy `pnpm --filter @ttc/api test -- stats-`. Kết quả mong đợi: FAIL.
- [ ] **Step 4:** Viết code theo phần "Định nghĩa thống kê".
- [ ] **Step 5:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 6:** Commit `feat(api): statistics engine (per-question, topics, student summary)`.

---

### Task 3: Route thống kê

**Files:**
- Create: `apps/api/test/stats-routes.test.ts`
- Modify: `apps/api/src/routes/{assignments,me,students}.ts`

**Interfaces:**
- Consumes: `loadQuestionStats`, `loadStudentStats` (Task 2), `finalizeExpired`, `teacherOwnsStudent`, `owned` (P2, trong `routes/assignments.ts`).
- Produces:
  - `GET /assignments/:id/question-stats` trả `QuestionStatsView`. Chỉ giáo viên sở hữu gọi được, ngược lại 404. Gọi `finalizeExpired({assignmentId})` trước.
  - `GET /me/stats` (học sinh) trả `StudentStats`. Gọi `finalizeExpired({studentId})` trước.
  - `GET /students/:id/stats` (giáo viên) trả `TeacherStudentStats`.
    - Kiểm bằng `teacherOwnsStudent`, sai thì 404.
    - `history` và số liệu chỉ gồm bài giao của giáo viên đó.
    - `classNames` là các lớp của giáo viên mà học sinh đang active.
  - Thay đổi P2: `HistoryItem` (cả ở `GET /me/attempts`) thêm `durationMinutes = round((submittedAt − startedAt) / 60000)` và `scale = exams.scale`.

- [ ] **Step 1: Viết test thất bại:**
  - 3 học sinh được giao, 2 em nộp: `question-stats` có `counted: 2`, và `mostMissed[0]` là câu mà cả 2 em sai;
  - chưa ai nộp: `counted: 0`, `mostMissed: []`, mọi `pctCorrect` là `null`, và chuỗi JSON của response không chứa `NaN`;
  - giáo viên B gọi `question-stats` của bài giao A nhận 404; gọi `/students/<học sinh của A>/stats` nhận 404;
  - học sinh gọi `/assignments/:id/question-stats` nhận 403;
  - attempt hết giờ chưa chốt: sau khi gọi `question-stats` thì attempt đó được tính (đã chốt tự động);
  - `GET /me/stats` sau 2 bài test (8/10, 6/10) có `avg10: 7`, `doneCount: 2`;
  - `GET /me/attempts` có `durationMinutes` và `scale: null`;
  - `deepKeys(GET /me/stats)` không chứa `answer`, `solution`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- stats-routes`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): question stats, student stats routes`.

---

### Task 4: Xuất Excel/CSV (bộ ghi ở core, route xuất bảng điểm và danh sách lớp)

**Files:**
- Create: `packages/core/src/sheet.ts`, `packages/core/test/sheet.test.ts`, `apps/api/src/export/{sheets,respond}.ts`, `apps/api/test/export.test.ts`
- Modify: `packages/core/src/index.ts`, `apps/api/src/routes/{assignments,classes}.ts`

**Interfaces:**
- Consumes: `loadQuestionStats` (Task 2); hàm dựng `ScoresView` của P2 (tách khỏi handler `GET /assignments/:id/scores` thành `buildScoresView(db, a, now): Promise<ScoresView>` trong cùng file, không đổi hành vi); `memberStats` (P2); `formatPhone`.
- Produces, core `sheet.ts`:
  - `type Cell = string | number | null`; `type Sheet = { name: string; rows: Cell[][]; widths?: number[] }`
  - `csvSafe(s: string): string`: thêm `'` khi chuỗi bắt đầu bằng `= + - @ \t \r`.
  - `toCsv(rows: Cell[][]): string`: bắt đầu bằng `"﻿"`, xuống dòng CRLF, `null` thành ô trống.
  - `parseCsv(text: string): string[][]`: bỏ BOM; dấu phân cách là `;` nếu dòng đầu có nhiều `;` hơn `,`, ngược lại là `,`; xử lý ô có dấu nháy chứa xuống dòng.
  - `crc32(b: Uint8Array): number`; `zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array`. Ngày DOS cố định 1980-01-01 để kết quả ổn định.
  - `toXlsx(sheets: Sheet[]): Uint8Array`. Dòng 1 in đậm qua `styles.xml` (`s="1"`).
- Produces, API:
  - `sheetResponse(format: "csv" | "xlsx", baseName: string, sheets: Sheet[]): Response`. CSV chỉ lấy `sheets[0]`. Content-Type là `text/csv; charset=utf-8` hoặc `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
  - `scoresSheet(v: ScoresView, perQuestion: Map<string, Map<number, number | null>>, numbers: number[]): Sheet`, tên sheet `"Bảng điểm"`.
    - Cột: `#`, `Học sinh`, `Mã HS`, `Điểm`, `Điểm tối đa`, `Thang 10`, `Thời gian (phút)`, `Nộp lúc`, `Tự nộp`, rồi `Câu 1` … `Câu N` theo `number`.
    - Ô câu là điểm đạt được; câu bỏ trống để ô trống.
    - Học sinh chưa làm: `#` và `Điểm` để trống, `Nộp lúc` = `"Chưa làm"`.
    - `Tự nộp` là `"Có"` hoặc ô trống.
  - `questionSheet(v: QuestionStatsView): Sheet`, tên sheet `"Thống kê câu"`, chỉ có trong xlsx.
    - Cột: `Câu`, `Loại`, `Chuyên đề`, `Mức độ`, `Số bài`, `Đúng`, `Bỏ trống`, `% đúng`, `Sai nhiều nhất`.
    - Cột cuối dùng đúng câu chữ của `commonWrong`.
  - `rosterSheet(cls, members): Sheet`, tên sheet `"Danh sách lớp"`.
    - Cột: `Họ tên`, `Mã HS`, `SĐT`, `Trường`, `Lớp`, `Trạng thái` ("Đang học" / "Chờ duyệt"), `Bài đã nộp`, `Điểm TB /10`, `Đăng nhập gần nhất`.
    - Chỉ gồm thành viên `active` và `pending`.
  - `GET /assignments/:id/export?format=xlsx|csv` (mặc định xlsx). Tên file `bang-diem-<exam.code>-<yyyymmdd>`. Gọi `finalizeExpired` trước.
  - `GET /classes/:id/export?format=xlsx|csv`. Tên file `lop-<class.code lowercase>-<yyyymmdd>`.
  - `format` sai: 400 `invalid_query`. Tài nguyên của giáo viên khác: 404.

- [ ] **Step 1: Viết test core thất bại** (`sheet.test.ts`, mở lại bằng `fflate.unzipSync` từ devDependency):
  - `toCsv([["Họ tên","Điểm"],["Nguyễn, \"Bé\"\nAn", 7.5],["=1+1", -3],["@x", null]])`:
    - bắt đầu bằng `﻿`, dòng cách nhau bằng `\r\n`;
    - ô `"Nguyễn, ""Bé""\nAn"` được bọc nháy;
    - ô chuỗi `=1+1` thành `'=1+1`, còn số `-3` vẫn là `-3`;
    - `@x` thành `'@x`;
    - `parseCsv(toCsv(rows))` trả lại đúng các ô (ô có tiền tố `'` giữ nguyên tiền tố).
  - `parseCsv("﻿Họ tên;SĐT\r\nAn;0912\r\n")` trả `[["Họ tên","SĐT"],["An","0912"]]`.
  - `crc32(new TextEncoder().encode("123456789"))` là `0xCBF43926`.
  - `toXlsx`:
    - `unzipSync` có đủ 6 entry bắt buộc;
    - `sheet1.xml` chứa `<c r="A2" t="inlineStr"><is><t>Nguyễn Minh Anh</t></is></c>` và `<c r="B2"><v>7.5</v></c>`;
    - ô `"=1+1"` nằm trong `<t>` và trong file không có thẻ `<f>`;
    - ký tự `\u0001` trong chuỗi bị bỏ;
    - `"a&b<c>"` được escape;
    - tên sheet `"Bảng điểm: [K25]"` thành tên hợp lệ ≤ 31 ký tự, không còn `:[]`.
- [ ] **Step 2: Viết test API thất bại** (`export.test.ts`):
  - xuất csv bảng điểm: 3 byte đầu của body là `EF BB BF`; `parseCsv` có tiêu đề đúng thứ tự trên; học sinh tên `=1+1` ra ô `'=1+1`; dòng chưa làm có `"Chưa làm"`;
  - xuất xlsx: có 2 sheet; ô `D2` (điểm em cao nhất) đúng giá trị; `"Thống kê câu"` có dòng `Câu 1` với `% đúng` bằng số của `question-stats`;
  - `Content-Disposition` chứa `filename="bang-diem-e2e-…-20261216.xlsx"` và `filename*=UTF-8''`;
  - danh sách lớp: SĐT ra chuỗi `"0912 345 678"` (inlineStr), không mất số 0 đầu; học sinh `rejected` không có trong file;
  - `format=pdf` nhận 400; giáo viên B nhận 404 ở cả hai route.
- [ ] **Step 3:** Chạy `pnpm --filter @ttc/core test -- sheet && pnpm --filter @ttc/api test -- export`. Kết quả mong đợi: FAIL.
- [ ] **Step 4:** Viết code. CSV mã hoá UTF-8 qua `Response(string)`. XLSX trả `Uint8Array`.
- [ ] **Step 5:** Chạy `pnpm -r test`. Kết quả mong đợi: PASS.
- [ ] **Step 6:** Commit `feat: csv/xlsx writer in core; export scores and class roster`.

---

### Task 5: Tài liệu: API upload, tải về, quyền xem

**Files:**
- Create: `apps/api/src/documents/{upload,access,view}.ts`, `apps/api/src/routes/documents.ts`, `apps/api/test/documents.test.ts`
- Modify: `apps/api/src/storage.ts`, `apps/api/src/auth/middleware.ts`, `apps/api/src/routes/me.ts`, `apps/api/src/app.ts`, `apps/api/scripts/dev-server.ts` (`fsStore` có thêm 2 hàm mới), `apps/api/test/helpers.ts`

**Interfaces:**
- Consumes: `MAX_DOC_BYTES`, `STORAGE_QUOTA_BYTES`, `DOC_CATEGORIES`, kiểu `TeacherDocument*`, `StudentDocument` (Task 1); `getSessionUser`, `SESSION_COOKIE`.
- Produces, storage:
  - `BlobStore.putStream(key: string, body: ReadableStream<Uint8Array>, length: number, contentType: string): Promise<void>`. R2 dùng `body.pipeThrough(new FixedLengthStream(length))`. `memoryStore` đọc hết stream, lệch độ dài thì ném `Error("length_mismatch")`. Cả hai đều không để lại object khi lỗi.
  - `BlobStore.delete(key: string): Promise<void>`
- Produces, hàm:
  - `peekPrefix(s: ReadableStream<Uint8Array>, n: number): Promise<{ prefix: Uint8Array; stream: ReadableStream<Uint8Array> }>`: stream trả về vẫn chứa đủ mọi byte.
  - `isYoutubeUrl(u: string): boolean`: chỉ nhận `https://` với host `youtube.com`, `www.youtube.com`, `m.youtube.com` hoặc `youtu.be`.
  - `optionalUser(c): Promise<AuthUser | null>`: chỉ đọc cookie phiên. User có `mustChangePassword` được coi là `null`.
  - `canReadDocument(db, doc, user: AuthUser | null): Promise<boolean>`:
    - `public`: luôn đúng;
    - `class`: đúng với giáo viên chủ tài liệu, hoặc học sinh `active` của lớp đó;
    - `students`: đúng với giáo viên chủ, hoặc học sinh `active` của bất kỳ lớp nào có `teacher_id = doc.teacherId`.
  - `studentDocumentsWhere(studentId): SQL`: cùng quy tắc, dùng cho danh sách.
- Produces, route giáo viên (`/documents`, `requireUser({roles:["teacher"]})`, trừ `GET /:id/file`):
  - `POST /documents/pdf?title=&category=&visibility=&classId=&pageCount=`, body là PDF thô. Kiểm tra lần lượt:
    - `title` 1–200 ký tự sau trim, `category ∈ DOC_CATEGORIES`, `visibility` hợp lệ, `classId` thuộc giáo viên khi `visibility = class`, `pageCount` là số nguyên 1–5000 hoặc không có. Sai thì 400 `invalid_query`.
    - `Content-Type` khác `application/pdf`: 415 `unsupported_type`.
    - Thiếu hoặc sai `Content-Length`: 411 `length_required`.
    - Lớn hơn `MAX_DOC_BYTES`: 413 `too_large` (chưa đọc body).
    - `usedBytes + length > 0.95 * quota`: 507 `storage_full`.
    - 5 byte đầu khác `%PDF-`: 415 `not_pdf`.
    - `putStream` lệch độ dài: 400 `length_mismatch`.
    - Qua hết thì chèn dòng, trả 201 `TeacherDocument`.
  - `POST /documents/video {title, category, visibility, classId?, videoUrl, videoMinutes?}`: 201. URL không phải YouTube thì 400 `invalid_body`. `videoMinutes` là số nguyên 1–600 hoặc không có.
  - `GET /documents?classId=` trả `TeacherDocumentList`, mới nhất trước. `usedBytes = sum(documents.bytes) + sum(assets.bytes)`.
  - `PATCH /documents/:id {title?, category?, visibility?, classId?, videoUrl?, videoMinutes?}`: cùng ràng buộc, cập nhật `updatedAt`.
  - `PUT /documents/:id/file`: thay PDF, cùng chuỗi kiểm tra như upload. Ghi khoá mới, cập nhật dòng, rồi xoá khoá cũ. Tài liệu video thì 409 `not_pdf_document`.
  - `DELETE /documents/:id`: 204. Xoá dòng trước rồi xoá blob; xoá blob lỗi thì `console.error`, không trả lỗi.
- Produces, route dùng chung:
  - `GET /documents/:id/file`:
    - Không đọc được (kể cả không đăng nhập với tài liệu không công khai) thì 404 `not_found`.
    - Trả stream R2 với header `Content-Type: application/pdf`, `Content-Disposition: inline; filename*=UTF-8''<title>.pdf` (kèm `filename=` ASCII), `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`.
    - `Cache-Control` là `private, no-store` khi không công khai, `public, max-age=300` khi công khai.
    - `downloads + 1`, trừ khi người tải là giáo viên chủ tài liệu.
    - Tài liệu video thì 404.
  - `GET /me/documents` (học sinh) trả `StudentDocument[]`, mới nhất trước, tối đa 200.
    - `audience` là `"Lớp <tên lớp>"`, `"Mọi học sinh"` hoặc `"Công khai"`.
    - `fileUrl` là `/api/v1/documents/<id>/file` với pdf, `null` với video.
- Produces, test: `minimalPdf(bytes = 1024): Uint8Array` bắt đầu bằng `%PDF-1.4\n`.

- [ ] **Step 1: Viết test thất bại:**
  - `peekPrefix` với stream mỗi chunk 1 byte: `prefix` là `%PDF-`, đọc hết stream ra đúng toàn bộ byte gốc.
  - Upload hợp lệ: 201, blob có trong `h.blobs`, tải về ra byte giống hệt.
  - Ma trận quyền tải `GET /documents/:id/file`. Mã mong đợi theo cột: giáo viên chủ, giáo viên B, học sinh active của lớp, học sinh pending của lớp, học sinh active lớp khác (cùng giáo viên), học sinh không thuộc lớp nào, không đăng nhập.

    | Tài liệu | Chủ | GV B | Active | Pending | Lớp khác | Không lớp | Ẩn danh |
    |---|---|---|---|---|---|---|---|
    | `class` | 200 | 404 | 200 | 404 | 404 | 404 | 404 |
    | `students` | 200 | 404 | 200 | 404 | 200 | 404 | 404 |
    | `public` | 200 | 200 | 200 | 200 | 200 | 200 | 200 |

  - `GET /me/documents` của từng học sinh khớp với ma trận trên.
  - Upload lỗi, mỗi trường hợp kiểm thêm không có blob mới và không có dòng mới:
    - `Content-Type: image/png`: 415 `unsupported_type`;
    - body là PNG nhưng header `application/pdf`: 415 `not_pdf`;
    - `Content-Length` bằng `MAX_DOC_BYTES + 1` (body nhỏ): 413;
    - `Content-Length` 2000 nhưng body 1024 byte: 400 `length_mismatch`;
    - `visibility=class` với lớp của giáo viên B: 400 `invalid_query`.
  - `title` có dấu (`"Tổng hợp công thức mũ – logarit"`) trả về nguyên vẹn; `Content-Disposition` có `filename*=UTF-8''T%E1%BB%95ng…`.
  - Học sinh tải 2 lần thì `downloads = 2`; giáo viên chủ tải thì không tăng.
  - `PUT /:id/file` thay file: khoá cũ không còn trong `h.blobs`, tải về ra byte mới.
  - `DELETE`: 204, sau đó tải nhận 404.
  - Tài liệu video với `"https://evil.com/watch?v=1"` nhận 400; với `"https://youtu.be/abc"` nhận 201 và `GET /documents/:id/file` của nó nhận 404.
  - Học sinh gọi `POST /documents/pdf` nhận 403.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- documents`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Đọc `c.req.raw.body` bằng stream, không gọi `arrayBuffer()` hay `formData()`. Lấy `usedBytes` bằng một truy vấn gộp.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS. Chạy thêm `pnpm --filter @ttc/api exec wrangler deploy --dry-run --outdir dist`: typecheck nhận `FixedLengthStream`, bundle vẫn dưới 300 KiB gzip.
- [ ] **Step 5:** Commit `feat(api): documents (streamed PDF upload to R2, YouTube links, access-checked download)`.

---

### Task 6: Web tài liệu: giáo viên, học sinh, tab bar, sidebar

**Files:**
- Create: `apps/web/src/pages/teacher/Documents.tsx`, `apps/web/src/components/teacher/DocumentDialog.tsx`, `apps/web/src/pages/student/Documents.tsx`, `apps/web/src/lib/pdf.ts`, `apps/web/test/{pdf,Documents,StudentDocuments}.test.ts(x)`
- Modify: `apps/web/src/router.tsx`, `apps/web/src/components/TeacherSidebar.tsx`, `apps/web/src/components/student/TabBar.tsx`, `apps/web/src/pages/teacher/ClassDetail.tsx` (tab "Tài liệu của lớp"), `apps/web/src/lib/format.ts`, `apps/web/test/{Layout,StudentLayout}.test.tsx`

**Interfaces:**
- Consumes: các route của Task 5 (qua `mockApi`); `GET /classes`; kiểu `TeacherDocumentList`, `StudentDocument`; `DOC_CATEGORIES`, `MAX_DOC_BYTES`, `foldVi`.
- Produces, hàm:
  - `isPdfHeader(b: Uint8Array): boolean`
  - `countPdfPages(b: Uint8Array): number | null`: đếm `/Type\s*\/Page(?!s)` trên bản giải mã latin1; bằng 0 thì `null`.
  - `formatBytes(n: number): string`, ví dụ `1_258_291` → `"1,2 MB"`, `327_155_712` → `"312 MB"`, `10 * 1024 ** 3` → `"10 GB"`.
- Produces, giao diện:
  - **Sidebar:** `SidebarKey` thêm `"tailieu"`. Nhóm NỘI DUNG có Đề thi, Nhập đề, rồi **Tài liệu** (`/teacher/docs`). "Ngân hàng câu hỏi" được chèn trước "Tài liệu" ở Task 8. Nếu P3 đã thêm nhóm KHÁCH thì giữ nguyên nhóm đó.
  - **TabBar:** Trang chủ, Kết quả, **Tài liệu** (`/docs`), Tài khoản. Xoá dòng chú thích "ẩn cho tới P4".
  - **`/teacher/docs` (`GvTaiLieu`):**
    - Tiêu đề "Tài liệu", dòng phụ "PDF và video cho học sinh · đã dùng {formatBytes(used)} / {formatBytes(quota)}".
    - Vùng kéo thả "Kéo thả file PDF vào đây", "Tối đa 50 MB mỗi file · hoặc dán link YouTube", nút "Chọn file" và "+ Link video".
    - Chọn file xong thì kiểm ở client: đuôi `.pdf`, `size ≤ MAX_DOC_BYTES`, `isPdfHeader`.
      - Sai thì hiện "Chỉ nhận file PDF" hoặc "File lớn hơn 50 MB".
      - Đúng thì mở `DocumentDialog` (tên mặc định là tên file bỏ `.pdf`; nhóm; ai xem được gồm các lớp, "Mọi học sinh", "Công khai (cả khách)").
      - Lưu thì gọi `POST /documents/pdf?...` với body là `File` và `pageCount` lấy từ `countPdfPages`.
    - Bảng có các cột Tài liệu (tên, dòng phụ "PDF · 1,2 MB · 14/12" hoặc "YouTube · 32 phút · 02/12"), Nhóm, Ai xem được, Lượt tải ("—" với video), Thao tác ("Sửa · Xoá").
    - "Sửa" mở dialog. Với pdf có thêm nút "Thay file PDF".
    - "Xoá" hỏi xác nhận "Xoá tài liệu “{title}”? Học sinh sẽ không tải được nữa.".
    - Tham số `?class=<id>` lọc theo lớp và hiện chip "Lớp {name} ✕".
    - Lỗi `storage_full` hiện "Kho lưu trữ sắp đầy (10 GB)". Lỗi `not_pdf` hiện "File không phải PDF".
  - **ClassDetail:** tab "Tài liệu của lớp" dẫn tới `/teacher/docs?class=<id>`.
  - **`/docs` (`HsTaiLieu`):**
    - Ô tìm aria-label "Tìm tài liệu", lọc ở client bằng `foldVi`.
    - Chip "Tất cả" cộng các nhóm có trong dữ liệu, theo thứ tự `DOC_CATEGORIES`.
    - Hai mục "MỚI TUẦN NÀY" (`createdAt ≥ now − 7 ngày`) và "TRƯỚC ĐÓ"; mục rỗng thì ẩn.
    - Thẻ có nhãn "PDF" hoặc "VIDEO" và dòng phụ "8 trang · 1,2 MB · Lớp HSA K25" (bỏ phần trang nếu `pageCount` null) hoặc "YouTube · 32 phút · Công khai".
    - Bấm thẻ mở `fileUrl` hoặc `videoUrl` ở tab mới (`target="_blank" rel="noopener"`).
    - Danh sách rỗng hiện "Thầy chưa đăng tài liệu nào.".

- [ ] **Step 1: Viết test thất bại:**
  - `pdf.test.ts`: `isPdfHeader` đúng với `%PDF-1.7`, sai với PNG; `countPdfPages` của chuỗi có 3 lần `/Type /Page` và 1 lần `/Type /Pages` là 3; `formatBytes` đúng ba ví dụ trên.
  - `Documents.test.tsx`:
    - danh sách hiện "đã dùng 312 MB / 10 GB", video có Lượt tải "—";
    - chọn một `File` PDF 2 KB rồi lưu thì gọi `POST /documents/pdf?title=…&category=C%C3%B4ng%20th%E1%BB%A9c&visibility=class&classId=c1&pageCount=…`, body là file;
    - chọn file PNG thì hiện "Chỉ nhận file PDF" và không gọi API;
    - "Xoá" sau khi xác nhận gọi `DELETE /documents/d1`;
    - sidebar có link "Tài liệu" tới `/teacher/docs`.
  - `StudentDocuments.test.tsx`:
    - 1 tài liệu 2 ngày trước nằm dưới "MỚI TUẦN NÀY", 1 tài liệu 20 ngày trước nằm dưới "TRƯỚC ĐÓ";
    - gõ "logarit" chỉ còn tài liệu "Tổng hợp công thức mũ – lôgarit";
    - bấm chip "Công thức" thì lọc đúng;
    - link pdf trỏ tới `/api/v1/documents/d1/file`;
    - TabBar có 4 tab theo đúng thứ tự.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: FAIL ở test mới.
- [ ] **Step 3:** Viết code theo design `GvTaiLieu`, `HsTaiLieu`, `HsTabBar`, `GvSidebar`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test && pnpm --filter @ttc/web typecheck`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): documents for teacher and student, docs tab`.

---

### Task 7: Ngân hàng câu hỏi: API

**Files:**
- Create: `apps/api/src/bank/{search-text,query,compose}.ts`, `apps/api/src/routes/bank.ts`, `apps/api/scripts/backfill-search.ts`, `apps/api/test/bank.test.ts`
- Modify: `apps/api/src/exams/mapping.ts` (`questionToRow` đặt `searchText`), `apps/api/src/app.ts`, `apps/api/package.json` (script `backfill:search`), `.github/workflows/deploy.yml` (bước chạy sau migrate, cùng `DATABASE_URL`), `apps/api/scripts/dev-server.ts` (gọi backfill khi khởi động)

**Interfaces:**
- Consumes: `questionSearchText`, `foldVi`, `tagKey`, `isTopicTag`, `FLAG_TAG` (Task 1); `loadExamCorrectness` (Task 2); `rowToQuestion`, `questionToRow`, `groupToRow` (P1); `MAX_QUESTIONS`.
- Produces, hàm:
  - `backfillSearchText(db, batch = 200): Promise<number>`: chỉ xử lý câu có `search_text is null`, lặp tới khi hết; trả số câu đã cập nhật.
  - `bankScope(): SQL`: `exams.status <> 'archived'`. Đây là chỗ duy nhất quy định phạm vi (xem phần Quyết định).
  - `parseBankQuery(q: Record<string, string | undefined>): BankQueryParsed | "invalid"`.
    - `tags` và `levels` tách bằng dấu phẩy. `levels` viết hoa, thuộc `NB|TH|VD|VDC`.
    - `types` là tập con khác rỗng của `QuestionType` (mặc định là cả 3).
    - `q` dài ≤ 100 ký tự.
    - `offset` là bội số của 30, từ 0 đến 3000.
  - `orderForCompose(items: { id: string; groupId: string | null; number: number }[], ids: string[]): string[]`: giữ thứ tự chọn. Khi gặp câu đầu tiên của một nhóm thì chèn mọi câu **đã chọn** của nhóm đó tại vị trí ấy, theo `number` tăng dần.
- Produces, route (giáo viên):
  - `GET /bank/facets` trả `BankFacets`.
    - Tag lấy bằng `select unnest(tags), count(*) … group by 1` trong `bankScope`, rồi gộp ở JS theo `tagKey` thành `{key, label, count, variants}`. Bỏ `FLAG_TAG`, sắp `count` giảm dần.
    - `levels` gồm các mức có trong dữ liệu.
    - `totalQuestions` và `totalExams` không phụ thuộc bộ lọc.
  - `GET /bank/questions?q=&tags=&levels=&types=&offset=` trả `BankPage` (30 câu một trang, sắp `exams.created_at desc, number asc`).
    - `tags` so bằng `q.tags && $variants`, dùng index GIN.
    - `q` so bằng `search_text like '%' || foldVi(q) || '%'`, có escape `% _ \`.
    - `total` lấy từ một truy vấn `count(*)` cùng điều kiện.
    - `groupRange` là `[min, max]` của `number` trong cùng `group_id`, lấy qua subquery.
    - `pctCorrect` và `counted` lấy từ `loadExamCorrectness` cho các đề có trong trang.
    - Không trả `answer`, `solution`.
    - Query sai thì 400 `invalid_query`.
  - `GET /bank/questions/:id` trả `BankQuestionDetail` (có đáp án, chỉ giáo viên).
  - `POST /bank/compose {title, questionIds}` trả 201 `{examId, questionCount}`.
    - `title` 1–200 ký tự. `questionIds` gồm 1–`MAX_QUESTIONS` uuid khác nhau, đều nằm trong `bankScope`; sai thì 400 `invalid_body`.
    - Tạo trong một transaction một đề `status: "draft"`, `source: "web"`, `code: "bank-<yyyymmddHHmm theo giờ VN>-<4 ký tự [a-z0-9] ngẫu nhiên>"` (khớp regex `code` của core), `tags: []`, `durationMinutes: null`.
    - `tfScale` lấy của đề nguồn nếu mọi đề nguồn có cùng giá trị, ngược lại `null`.
    - Câu được đánh số lại 1..N theo `orderForCompose`. Mỗi nhóm nguồn được chép thành nhóm mới khoá `g1`, `g2`, …
    - Chép nguyên `tags` (kể cả `FLAG_TAG`), `points` và `searchText`.

- [ ] **Step 1: Viết test thất bại:**
  - `orderForCompose`: chọn `[q12, q10(g9), q5, q9(g9)]` thì ra `[q12, q9, q10, q5]`.
  - Import 2 đề: đề X có câu tag `"Hàm số"`, đề Y có câu tag `" hàm  số"` cùng câu tag `can-kiem-tra`. `facets.tags` có 1 mục `{label:"Hàm số", count:2, variants:["Hàm số"," hàm  số"]}` và không có `can-kiem-tra`. Lọc `tags=` với cả hai variant ra 2 câu.
  - Câu có nội dung "Đạo hàm của hàm số lôgarit" được tìm thấy bằng `q=logarit` và bằng `q=ĐẠO HÀM`. `q=50%` không lỗi SQL và trả 0 câu.
  - `levels=VD&types=short_answer` chỉ trả câu khớp cả hai điều kiện.
  - Trang đầu có 30 câu và `nextOffset: 30`; `offset=3030` nhận 400.
  - `deepKeys` của `BankPage` không chứa `answer`, `solution`.
  - Câu có 2 bài nộp của giáo viên A (1 đúng, 1 sai) cho `pctCorrect: 50` khi A xem, và `null` khi giáo viên B xem.
  - Câu thuộc nhóm số 9–11 có `groupRange: [9, 11]`.
  - `compose` với 2 câu của X và 1 câu nhóm của Y: đề mới là nháp, có 3 câu số 1–3, có 1 nhóm, `GET /exams/:id` hợp lệ theo `validateBundle`. Publish không cần `force` khi câu không mang `can-kiem-tra`.
  - `compose` với id của đề `archived` nhận 400.
  - `backfillSearchText` trên câu có `search_text` null thì điền giá trị bằng đúng `questionSearchText(rowToQuestion(row))`; chạy lần hai trả 0.
  - Học sinh gọi `/bank/facets` nhận 403.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- bank`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS. Chạy `pnpm --filter @ttc/api backfill:search` trên DB dev: lần đầu in số câu đã cập nhật, lần hai in 0.
- [ ] **Step 5:** Commit `feat(api): question bank (search, facets, compose draft exam)`.

---

### Task 8: Web ngân hàng câu hỏi

**Files:**
- Create: `apps/web/src/pages/teacher/Bank.tsx`, `apps/web/src/components/teacher/ComposeDialog.tsx`, `apps/web/test/Bank.test.tsx`
- Modify: `apps/web/src/router.tsx`, `apps/web/src/components/TeacherSidebar.tsx`

**Interfaces:**
- Consumes: các route `/bank/*` của Task 7; kiểu `BankFacets`, `BankPage`, `BankQuestionDetail`; `RichContent`, `QuestionView` (P1).
- Produces, route `/teacher/bank` (`GvNganHang`). Sidebar thêm "Ngân hàng câu hỏi" (key `nganhang`) giữa "Nhập đề" và "Tài liệu".
  - **Đầu trang:** "Ngân hàng câu hỏi" và dòng phụ "{totalQuestions} câu từ {totalExams} đề · lọc theo nhãn để ra đề mới" (số dùng `formatNumber`). Ô tìm aria-label "Tìm câu hỏi", debounce 300 ms.
  - **Cột lọc** (`<fieldset>` như design):
    - CHUYÊN ĐỀ: checkbox kèm số câu, 12 mục nhiều câu nhất, cộng nút "Xem thêm" nếu còn. Chọn một mục thì gửi mọi `variants` của nó.
    - MỨC ĐỘ: 4 nút NB TH VD VDC có `aria-pressed`.
    - LOẠI CÂU: 3 checkbox Trắc nghiệm, Đúng / Sai, Trả lời ngắn, mặc định chọn cả 3. Không cho bỏ chọn ô cuối cùng.
  - **Thanh trên danh sách:** "<b>{k} câu đã chọn</b> · {total} câu khớp bộ lọc" và nút "Tạo đề từ câu đã chọn" (disabled khi k = 0).
  - **Thẻ câu:**
    - checkbox aria-label "Chọn câu";
    - nội dung qua `RichContent`;
    - chip loại câu ("Trắc nghiệm" / "Đúng / Sai" / "Trả lời ngắn"), tối đa 2 chip chuyên đề (`isTopicTag`), chip mức độ;
    - chip "Cần kiểm tra" nếu `flagged`;
    - dòng meta "{examTitle} · câu {number}" là link tới `/teacher/exams/:examId#q-{number}` ("xem ở đề gốc"), nối thêm " · {pct}% làm đúng" khi `pctCorrect != null` và " · nhóm câu {a}–{b}" khi có `groupRange`.
  - Bấm vào nội dung thẻ thì mở rộng: gọi `GET /bank/questions/:id`, hiện `QuestionView showAnswer` cùng đoạn dẫn.
  - Nút "Tải thêm" xuất hiện khi `nextOffset != null`.
  - **Câu đã chọn** giữ qua đổi bộ lọc và tải lại trang, lưu ở `sessionStorage["ttc:bank:selected"]`. Tối đa 200 câu; chọn câu thứ 201 thì hiện "Tối đa 200 câu mỗi đề".
  - **"Tạo đề từ câu đã chọn"** mở `ComposeDialog` (ô "Tên đề", mặc định "Đề tự tạo dd/MM"). Lưu thì gọi `POST /bank/compose` với id theo thứ tự đã chọn, xoá danh sách chọn, rồi chuyển tới `/teacher/exams/:examId`.

- [ ] **Step 1: Viết test thất bại:**
  - đầu trang hiện "1.100 câu từ 22 đề";
  - tick "Mũ – logarit" (variants `["Mũ – logarit","mũ – logarit"]`) thì request có `tags=M%C5%A9%20%E2%80%93%20logarit,m%C5%A9%20%E2%80%93%20logarit`;
  - bấm "VD" thì nút có `aria-pressed="true"` và request có `levels=VD`;
  - gõ "logarit" thì sau 300 ms có đúng 1 request mang `q=logarit`;
  - chọn 2 câu rồi đổi bộ lọc vẫn thấy "2 câu đã chọn";
  - "Tạo đề từ câu đã chọn" gửi `{title, questionIds:[…]}` đúng thứ tự rồi chuyển tới `/teacher/exams/e9`;
  - thẻ có `pctCorrect: 71` hiện "71% làm đúng"; link meta trỏ `/teacher/exams/e1#q-12`;
  - bấm nội dung thẻ thì gọi detail và hiện đáp án.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design `GvNganHang`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): question bank page`.

---

### Task 9: Nhập danh sách học sinh từ Excel/CSV

**Files:**
- Create: `apps/api/src/classes/roster.ts`, `apps/api/test/roster.test.ts`, `apps/web/src/lib/{xlsx-read,roster}.ts`, `apps/web/src/components/teacher/ImportStudentsDialog.tsx`, `apps/web/test/{xlsx-read,roster,ImportStudents}.test.ts(x)`
- Modify: `apps/api/src/routes/classes.ts`, `apps/web/src/pages/teacher/ClassDetail.tsx`

**Interfaces:**
- Consumes: `normalizePhone`, `ROSTER_MAX_ROWS`, `foldVi`, `toXlsx`, `parseCsv` (Task 1, Task 4); route `POST /classes/:id/students` của P2 (giữ nguyên); kiểu `RosterRow`, `RosterCheck`.
- Produces, API:
  - `checkRoster(db, classId, rows: RosterRow[]): Promise<RosterCheck[]>`. Đúng 2 truy vấn: `users where phone in (…)` và `class_members where class_id = … and user_id in (…)`. Không băm mật khẩu. Thứ tự kiểm tra cho mỗi dòng:
    1. `missing_name`: tên rỗng sau trim.
    2. `name_too_long`: dùng cùng giới hạn độ dài tên với `POST /classes/:id/students`. Nếu route đó chưa có giới hạn thì đặt 100 cho cả hai, kèm test cho route P2.
    3. `invalid_phone`: SĐT có nhưng `normalizePhone` trả null.
    4. `duplicate_in_file`: SĐT trùng một dòng trước, kèm `dupOf` là chỉ số dòng đó.
    5. `already_member`: SĐT của một học sinh đã là thành viên lớp này (`status: "already_member"`, kèm `username`).
    6. `phone_exists`: SĐT của một học sinh khác (kèm `username`).
    7. Còn lại là `ok`. Dòng không có SĐT luôn hợp lệ ở bước 3–6.
  - `POST /classes/:id/students/import-check {rows}` trả `RosterCheck[]`.
    - `rows` rỗng hoặc không phải mảng: 400 `invalid_body`.
    - Hơn 300 dòng: 400 `too_many_rows`.
    - Lớp của giáo viên khác: 404.
- Produces, web:
  - `readXlsxRows(b: Uint8Array): string[][]`:
    - dùng `fflate.unzipSync`, tìm sheet đầu qua `xl/workbook.xml` và `xl/_rels/workbook.xml.rels`, đọc `xl/sharedStrings.xml` nếu có, phân tích XML bằng `DOMParser`;
    - đọc được ô `s` (shared string), `inlineStr`, `str` và ô số;
    - đặt ô theo tham chiếu `r` để giữ đúng cột khi có ô trống.
  - `readRosterFile(f: File): Promise<string[][]>`:
    - `.xlsx` qua `readXlsxRows`, `.csv` qua `parseCsv`;
    - `.xls` hoặc đuôi khác thì ném `Error("Hãy lưu file dưới dạng .xlsx hoặc .csv")`;
    - file trên 2 MB thì ném `Error("File quá lớn (tối đa 2 MB)")`.
  - `mapRosterRows(rows: string[][]): { rows: RosterRow[] } | { error: string }`:
    - Dòng tiêu đề là dòng đầu tiên có một ô mà `foldVi` thuộc `{"ho ten","ho va ten","ten","hoc sinh"}`.
    - Cột SĐT có tiêu đề thuộc `{"sdt","so dien thoai","dien thoai"}`; cột Trường là `"truong"`; cột Lớp là `"lop"`.
    - Không có cột tên: `{error: "Không thấy cột Họ tên"}`.
    - Bỏ dòng trống. Hơn 300 dòng: `{error: "Tối đa 300 học sinh mỗi lần"}`.
    - SĐT dạng số 9 chữ số (Excel làm mất số 0 đầu) được thêm `"0"`.
  - `ImportStudentsDialog({classId, onDone})`, mở bằng nút "Nhập danh sách từ Excel" ở ClassDetail. Gồm 3 bước:
    1. **Chọn file:** dòng hướng dẫn "File .xlsx hoặc .csv, dòng đầu là tiêu đề: Họ tên, SĐT, Trường, Lớp. Tối đa 300 học sinh." và link "Tải file mẫu" (tạo bằng `toXlsx` ở client, gồm tiêu đề và 1 dòng ví dụ).
    2. **Xem trước:** gọi `import-check`. Bảng có các cột #, Họ tên, SĐT, Trường, Lớp, Kiểm tra. Cột Kiểm tra hiện "Hợp lệ" hoặc một thông báo:
       - "Thiếu họ tên";
       - "Họ tên quá dài";
       - "SĐT không hợp lệ";
       - "Trùng SĐT với dòng {dupOf+1}";
       - "SĐT đã có tài khoản ({username})";
       - "Đã trong lớp".

       Dòng tóm tắt "{ok} hợp lệ · {err} lỗi · {mem} đã trong lớp" và nút "Tạo {ok} tài khoản".
    3. **Tạo tài khoản:** gọi `POST /classes/:id/students` cho từng dòng hợp lệ, chạy song song 2 request, hiện "Đang tạo {i}/{ok}…".
       - Dòng nhận 409 `phone_exists` bị đánh lỗi. Lỗi mạng thì giữ dòng để bấm "Thử lại các dòng lỗi".
       - Xong thì hiện bảng Mã HS và Mật khẩu tạm, nút "Tải danh sách tài khoản (Excel)" (file gồm Họ tên, Mã HS, SĐT, Mật khẩu tạm), và ghi chú "Mật khẩu tạm chỉ hiện một lần. Hãy tải file trước khi đóng."
       - Đóng khi chưa tải file thì hỏi xác nhận.
       - Mật khẩu không bao giờ ghi vào `localStorage` hay `sessionStorage`.

- [ ] **Step 1: Viết test API thất bại** (`roster.test.ts`):
  - 6 dòng (hợp lệ; thiếu tên; SĐT `"123"`; trùng dòng 1; SĐT của học sinh đã trong lớp; SĐT của học sinh lớp khác) cho ra đúng 6 trạng thái, với `dupOf: 0` và `username` đúng;
  - 300 dòng hợp lệ: 200, và spy `hashPassword` (`vi.spyOn` module `auth/password`) được gọi 0 lần;
  - 301 dòng: 400 `too_many_rows`;
  - giáo viên B gọi trên lớp của A: 404;
  - SĐT `"+84 912.345.678"` được trả về dưới dạng `"0912345678"`.
- [ ] **Step 2: Viết test web thất bại:**
  - `xlsx-read.test.ts`:
    - `readXlsxRows(toXlsx(...))` trả lại đúng các ô;
    - một xlsx giống file Excel thật (dựng bằng `fflate.zipSync` có nén deflate, dùng `sharedStrings.xml`, ô `B2` trống, ô SĐT là số `912345678`) cho ra `["Nguyễn Văn A", "", "912345678"]` với cột trống giữ đúng vị trí.
  - `roster.test.ts`:
    - tiêu đề "HỌ VÀ TÊN | Số điện thoại | Trường | Lớp" được nhận ra;
    - SĐT `912345678` thành `"0912345678"`;
    - 301 dòng trả lỗi "Tối đa 300 học sinh mỗi lần";
    - file không có cột tên trả "Không thấy cột Họ tên".
  - `ImportStudents.test.tsx`:
    - chọn CSV 3 dòng thì hiện bảng xem trước với "2 hợp lệ · 1 lỗi · 0 đã trong lớp";
    - bấm "Tạo 2 tài khoản" thì có đúng 2 lượt `POST /classes/c1/students`, và bảng kết quả hiện `TTC-0003`, `TTC-0004`;
    - 1 lượt trả 409 thì dòng đó hiện "SĐT đã có tài khoản";
    - chọn file `.xls` thì hiện "Hãy lưu file dưới dạng .xlsx hoặc .csv";
    - `sessionStorage` và `localStorage` không chứa mật khẩu tạm.
- [ ] **Step 3:** Chạy `pnpm --filter @ttc/api test -- roster && pnpm --filter @ttc/web test`. Kết quả mong đợi: FAIL.
- [ ] **Step 4:** Viết code.
- [ ] **Step 5:** Chạy `pnpm -r test`. Kết quả mong đợi: PASS.
- [ ] **Step 6:** Commit `feat: import students from Excel/CSV (check endpoint + client-side creation)`.

---

### Task 10: Đánh thức DB trước giờ mở đề

**Files:**
- Modify: `apps/api/src/cron.ts`, `apps/api/src/worker.ts`, `apps/api/wrangler.jsonc` (`"crons": ["*/4 * * * *"]`), `apps/api/src/routes/assignments.ts`, `apps/api/test/cron.test.ts`, `docs/runbook.md` (mục Cron)

**Interfaces:**
- Consumes: `warmDb` (P1), `BlobStore`.
- Produces:
  - `WAKE_KEY = "system/wake-schedule.json"`, `WAKE_LEAD_MS = 10 * 60_000`, `WAKE_TAIL_MS = 2 * 60_000`, `EVENING_UTC_HOURS = [11, 12, 13, 14, 15]`.
  - `shouldWake(now: Date, opensAts: Date[]): "evening" | "exam" | null`: trả `"evening"` nếu giờ UTC thuộc `EVENING_UTC_HOURS`, rồi mới xét `"exam"` theo cửa sổ `[opensAt − LEAD, opensAt + TAIL]` (tính cả hai mút).
  - `saveWakeSchedule(db, blobs, now): Promise<void>`: ghi `{v: 1, updatedAt, opensAt: string[]}` gồm tối đa 50 mốc `opensAt` của assignments trong khoảng `(now, now + 14 ngày]`, tăng dần.
  - `readWakeSchedule(blobs): Promise<Date[]>`: object không có hoặc JSON hỏng thì trả `[]`, không ném lỗi.
  - `WorkerDeps` thêm `now?: () => Date`. `scheduled(evt: { scheduledTime?: number }, env, ctx)`:
    - Lấy `now = evt.scheduledTime ? new Date(evt.scheduledTime) : deps.now()`.
    - Đọc lịch từ `deps.store(env)` **trước khi mở kết nối**.
    - `shouldWake` là null thì không gọi `deps.connect`.
    - `"exam"` thì gọi `warm`.
    - `"evening"` thì gọi `warm` rồi `saveWakeSchedule` để tự chữa lịch.
    - Mọi lỗi đều ghi `console.error`. Kết nối luôn được đóng nếu đã mở.
  - Thay đổi P2: `POST /assignments`, `PATCH /assignments/:id` và `DELETE /assignments/:id` gọi `saveWakeSchedule` sau khi ghi xong. Ghi lịch lỗi thì `console.error` và route vẫn trả mã thành công như cũ.

- [ ] **Step 1: Viết test thất bại** (`cron.test.ts`, giữ nguyên các test cũ):
  - `shouldWake` với `opensAt = 2026-12-19T00:00Z`:
    - `23:50:00Z` ngày trước là `"exam"`, `23:49:59Z` là `null`;
    - `00:02:00Z` là `"exam"`, `00:02:01Z` là `null`;
    - `12:00Z` với lịch rỗng là `"evening"`; `15:59Z` là `"evening"`; `16:00Z` là `null`.
  - Worker:
    - `scheduled({scheduledTime: 03:00Z})` khi không có lịch: `connect` không được gọi;
    - JSON hỏng: không ném lỗi, không `connect`;
    - lịch có `opensAt` lúc `03:08Z`, `scheduledTime 03:00Z`: `warm` được gọi đúng 1 lần, kết nối được đóng 1 lần;
    - `12:00Z`: `warm` được gọi và object `WAKE_KEY` được ghi lại.
  - Route:
    - `POST /assignments` với `opensAt = now + 3 giờ` thì `readWakeSchedule(h.blobs)` chứa mốc đó;
    - `DELETE` assignment đó thì mốc biến mất;
    - assignment có `opensAt` quá khứ không có trong lịch;
    - thay `h.blobs.put` bằng hàm ném lỗi thì `POST /assignments` vẫn 201.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- cron`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Sửa runbook:
  - cron mới `*/4 * * * *` chạy khoảng 360 lượt/ngày, mỗi lượt đọc 1 object R2 (lớp B, khoảng 11 nghìn lượt/tháng trên hạn mức 10 triệu);
  - DB chỉ được ping trong giờ tối hoặc quanh giờ mở đề;
  - mỗi lần mở đề ngoài giờ tối tốn thêm khoảng 15 phút compute.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): wake DB 10 minutes before assignments open (schedule in R2)`.

---

### Task 11: Web thống kê học sinh (`HsLichSu` và màn giáo viên xem một học sinh)

**Files:**
- Create: `apps/web/src/components/stats/StudentStatsBlocks.tsx`, `apps/web/src/pages/teacher/StudentStats.tsx`, `apps/web/test/{History,StudentStats}.test.tsx`
- Modify: `apps/web/src/pages/student/{History,Home}.tsx`, `apps/web/src/pages/teacher/ClassDetail.tsx` (tên học sinh thành link), `apps/web/src/router.tsx`, `apps/web/src/lib/format.ts`

**Interfaces:**
- Consumes: `GET /me/stats`, `GET /me/attempts`, `GET /students/:id/stats`; kiểu `StudentStats`, `TeacherStudentStats`, `HistoryItem` (đã có `durationMinutes`, `scale`).
- Produces:
  - `formatSigned(n: number | null): string`, ví dụ `0.8` → `"+0,8"`, `-0.3` → `"−0,3"` (U+2212), `0` → `"0"`, `null` → `"—"`.
  - `StudentStatsBlocks({stats, variant: "student" | "teacher"})`:
    - **Ba ô số:** "{avg10}" kèm nhãn "Điểm TB /10" (bản giáo viên là "Điểm TB kiểm tra /10"); "{doneCount}" kèm "Bài đã làm"; "{formatSigned(delta30d)}" kèm "so với tháng trước". Giá trị `null` hiện "—".
    - **"Điểm 6 bài kiểm tra gần nhất":** cột cao `score10 * 10%`, nhãn trên cột là `formatScore(score10)`. Ẩn khi `recentTests` rỗng.
    - **Bản học sinh, "Cần ôn thêm":** mỗi `weakTopics` là link `/?tag=<encodeURIComponent(tag)>` gồm "{tag}" và "{pct}% đúng ›". Cộng dòng "Câu đã đánh dấu khó" kèm "{flaggedCount} câu" (không bấm được, ẩn khi bằng 0). Cả mục ẩn khi không có dòng nào.
    - **Bản giáo viên, "Theo chuyên đề":** mọi `topics` thành thanh `correct/total` cùng "{pct}%".
  - **`/history` (`HsLichSu`):**
    - Tiêu đề "Kết quả của tôi", rồi `StudentStatsBlocks`.
    - Danh sách lịch sử: mỗi dòng có tên đề, "dd/MM · {durationMinutes} phút", và điểm. Điểm là `formatScore(round1(score / maxScore * scale))` khi `scale` khác null, ngược lại là "{score}/{maxScore}".
    - Chưa nộp bài nào: hiện "Bạn chưa nộp bài nào." và không hiện khối thống kê.
  - **Home:** đọc `?tag=` để đặt sẵn bộ lọc "Chuyên đề". Tag không có trong danh sách thì bỏ qua.
  - **`/teacher/students/:id`:**
    - Tiêu đề là tên học sinh, dòng phụ "{username} · {formatPhone(phone)} · {classNames.join(", ")}".
    - `StudentStatsBlocks variant="teacher"`.
    - Bảng lịch sử, mỗi dòng dẫn tới `/teacher/attempts/:attemptId`.
    - 404 thì hiện "Không tìm thấy học sinh".
  - **ClassDetail:** tên học sinh trong bảng là link tới `/teacher/students/:userId`.

- [ ] **Step 1: Viết test thất bại:**
  - History với `avg10: 7.6`, `doneCount: 14`, `delta30d: 0.8` hiện "7,6", "14", "+0,8";
  - `weakTopics: [{tag:"Hình học không gian", pct:48}]` hiện "48% đúng ›" và link `/?tag=H%C3%ACnh%20h%E1%BB%8Dc%20kh%C3%B4ng%20gian`;
  - `flaggedCount: 0` thì không có "Câu đã đánh dấu khó";
  - `recentTests` có 6 phần tử thì có 6 cột, cột cuối mang nhãn "7,6";
  - mục lịch sử có `scale: 10`, `score 36`, `maxScore 50` hiện "7,2"; `scale: null` hiện "38/50";
  - `avg10: null` hiện "—";
  - Home ở `/?tag=ham-so` chỉ còn các thẻ có tag đó;
  - StudentStats hiện "Điểm TB kiểm tra /10" và bảng "Theo chuyên đề"; dòng lịch sử dẫn tới `/teacher/attempts/at1`;
  - ClassDetail: tên học sinh có link tới `/teacher/students/s1`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code theo design `HsLichSu`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): student statistics (history screen, teacher student view)`.

---

### Task 12: Web thống kê giáo viên (bảng điểm, thống kê từng câu, xuất danh sách lớp)

**Files:**
- Create: `apps/web/test/{Scores-p4,ExamPreview-stats}.test.tsx`
- Modify: `apps/web/src/pages/teacher/{Scores,ExamPreview,ClassDetail}.tsx`, `docs/design/GvChiTietLop.dc.html` (thêm nút "Xuất danh sách" cạnh "Nhập danh sách từ Excel", cùng kiểu nút viền)

**Interfaces:**
- Consumes: `GET /assignments/:id/question-stats`, `GET /assignments/:id/export`, `GET /classes/:id/export`; kiểu `QuestionStatsView`, `QuestionStat`, `CommonWrong`.
- Produces:
  - `commonWrongText(c: CommonWrong): string`, đặt ở `apps/web/src/lib/format.ts`, theo câu chữ ở phần Định nghĩa. Chữ cái của ý là `"abcd"[index]`.
  - **Scores (`GvBangDiem`):**
    - Nút "Xuất Excel" là `<a href="/api/v1/assignments/:id/export?format=xlsx" download>` có kiểu nút xanh như design, cạnh đó là link nhỏ "CSV" (`format=csv`).
    - Khối "Câu sai nhiều nhất" gồm mỗi câu trong `mostMissed`: "Câu {n}", "{100 − pctCorrect}% sai", thanh có độ rộng tương ứng, và dòng "{chuyên đề đầu tiên} · {commonWrongText}". Bỏ phần nào không có, bỏ luôn dấu `·` thừa.
    - Link "Xem thống kê từng câu ›" dẫn tới `/teacher/exams/:examId?assignment=:id`.
    - `counted = 0` thì hiện "Chưa có bài nộp". `counted > 0` mà `mostMissed` rỗng thì hiện "Chưa có câu nào bị sai".
  - **ExamPreview khi có `?assignment=`:**
    - Banner "Thống kê theo bài giao · {targetsLabel} · {counted} bài".
    - Dưới mỗi câu có dòng `data-testid="qstat-{number}"` gồm "{pctCorrect}% đúng · bỏ trống {blank}", nối thêm:
      - mcq: "A {n} · B {n} · C {n} · D {n}", với phương án đúng in đậm;
      - true_false: "Sai theo ý: a {n} · b {n} · c {n} · d {n}";
      - short_answer: "Hay ghi sai: 12 ({n}), 4 ({n})".
    - Lỗi 404 thì không hiện banner, phần còn lại của trang không đổi.
  - **ClassDetail:** nút "Xuất danh sách" là `<a href="/api/v1/classes/:id/export?format=xlsx" download>`.

- [ ] **Step 1: Viết test thất bại:**
  - Scores với `mostMissed: [13]`, câu 13 có `pctCorrect: 22`, tag `"Bất phương trình mũ"` và `commonWrong` dạng text `"12"`, `count 5`: hiện "Câu 13", "78% sai", "Bất phương trình mũ · nhiều em ghi 12";
  - mcq có `majority: true` và chữ `B` hiện "đa số chọn B"; true_false `index 2` hiện "ý c sai nhiều";
  - `counted: 0` hiện "Chưa có bài nộp";
  - link "Xuất Excel" có `href` kết thúc bằng `format=xlsx`; link "CSV" kết thúc bằng `format=csv`; "Xem thống kê từng câu ›" trỏ `/teacher/exams/e1?assignment=a1`;
  - ExamPreview `?assignment=a1`: `qstat-1` chứa "25% đúng" và "B 2"; không có tham số thì không gọi `question-stats`;
  - ClassDetail có link "Xuất danh sách" tới `/api/v1/classes/c1/export?format=xlsx`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Sửa `GvChiTietLop.dc.html` trước, rồi viết code theo design `GvBangDiem` và `GvChiTietLop`.
- [ ] **Step 4:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(web): most-missed questions, per-question stats, Excel export buttons`.

---

### Task 13 (chỉ làm khi P3 đã merge): Xuất danh sách khách, loại khách khỏi thống kê

**Điều kiện:** `apps/api/src/db/schema.ts` có bảng `guests` và `guest_links`, và P3 đã có route liệt kê khách (`GET /guests` hoặc tương đương). Nếu chưa có thì bỏ qua task này và ghi "Xuất danh sách khách: chờ P3" vào "Giới hạn đã biết" ở Task 14.

**Files:**
- Create: `apps/api/test/guests-export.test.ts`
- Modify: route danh sách khách của P3 (`apps/api/src/routes/guests.ts` hoặc file P3 đặt), `apps/api/src/export/sheets.ts`, `apps/api/src/stats/queries.ts` (nếu cần), trang `GvDanhSachKhach` của P3 (`apps/web/src/pages/teacher/Guests.tsx` hoặc tên P3 đặt), `apps/web/src/components/TeacherSidebar.tsx` (gộp nhóm KHÁCH của P3 với mục P4 nếu bị xung đột)

**Interfaces:**
- Consumes: hàm truy vấn danh sách khách mà P3 dùng cho route liệt kê, cùng bộ lọc (tìm theo tên/SĐT, link, trạng thái). Nếu truy vấn đang viết thẳng trong handler thì tách ra thành `listGuests(db, teacherId, filter)` trong `apps/api/src/guests/list.ts`, không đổi hành vi, test P3 vẫn xanh. Dùng thêm `sheetResponse`, `formatPhone` (Task 4).
- Produces:
  - `guestsSheet(rows): Sheet`, tên sheet `"Danh sách khách"`. Cột: `Họ tên`, `SĐT` (chuỗi `formatPhone`), `Trường`, `Lớp`, `Link`, `Nguồn (src)`, `Điểm`, `Điểm tối đa`, `Làm lúc`, `Trạng thái`. Trạng thái dùng nhãn của P3.
  - `GET /guests/export?format=xlsx|csv&<cùng tham số lọc với route liệt kê>`. Tên file `khach-<yyyymmdd>`. Chỉ khách thuộc link của giáo viên đang đăng nhập.
  - **Loại khách khỏi thống kê:** nếu P3 lưu bài khách trong `attempts` với `student_id` nullable hoặc `assignment_id` nullable, thì `countedAttemptsSql` thêm `a.student_id is not null` (join `assignments` đã loại sẵn trường hợp `assignment_id` null).
  - **Web:** nút "Xuất Excel" của `GvDanhSachKhach` là link `export?format=xlsx` kèm bộ lọc đang chọn.

- [ ] **Step 1: Viết test thất bại:**
  - Export csv có BOM; khách tên `"@admin"` ra `'@admin`; SĐT là `"0987 654 321"`; khách của giáo viên B không có trong file.
  - Lọc "Muốn tư vấn" thì file chỉ có các khách đó.
  - Khách làm đề X qua link khách: `GET /assignments/:id/question-stats` của bài giao dùng đề X và `pctCorrect` trong ngân hàng không đổi so với trước khi khách làm.
  - Web: nút "Xuất Excel" có `href` chứa `/guests/export?format=xlsx`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy `pnpm -r test`. Kết quả mong đợi: PASS, test P3 vẫn xanh.
- [ ] **Step 5:** Commit `feat: guest list export; exclude guest attempts from statistics`.

---

### Task 14: E2E P4, dữ liệu demo, tài liệu, chạy thử

**Files:**
- Create: `apps/api/test/e2e-p4.test.ts`
- Modify: `apps/api/scripts/dev-server.ts`, `docs/progress.md`, `docs/runbook.md`, `docs/design/README.md`, `README.md`

**Interfaces:**
- Consumes: toàn bộ route của Task 2–10 (và Task 13 nếu đã làm).
- Produces:
  - **Dev-server**, khi DB chưa có tài liệu nào:
    - seed PDF `"Tổng hợp công thức mũ – logarit"` (nhóm "Công thức", cho lớp `HSA-K25`, nội dung là `minimalPdf`);
    - seed video `"Bài giảng: Thể tích khối chóp"` (`https://youtu.be/demo`, 32 phút, Công khai);
    - gọi `backfillSearchText` khi khởi động.
  - **`docs/design/README.md`:**
    - cột route cập nhật: `GvNganHang` → `/teacher/bank`, `GvTaiLieu` → `/teacher/docs`, `HsTaiLieu` → `/docs`, `HsLichSu` → `/history` (đủ thống kê);
    - thêm dòng "Giáo viên xem học sinh → `/teacher/students/:id` (dùng lại khối `HsLichSu`)";
    - thêm mục "Lệch so với thiết kế ở P4", chép danh sách ở phần Quyết định.

- [ ] **Step 1: Viết test e2e** `e2e-p4.test.ts`, đi theo một chuỗi:
  1. Giáo viên import `makeBundle("e2e-p4")`, trong đó sửa `questions[0].content` thành `"Đạo hàm của hàm số lôgarit"`, rồi publish. Tạo lớp, cấp tài khoản cho 3 học sinh.
  2. Giao đề mode test với `opensAt = now + 3 giờ`. `readWakeSchedule(h.blobs)` chứa mốc đó. Dời clock tới mốc mở đề.
  3. Ba học sinh làm bài với đáp án chọn sẵn (câu 1: `C`, `B`, `B`) rồi nộp. `question-stats` câu 1 có `pctCorrect: 33` và `commonWrong.letter = "B"`.
  4. Export xlsx: mở lại bằng `fflate`, sheet 1 có 3 dòng điểm, sheet 2 có `% đúng` của câu 1 bằng `33`. Export csv có BOM.
  5. `GET /me/stats` của một học sinh có `doneCount: 1`.
  6. Upload PDF cho lớp. Học sinh trong lớp tải được đúng byte. Học sinh chưa được duyệt nhận 404.
  7. Ngân hàng tìm `q=logarit` thấy câu 1 với `pctCorrect: 33`. Compose 2 câu ra đề nháp.
  8. `import-check` với 2 dòng (1 SĐT đã thuộc lớp) cho `["ok", "already_member"]`.
  9. Giáo viên B không đọc được `question-stats`, export hay tài liệu của lớp (đều 404).
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test -- e2e-p4`. Mong đợi PASS nếu Task 2–10 đã đúng. Nếu FAIL thì sửa ở task gốc kèm test hồi quy, không sửa test e2e cho khớp.
- [ ] **Step 3:** Cập nhật dev-server và các tài liệu.
  - `docs/progress.md`: chức năng P4, số test, "Giới hạn đã biết":
    - tải PDF không hỗ trợ `Range`;
    - xlsx không nén;
    - CSV dấu `,` mở trong Excel locale Việt Nam sẽ dồn cột, nên dùng nút Excel;
    - ngân hàng là kho chung giữa các giáo viên;
    - `Điểm TB` ở bảng lớp và ở màn học sinh khác định nghĩa.
  - `docs/runbook.md`:
    - cron mới;
    - `backfill:search` trong deploy;
    - giới hạn PDF 50 MB và cách xem dung lượng R2;
    - ngưỡng xem lại tìm kiếm ở 20 nghìn câu.
  - `README.md`: dòng trạng thái.
- [ ] **Step 4: Chạy thử bằng trình duyệt** với `pnpm --filter @ttc/web build && pnpm --filter @ttc/api dev`:
  - giáo viên upload một PDF thật khoảng 5 MB cho lớp `HSA-K25`, sửa nhóm, rồi xoá một tài liệu;
  - ở viewport mobile, học sinh `0900000001` mở tab "Tài liệu", tìm "logarit", mở PDF trong tab mới;
  - học sinh làm một đề rồi mở "Kết quả" và thấy 3 ô số, biểu đồ, "Cần ôn thêm" (nếu đủ dữ liệu);
  - giáo viên mở "Bảng điểm", thấy "Câu sai nhiều nhất", bấm "Xuất Excel" rồi mở file bằng Excel hoặc LibreOffice (dấu tiếng Việt đúng, SĐT giữ số 0, hai sheet); bấm "CSV" rồi mở bằng Google Sheets;
  - giáo viên bấm "Xem thống kê từng câu ›" và thấy dòng thống kê dưới mỗi câu;
  - giáo viên nhập file `.xlsx` 5 dòng ở chi tiết lớp (1 dòng trùng SĐT), tạo tài khoản, tải danh sách tài khoản, đăng nhập thử một tài khoản mới;
  - giáo viên mở "Ngân hàng câu hỏi", lọc chuyên đề và mức độ, chọn 3 câu, tạo đề, xem trước rồi xuất bản;
  - chạy `wrangler deploy --dry-run`: bundle gzip vẫn dưới 300 KiB.
- [ ] **Step 5:** Chạy `pnpm -r test && pnpm -r typecheck && pnpm --filter @ttc/web build`. Kết quả mong đợi: tất cả PASS.
- [ ] **Step 6:** Commit `test(api): P4 end-to-end; docs: P4 progress, demo documents`.

---

## Ngoài phạm vi P4

- Tải PDF theo đoạn (HTTP `Range`) và xem PDF ngay trong app. Hiện mở ở tab mới bằng trình xem của trình duyệt.
- Ôn tập theo chuyên đề (sinh bài ôn từ các câu sai) và màn xem lại câu đã đánh dấu khó.
- Tách ngân hàng theo giáo viên (Bản 2, chỉ cần sửa `bankScope()`), tìm kiếm toàn văn hoặc trigram.
- Gửi tài khoản học sinh qua Zalo/SMS. Hiện thầy tự gửi file tài khoản.

## Tự rà soát (đã chạy)

- **Phủ spec:**
  - §8 "Ngân hàng câu hỏi": Task 7 và 8.
  - §8 "Bảng điểm, thống kê câu và chuyên đề sai nhiều, xuất Excel/CSV": Task 2–4 và 12.
  - §8 "Đăng tài liệu PDF cho lớp hoặc công khai" và "Tải tài liệu": Task 5 và 6.
  - §8 học sinh "thống kê đúng/sai theo chuyên đề": Task 3 và 11.
  - §9 `documents`: Task 1.
  - §11 đánh thức DB trước giờ thi: Task 10.
  - §12 dòng P4: đủ.
  - Nhập Excel ở `GvChiTietLop` (P2 hoãn lại): Task 9.
  - Xuất danh sách khách: Task 13, có điều kiện.
- **Nhất quán tên:**
  - `countedAttemptsSql`, `loadQuestionStats`, `loadStudentStats`, `loadExamCorrectness` (Task 2) được dùng đúng tên ở Task 3, 4, 7 và 13.
  - `sheetResponse`, `toXlsx`, `parseCsv` (Task 4) được dùng đúng tên ở Task 9 và 13.
  - `BlobStore.putStream` và `BlobStore.delete` (Task 5) được dùng ở Task 10, 14 và dev-server.
- **Review Focus:** mỗi dòng đều có test ở task sở hữu code (đã ghi số task ở từng dòng).
