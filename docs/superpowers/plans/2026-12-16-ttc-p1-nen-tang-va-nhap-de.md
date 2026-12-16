# TTC P1: Nền tảng và nhập đề — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Trạng thái thực hiện (2026-12-16):** cả 16 task đã làm xong. Chi tiết, số test và giới hạn đã biết: [docs/progress.md](../../progress.md). Khác plan: dùng `test` từng package (`pnpm -r test`) thay cho `vitest.workspace.ts`; `Response` của core có thêm alias `AnswerResponse`; thêm server dev local `apps/api/scripts/dev-server.ts`.

**Goal:** Thầy Long chuyển bộ đề LaTeX `dethi` thành bundle chuẩn ngay trên máy mình, rồi đẩy lên site thật (bằng CLI hoặc qua web). Thầy xem trước đề với công thức và hình đầy đủ, sau đó xuất bản. Toàn bộ hạ tầng chạy ở mức 0đ.

**Architecture:** Monorepo pnpm gồm 4 phần:
- `packages/core`: định dạng `ttc-exam/v1`, chấm điểm, cú pháp markup và hàm upload bundle. Phần này thuần TypeScript, chạy được ở mọi môi trường.
- `tools/ttc-cli`: chuyển `dethi` sang bundle và đẩy bundle lên. Chạy bằng Node trên máy giáo viên, có gọi XeLaTeX và poppler.
- `apps/api`: Cloudflare Worker dùng Hono, kết nối Drizzle/Neon và R2. Worker này đồng thời phục vụ SPA dưới dạng static assets.
- `apps/web`: React SPA dựng bằng Vite.

**Tech Stack:** TypeScript 5, pnpm workspaces, Vitest, zod v4 (`z.toJSONSchema`), Hono 4, Drizzle ORM (`drizzle-orm/neon-serverless` khi chạy thật, `drizzle-orm/pglite` khi test), Wrangler 4, React 19, React Router 7, TanStack Query 5, KaTeX, fflate, Tailwind 4, commander, sharp.

**Spec:** `docs/superpowers/specs/2026-12-16-toan-thuc-chien-design.md`

**Design:** `docs/design/` (đọc `docs/design/README.md` trước). Mọi màn của `apps/web` làm theo file `*.dc.html` tương ứng.

## Global Constraints

- Ngôn ngữ: TypeScript `strict: true` ở mọi package; ESM; Node ≥ 22 cho CLI và script.
- Bundle của Worker ≤ 3 MB sau nén. Trong `apps/api` không dùng API riêng của Node (`fs`, `path`, `crypto` của Node), chỉ dùng WebCrypto.
- Mỗi lượt gọi API phải chạy được trong 10 ms CPU. Không parse zip, không chạy KaTeX, không resize ảnh trên Worker.
- Định dạng: `format` = `"ttc-exam/v1"`. Một đề có tối đa 200 câu. `mcq` có đúng 4 `choices`, `answer` ∈ `A|B|C|D`. `true_false` có đúng 4 `statements`, `answer` là mảng 4 phần tử boolean.
- Thang đúng/sai mặc định là `[0.1, 0.25, 0.5, 1]`.
- Mật khẩu: `pbkdf2$100000$<saltB64url>$<hashB64url>` (SHA-256, salt 16 byte, hash 32 byte).
- Cookie phiên: `ttc_session`, đặt HttpOnly, Secure, SameSite=Lax, Path=/, Max-Age=2592000 (30 ngày). DB chỉ lưu SHA-256 hex của token.
- Khoá API có dạng `ttc_` + 32 byte base64url. DB lưu SHA-256 hex của khoá và `prefix` (12 ký tự đầu).
- Asset: dung lượng tối đa 15 MB. MIME được phép: `image/webp`, `image/png`, `image/jpeg`, `image/svg+xml`, `application/pdf`. Khoá trên R2 là `assets/<sha256hex>`. Response GET đặt `Cache-Control: public, max-age=31536000, immutable`.
- Mọi chuỗi chữ đều được chuẩn hoá Unicode NFC khi validate bundle.
- Đề nhập qua API hoặc web luôn có `status = "draft"`.
- Mọi lỗi API trả về dạng `{ "error": "<snake_case_code>", ... }`.
- Toàn bộ giao diện bằng tiếng Việt.
- Giao diện làm theo `docs/design/`: bố cục, token màu, font Be Vietnam Pro, nội dung chữ và luồng chuyển màn đúng như file `*.dc.html` của màn đó. Muốn làm khác thì sửa file thiết kế trước.
- Cron đánh thức DB: `"*/4 11-15 * * *"` (tức 18h–23h giờ Việt Nam).

## Review Focus

1. Đáp án trả lời ngắn viết theo kiểu Việt Nam, ví dụ `1,5`, `−3` (dấu trừ Unicode), `- 3`, `4/3`, `-\dfrac{1}{2}` lấy từ bảng đáp án: phải khớp theo giá trị (Task 3 và Task 6).
2. Nội dung TeX có `\{ \}`, `\%`, chú thích `%`, có `}` bên trong công thức của `\cau{...}`: parser không được cắt sai câu (Task 4).
3. Bảng đáp án lệch so với đề, ví dụ câu có `chon` nhưng đáp án là số, thiếu câu, hoặc thừa câu: phải sinh cảnh báo, không được âm thầm bỏ qua (Task 6).
4. Bundle tham chiếu asset chưa upload, trùng `number`, hoặc có `groupId` không tồn tại: trả 400 kèm `path` cụ thể để AI tự sửa (Task 2 và Task 11).
5. Nhập lại đề trùng `code`: không được tạo bản trùng. Chỉ thay thế khi có `?replace=true` và đề cũ còn ở trạng thái draft (Task 11).

---

## File Structure

```
package.json · pnpm-workspace.yaml · tsconfig.base.json · vitest.workspace.ts · .gitignore · .github/workflows/{ci,deploy}.yml
packages/core/src/{content,format,markup,answer,grading,katex,upload,index}.ts
packages/core/test/*.test.ts
tools/ttc-cli/src/tex/{reader,inline,tabular}.ts
tools/ttc-cli/src/dethi/{parse-exam,parse-dapan,merge,project}.ts
tools/ttc-cli/src/figures/render.ts · src/{push,cli}.ts
tools/ttc-cli/test/fixtures/mini-project/**  (đề giả 4 câu, KHÔNG chép đề thật)
apps/api/src/{index,app,env,storage}.ts · src/db/{schema,client}.ts
apps/api/src/auth/{password,tokens,session,middleware}.ts
apps/api/src/routes/{auth,api-keys,assets,exams,format}.ts · src/cron.ts
apps/api/scripts/create-teacher.ts · drizzle.config.ts · drizzle/ · wrangler.jsonc
apps/api/test/{helpers.ts,*.test.ts}
apps/web/src/{main,router}.tsx · src/lib/{api,zip-bundle}.ts
apps/web/src/styles/tokens.css · apps/web/src/components/{RichText,RichContent,QuestionView,TeacherSidebar}.tsx
apps/web/src/pages/{Login,teacher/Layout,teacher/Exams,teacher/ExamPreview,teacher/Import,teacher/ApiKeys}.tsx
docs/runbook.md
```

---

### Task 1: Khung monorepo và CI

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.workspace.ts`, `.gitignore`, `.github/workflows/ci.yml`, `packages/core/{package.json,tsconfig.json,src/index.ts,test/smoke.test.ts}`

**Interfaces:**
- Produces: các script ở thư mục gốc `pnpm test`, `pnpm typecheck`, `pnpm build`. Package `@ttc/core` (main `src/index.ts`, workspace dùng thẳng mã nguồn TS, không cần build).

- [ ] **Step 1:** Tạo workspace gồm `packages/*`, `tools/*`, `apps/*`. Thêm vào `.gitignore` các mục: `node_modules`, `dist`, `.wrangler`, `*.docx`, `bundle-out/`, `.dev.vars`.
- [ ] **Step 2:** Viết test smoke `packages/core/test/smoke.test.ts`: `expect(EXAM_FORMAT).toBe("ttc-exam/v1")`.
- [ ] **Step 3:** Chạy `pnpm install && pnpm test`. Kết quả mong đợi: FAIL, vì `EXAM_FORMAT` chưa được export.
- [ ] **Step 4:** Trong `packages/core/src/index.ts`, export `EXAM_FORMAT = "ttc-exam/v1" as const`.
- [ ] **Step 5:** Chạy `pnpm test && pnpm typecheck`. Kết quả mong đợi: PASS.
- [ ] **Step 6:** Viết `ci.yml`: chạy trên Ubuntu với Node 22, pnpm, lần lượt `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`. Trigger khi push và khi có pull_request.
- [ ] **Step 7:** Commit `chore: monorepo scaffold + CI`.

---

### Task 2: Schema định dạng `ttc-exam/v1`

**Files:**
- Create: `packages/core/src/{content,format}.ts`, `packages/core/test/format.test.ts`

**Interfaces:**
- Produces:
  - `BlockSchema`, `Block = TextBlock | ImageBlock | TableBlock`
    - `TextBlock {type:"text"; text:string}`
    - `ImageBlock {type:"image"; src:string; alt?:string; widthPct?:number}` với `widthPct` trong khoảng 10–100
    - `TableBlock {type:"table"; rows:Cell[][]; headerRows?:number}`, trong đó `Cell {text:string; colSpan?:number; rowSpan?:number}`
  - `QuestionInput`, union phân biệt theo `type`:
    - `"mcq"`: thêm `choices: Block[][]`, `answer: "A"|"B"|"C"|"D"`
    - `"true_false"`: thêm `statements: Block[][]`, `answer: boolean[]`
    - `"short_answer"`: thêm `answer: string`, `accept?: string[]`
    - Trường chung: `number:int≥1`, `groupId?:string|null`, `content:Block[]`, `solution?:Block[]`, `videoUrl?:string|null`, `tags?:string[]`, `level?:string`, `points?:number`
  - `ExamBundle {format; exam:{title; code; durationMinutes?; tags?; description?; scale?: number|null; tfScale?: [n,n,n,n]}; groups: {id; content: Block[]}[]; questions: QuestionInput[]}`. Riêng `code` phải khớp `/^[a-z0-9][a-z0-9-]{1,63}$/`.
  - `validateBundle(input: unknown): {ok:true; bundle:ExamBundle} | {ok:false; issues:{path:string; message:string}[]}`. Hàm này chạy schema zod, sau đó kiểm tra ngữ nghĩa và chuẩn hoá NFC cho mọi chuỗi.
  - `examBundleJsonSchema(): Record<string, unknown>`
  - `collectImageSrcs(bundle): string[]`

- [ ] **Step 1: Viết test thất bại** trong `format.test.ts`, gồm các test sau:
  - `accepts minimal valid bundle`: 1 câu mcq, 1 câu true_false, 1 câu short_answer. Kết quả `ok === true`.
  - `rejects duplicate question numbers`: kết quả có issue với `path` là `"questions[1].number"`.
  - `rejects unknown groupId`: kết quả có issue với `path` là `"questions[0].groupId"`.
  - `rejects mcq with 3 choices`: kết quả có issue với `path` bắt đầu bằng `"questions[0].choices"`.
  - `rejects true_false answer of length 3`.
  - `normalizes NFD text to NFC`: đầu vào `"Câu"` ở dạng NFD (`"Câu"`) thì `bundle.questions[0].content[0].text === "Câu".normalize("NFC")`.
  - `json schema exposes format const`: `examBundleJsonSchema()` khi chuyển sang JSON chứa chuỗi `"ttc-exam/v1"`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/core test`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết các schema zod và hàm `validateBundle`. `path` được nối theo kiểu `a.b[0].c` từ `issue.path` của zod. Phần kiểm tra ngữ nghĩa thực hiện sau khi parse thành công.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(core): ttc-exam/v1 schema + validation`.

---

### Task 3: Chuẩn hoá đáp án và chấm điểm

**Files:**
- Create: `packages/core/src/{answer,grading}.ts`, `packages/core/test/{answer,grading}.test.ts`

**Interfaces:**
- Produces:
  - `parseNumeric(s: string): {num: bigint; den: bigint} | null`. Hàm loại bỏ khoảng trắng, đổi `−`/`–` thành `-`, đổi `,` thành `.`, nhận dạng phân số `a/b`. Kết quả đã rút gọn và `den > 0`.
  - `shortAnswerMatches(response: string, answer: string, accept?: string[]): boolean`
  - `Response = {choice: "A"|"B"|"C"|"D"} | {tf: (boolean|null)[]} | {text: string}`
  - `gradeQuestion(q: QuestionInput, r: Response | null, tfScale?: [number,number,number,number]): {correct: boolean; points: number}`

- [ ] **Step 1: Viết test thất bại**
  ```ts
  expect(parseNumeric("1,5")).toEqual({num: 3n, den: 2n});
  expect(parseNumeric("−3")).toEqual({num: -3n, den: 1n});
  expect(parseNumeric("- 3")).toEqual({num: -3n, den: 1n});
  expect(parseNumeric("4/6")).toEqual({num: 2n, den: 3n});
  expect(parseNumeric("abc")).toBeNull();
  expect(parseNumeric("1/0")).toBeNull();
  expect(shortAnswerMatches("8/6", "4/3")).toBe(true);
  expect(shortAnswerMatches("1,33", "4/3", ["1,33"])).toBe(true);
  expect(shortAnswerMatches("1.34", "4/3", ["1,33"])).toBe(false);
  expect(shortAnswerMatches(" x=2 ", "X=2")).toBe(true);          // so chuỗi sau khi chuẩn hoá
  // grading
  mcq answer "C": {choice:"C"} → {correct:true, points:1}; null → {correct:false, points:0}
  tf [T,F,T,T]: tf [T,F,T,T] → 1; [T,F,T,F] → 0.5; [T,T,F,F] → 0.25 (đúng 2 ý); [F,T,F,F] → 0; [T,null,null,null] → 0.1
  points: mcq có points=2 và trả lời đúng → 2
  ```
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Với true_false, điểm là `tfScale[k-1] * (points ?? 1)`, trong đó k là số ý đúng (k = 0 thì 0 điểm). `correct` chỉ là true khi k = 4.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(core): answer normalization + grading`.

---

### Task 4: Đọc TeX và chuyển nội dung trong dòng sang markup

**Files:**
- Create: `packages/core/src/{markup,katex}.ts`, `packages/core/test/markup.test.ts`, `tools/ttc-cli/{package.json,tsconfig.json}`, `tools/ttc-cli/src/tex/{reader,inline}.ts`, `tools/ttc-cli/test/{reader,inline}.test.ts`

**Interfaces:**
- Produces (core):
  - `InlineNode = {t:"text"; v:string} | {t:"math"; v:string; display:boolean} | {t:"b"|"i"; children: InlineNode[]}`
  - `parseInlineMarkup(text: string): InlineNode[][]`: trả về mảng đoạn, mỗi đoạn là một mảng node.
  - `KATEX_MACROS: Record<string,string> = {"\\degree": "^\\circ"}`
- Produces (cli):
  - `stripComments(src: string): string`: xoá từ `%` chưa escape đến hết dòng, giữ nguyên `\%`.
  - `readGroup(src: string, pos: number): {content: string; end: number}`: `src[pos]` phải là `{`. Hàm đếm ngoặc cân bằng, bỏ qua `\{` và `\}`. Nếu ngoặc không cân bằng thì throw `TexError`.
  - `readOptional(src: string, pos: number): {content: string; end: number} | null`: đọc phần trong `[...]`.
  - `latexToMarkup(tex: string, warn: (m: string) => void): string`

- [ ] **Step 1: Viết test thất bại**
  - `readGroup("\\cau{a $\\{x\\}$ {b} c} tail", 4)` trả về `content === "a $\\{x\\}$ {b} c"`.
  - `readGroup("{a", 0)` throw `TexError`.
  - `stripComments("a % c\nb \\% d")` trả về `"a \nb \\% d"`.
  - `latexToMarkup("\\textit{(nhập đáp án)} và $\\dfrac{1}{2}$\\par\\noindent Tiếp")` trả về `"*(nhập đáp án)* và $\\dfrac{1}{2}$\n\nTiếp"`.
  - `latexToMarkup("\\[x^2\\]")` trả về `"$$x^2$$"`. `latexToMarkup("a\\ldots b")` trả về `"a… b"`. Lệnh trong `$...$` giữ nguyên.
  - Gặp lệnh lạ như `\foo{x}` ngoài công thức: giữ `x` và gọi `warn` với nội dung chứa `"\\foo"`. Các lệnh `\vspace{..}`, `\needspace{..}`, `\hsaO`, `\par\vspace{6pt}` bị xoá mà không cảnh báo.
  - Core: `parseInlineMarkup("a **b** $x$\n\nc")` trả về 2 đoạn. Đoạn 1 gồm `text "a "`, `b[text "b"]`, `text " "`, `math "x"`.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/core --filter @ttc/cli test`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. `latexToMarkup` duyệt chuỗi theo từng ký tự, tách công thức (`$..$`, `\(..\)`, `\[..\]`) và chỉ biến đổi phần chữ. Dấu `*` có sẵn trong chữ thường phải escape thành `\*` để `parseInlineMarkup` không hiểu nhầm.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat: TeX reader + inline markup`.

---

### Task 5: Parser đề `dethi`

**Files:**
- Create: `tools/ttc-cli/src/tex/tabular.ts`, `tools/ttc-cli/src/dethi/parse-exam.ts`, `tools/ttc-cli/test/fixtures/mini-project/chapters/ch01-de01.tex`, `tools/ttc-cli/test/parse-exam.test.ts`

**Interfaces:**
- Consumes: `readGroup`, `readOptional`, `stripComments`, `latexToMarkup` (Task 4).
- Produces:
  - `FigureRef = {id: string; kind: "pdfcrop"; page: number; trim: string} | {id; kind: "file"; path: string} | {id; kind: "tikz"; source: string} | {id; kind: "tex-render"; source: string}`
  - `ParsedQuestion = Omit<QuestionInput, "answer"> & {type: "mcq"|"true_false"|"short_answer"}`. Câu ở trạng thái này chưa có đáp án.
  - `ParsedExam = {kind: "de"|"demh"; number: number|null; title: string; groups: {id; content: Block[]}[]; questions: ParsedQuestion[]; figures: FigureRef[]; warnings: string[]}`
  - `parseDethiExam(tex: string, file: string): ParsedExam`
  - `tabularToTable(body: string): TableBlock | null`

**Quy tắc parse** (lấy từ cấu trúc bộ 21 đề):
- `\de{n}{subtitle}` cho `kind:"de"`, `number:n`. `\demh{title}` cho `kind:"demh"`. `\phan{..}{..}` bị bỏ qua.
- `\cau{X}` mở một câu mới, thân câu là `X`. Phần chữ hoặc block đứng **sau `\cau{}` và trước dấu hiệu đáp án** được nối vào thân câu.
- Dấu hiệu đáp án:
  - `\begin{chon}[k]…\end{chon}`: câu là `mcq`, mỗi `\task` là một phương án. Nếu số phương án khác 4 thì cảnh báo.
  - `\begin{ds}…\end{ds}`: câu là `true_false`, mỗi `\task` là một ý.
  - `\hsaO`, `\KQ` hoặc `\KQ[n]`: câu là `short_answer`.
- Phần chữ đứng **sau dấu hiệu đáp án và trước `\cau` tiếp theo** là đoạn dẫn của nhóm câu. Nếu đoạn dẫn có cụm `từ (\d+) đến (\d+)` thì gán `groupId` cho các câu trong khoảng đó. Nếu không có cụm này thì gán cho câu kế tiếp và sinh cảnh báo.
- Hình:
  - `\hinh{p}{trim}`, `\hinhto{p}{trim}{w}`, `\hinhopt{p}{trim}` tạo `pdfcrop`.
  - `\hinhpng[w]{path}` và `\includegraphics[..]{path}` tạo `file`.
  - `\begin{tikzpicture}…\end{tikzpicture}` tạo `tikz`.
  - Mỗi hình nằm trong nội dung dưới dạng `{type:"image", src:"images/<id>.webp"}`, với `id = <examcode>-c<NN>-<k>`. Đoạn dẫn dùng `g<k>`.
- `\begin{center}\begin{tabular}{spec}…\end{tabular}\end{center}` được chuyển qua `tabularToTable`. Nếu hàm trả về `null` thì tạo `tex-render` cho cả khối và sinh cảnh báo.
- Nếu câu không có dấu hiệu đáp án thì cảnh báo `câu N: không xác định loại`, và câu vẫn được tạo với type `short_answer`.

- [ ] **Step 1: Viết fixture** `mini-project/chapters/ch01-de01.tex`, là đề **tự soạn** gồm 4 câu:
  - câu 1 là short có bảng 2×3 nằm giữa `\cau{}` và `\hsaO`;
  - đoạn dẫn "Dựa vào thông tin … từ 2 đến 3." có một `\hinh{5}{1bp 2bp 3bp 4bp}`;
  - câu 2 và câu 3 là mcq, có một `\task` chứa `$\dfrac{1}{2}$`;
  - câu 4 là `ds` có `\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture}`;
  - có thêm một dòng chú thích `%` và một `\%`.
- [ ] **Step 2: Viết test thất bại** `parse-exam.test.ts`:
  - `meta`: `kind "de"`, `number 1`.
  - `types`: `["short_answer","mcq","mcq","true_false"]`.
  - `table in stem`: câu 1 có block `table` với `rows.length === 2`.
  - `group range`: câu 2 và câu 3 có cùng `groupId`, câu 4 có `groupId == null`. Nội dung group chứa một block image `src` = `"images/de01-g1-1.webp"`, và `figures` chứa `{kind:"pdfcrop", page:5, trim:"1bp 2bp 3bp 4bp"}`.
  - `tikz figure`: câu 4 có block image, `figures` chứa một phần tử `kind:"tikz"`.
  - `choices`: câu 2 có `choices.length === 4`, phương án B chứa `$\\dfrac{1}{2}$`.
  - `percent`: chữ của câu chứa `%` (lấy từ `\%`) và không chứa phần chú thích.
  - `tabularToTable` với `\multicolumn{2}{c|}{X}` cho ra `colSpan 2`. Bảng có `\begin{tabular}` lồng nhau thì trả về `null`.
- [ ] **Step 3:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 4:** Viết `parseDethiExam` và `tabularToTable` theo các quy tắc trên. Thứ tự xử lý: chạy `stripComments` trước, sau đó quét tuần tự các token cấp cao nhất là `\cau`, `\begin{env}`, `\hsaO`/`\KQ`, `\hinh*` và chữ.
- [ ] **Step 5:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 6:** Commit `feat(cli): dethi exam parser`.

---

### Task 6: Bảng đáp án và ghép đáp án

**Files:**
- Create: `tools/ttc-cli/src/dethi/{parse-dapan,merge}.ts`, `tools/ttc-cli/test/fixtures/mini-project/chapters/dapan.tex`, `tools/ttc-cli/test/dapan.test.ts`

**Interfaces:**
- Produces:
  - `parseDapan(tex: string): Map<string, Map<number, string>>`. Khoá ngoài là `"demh"` hoặc `"01".."99"`, lấy từ `\dapansub{Đáp án Đề minh họa}` hoặc `\dapansub{Đáp án Đề số NN}`. Map bên trong ánh xạ số câu sang ô đáp án thô, đọc từ các cặp `Câu NN & <cell>`.
  - `answerCellToValue(cell: string): {kind:"letter"; letter:"A"|"B"|"C"|"D"} | {kind:"tf"; values: boolean[]} | {kind:"value"; value:string}`. Các ô `Đ/S` như `ĐSĐĐ` được chuyển thành dạng tf.
  - `attachAnswers(qs: ParsedQuestion[], answers: Map<number,string> | undefined, warn: (m:string)=>void): QuestionInput[]`

- [ ] **Step 1: Viết test thất bại**
  - `answerCellToValue("$\\dfrac{4}{3}$")` trả về `{kind:"value", value:"4/3"}`. `"$-\\dfrac{1}{2}$"` trả về `"-1/2"`. `"$-120$"` trả về `"-120"`. `"C"` trả về letter C. `"ĐSĐĐ"` trả về tf `[true,false,true,true]`.
  - `parseDapan(fixture)` cho map của `"01"` có `get(1) === "25"` và `get(2) === "B"`.
  - `attachAnswers`: câu mcq nhận ô `"7"` thì cảnh báo chứa `"câu 2"` và `"mcq"`, câu được đặt `answer: "A"` cùng đánh dấu `tags: ["can-kiem-tra"]`. Bảng thiếu câu 4 thì cảnh báo chứa `"thiếu đáp án câu 4"`. Bảng có câu 9 mà đề không có thì cảnh báo `"thừa"`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Với các câu sai kiểu hoặc thiếu đáp án, vẫn sinh `QuestionInput` hợp lệ để bundle qua được validate, và gắn tag `can-kiem-tra` để giáo viên lọc ra khi xem trước.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(cli): answer table parsing + merge`.

---

### Task 7: Render hình và lệnh `ttc convert`

**Files:**
- Create: `tools/ttc-cli/src/figures/render.ts`, `tools/ttc-cli/src/dethi/project.ts`, `tools/ttc-cli/src/cli.ts`, `tools/ttc-cli/test/project.test.ts`

**Interfaces:**
- Consumes: `parseDethiExam`, `parseDapan`, `attachAnswers`, `validateBundle`.
- Produces:
  - `listExamFiles(projectDir: string): string[]`: đọc các `\input{chapters/...}` theo đúng thứ tự trong `chapters/ch01.tex`, bỏ qua dòng đã bị chú thích.
  - `renderFigure(fig: FigureRef, o: {projectDir: string; bookPdf: string|null; outFile: string; preamble: string; dpi?: number}): Promise<string|null>`. Trả về `null` nếu thành công, trả về chuỗi cảnh báo nếu thất bại.
  - `convertProject(projectDir: string, outDir: string, o: {codePrefix: string; book?: string; skipFigures?: boolean}): Promise<{exams: {code: string; dir: string; questions: number}[]; warnings: string[]}>`
  - Lệnh dòng lệnh: `ttc convert <projectDir> -o <outDir> --prefix <codePrefix> [--book <pdf>] [--skip-figures]`.

**Render hình:**
- `pdfcrop`: dùng `pdfinfo -f p -l p` để lấy kích thước trang W×H (đơn vị pt), trim theo thứ tự `l b r t`. Gọi `pdftocairo -png -r 200 -f p -l p -x ⌊l·s⌋ -y ⌊t·s⌋ -W ⌊(W−l−r)·s⌋ -H ⌊(H−t−b)·s⌋ -singlefile` với `s = 200/72`, rồi chuyển sang webp bằng `sharp(...).webp({quality: 85})`.
- `file`: đọc file từ `projectDir`. Nếu là `png`/`jpg` thì chuyển sang webp.
- `tikz` và `tex-render`: ghi file `standalone` với `\documentclass[border=2pt]{standalone}`, kèm preamble lấy từ `\RequirePackage` của `dethi.sty` (bộ font và các gói cần thiết) và phần source. Chạy `xelatex -interaction=nonstopmode` trong thư mục tạm, rồi chạy `pdftocairo` để ra PNG, cuối cùng chuyển sang webp.
- Thiếu `bookPdf` hoặc thiếu công cụ cần thiết: trả cảnh báo và tạo ảnh PNG 1×1 làm chỗ giữ, để bundle vẫn validate được.
- Mã đề: `<prefix>-de01`…, đề minh hoạ là `<prefix>-demh`. Tên đề: `"<bodetitle> — Đề số 01"`, lấy `bodetitle` từ `config.tex`. `durationMinutes` để trống, giáo viên tự đặt khi giao đề.
- Mỗi đề tạo ra `outDir/<code>/exam.json` (đã qua `validateBundle`) và thư mục `outDir/<code>/images/*.webp`.

- [ ] **Step 1: Viết test thất bại** `project.test.ts` dùng `mini-project` cùng `skipFigures: true`:
  - `listExamFiles` trả về đúng `["chapters/ch01-de01.tex"]`, vì dòng `% \input{...}` bị bỏ qua.
  - Kết quả `convertProject` có `exams[0].code === "test-de01"` và `questions === 4`.
  - File `exam.json` đọc lại qua `validateBundle` cho `ok === true`.
  - Mỗi `src` của ảnh trong `exam.json` đều có file tương ứng trong thư mục `images/` (ảnh giữ chỗ).
  - `warnings` chứa cảnh báo bỏ qua hình.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code `project.ts`, `render.ts` và `cli.ts` (dùng commander, khai báo bin `ttc` trong `package.json`).
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5: Chạy thử với dữ liệu thật** (thực hiện thủ công trên máy có XeLaTeX và poppler): `pnpm --filter @ttc/cli exec ttc convert "<thư mục 21 đề>" -o bundle-out --prefix hsa21`. Kết quả mong đợi: tạo ra 21 thư mục đề, mỗi đề 50 câu, tổng 1050 câu. Mở 3 đề ngẫu nhiên và đối chiếu đáp án với `dapan.tex`. Ghi lại số lượng cảnh báo vào PR. Nếu chưa có `src/book.pdf` thì các hình `\hinh` sẽ chỉ là ảnh giữ chỗ, điều này đã được ghi trong spec §13.
- [ ] **Step 6:** Commit `feat(cli): figure rendering + ttc convert`.

---

### Task 8: Schema DB và hạ tầng test cho API

**Files:**
- Create: `apps/api/{package.json,tsconfig.json,drizzle.config.ts}`, `apps/api/src/db/{schema,client}.ts`, `apps/api/src/{env,storage}.ts`, `apps/api/test/helpers.ts`, `apps/api/test/db.test.ts`, `apps/api/drizzle/*` (sinh bằng `drizzle-kit generate`)

**Interfaces:**
- Produces:
  - Các bảng (khoá chính đều là `uuid` mặc định `gen_random_uuid()`; các cột thời gian dùng `timestamptz`):
    - `users(id, role text check in ('teacher','student'), username text unique, display_name, password_hash, must_change_password bool default false, disabled bool default false, created_at)`
    - `sessions(token_hash text pk, user_id fk cascade, expires_at, created_at)`
    - `api_keys(id, user_id fk, name, prefix, key_hash unique, created_at, last_used_at null, revoked_at null)`
    - `assets(id, sha256 text unique, r2_key, mime, bytes int, created_by fk, created_at)`
    - `exams(id, code text unique, title, description, tags text[], status text check in ('draft','published','archived'), source text check in ('web','api','cli'), duration_minutes int null, scale numeric null, tf_scale jsonb null, created_by fk, created_at, published_at null)`
    - `question_groups(id, exam_id fk cascade, key text, content jsonb)` với `unique(exam_id,key)`
    - `questions(id, exam_id fk cascade, number int, group_id fk null, type text, content jsonb, choices jsonb null, statements jsonb null, answer jsonb, accept jsonb null, solution jsonb null, video_url, tags text[], level text null, points numeric default 1)` với `unique(exam_id,number)`
  - `type Db` (kiểu Drizzle `PgDatabase` chung) và `createNeonDb(url: string): Db` dùng `drizzle-orm/neon-serverless` qua `Pool`.
  - `interface BlobStore { put(key: string, body: ArrayBuffer, contentType: string): Promise<void>; get(key: string): Promise<{body: ReadableStream; contentType: string} | null>; has(key: string): Promise<boolean> }`
  - `r2Store(bucket: R2Bucket): BlobStore` và `memoryStore(): BlobStore`
  - `Env = { DB_URL: string; BUCKET: R2Bucket }`
  - Test helper: `createTestDb(): Promise<Db>` (dùng PGlite và chạy migrate từ `./drizzle`), `seedUser(db, {role?: "teacher"|"student"; username?; password?; disabled?: boolean}): Promise<{id: string; username: string; password: string}>` (role mặc định "teacher")

- [ ] **Step 1:** Viết test thất bại `db.test.ts`: `createTestDb()`, sau đó insert một user, đọc lại theo `username` và thấy giá trị khớp. Thêm một câu hỏi trùng `(exam_id, number)` thì phải throw.
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/api test`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết schema và client, rồi chạy `pnpm --filter @ttc/api exec drizzle-kit generate`.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): db schema + test harness`.

---

### Task 9: Đăng nhập và phiên

**Files:**
- Create: `apps/api/src/auth/{password,tokens,session,middleware}.ts`, `apps/api/src/app.ts`, `apps/api/src/routes/auth.ts`, `apps/api/scripts/create-teacher.ts`, `apps/api/test/auth.test.ts`

**Interfaces:**
- Consumes: `Db`, `BlobStore`, `seedUser`.
- Produces:
  - `hashPassword(pw: string): Promise<string>`, `verifyPassword(pw: string, stored: string): Promise<boolean>` (so sánh thời gian hằng)
  - `randomToken(bytes?: number): string`, `sha256Hex(s: string): Promise<string>`
  - `createSession(db, userId, now: Date): Promise<string>`, `getSessionUser(db, token, now): Promise<AuthUser | null>`, `deleteSession(db, token): Promise<void>`
  - `AuthUser = {id: string; role: "teacher"|"student"; username: string; displayName: string; via: "session"|"api_key"}`
  - `requireUser(opts?: {roles?: AuthUser["role"][]; allowApiKey?: boolean})`: middleware Hono, đặt `c.var.user`. Mặc định `allowApiKey` là false.
  - `createApp(deps: {db: Db; blobs: BlobStore; now?: () => Date}): Hono`. Mọi route đặt dưới `/api/v1`.
  - Các route:
    - `POST /auth/login {username, password}`: trả 200 `{user}` kèm `Set-Cookie`. Sai thông tin hoặc user đã bị khoá thì trả 401 `{error:"invalid_credentials"}`.
    - `POST /auth/logout`: trả 204.
    - `GET /auth/me`: trả 200 `{user}`, hoặc 401 `{error:"unauthorized"}`.
  - Script: `DATABASE_URL=... TTC_PASSWORD=... pnpm --filter @ttc/api create-teacher --username <u> --name "<tên>"`.

- [ ] **Step 1: Viết test thất bại** `auth.test.ts` (gọi qua `app.request`):
  - `hashPassword` cho ra chuỗi khớp `/^pbkdf2\$100000\$/`. `verifyPassword` với mật khẩu đúng trả true, sai trả false.
  - login đúng thì nhận 200, header `set-cookie` chứa `ttc_session=`, `HttpOnly` và `Max-Age=2592000`.
  - login sai mật khẩu thì nhận 401 `invalid_credentials`. User có `disabled = true` cũng nhận 401.
  - `GET /auth/me` có cookie thì trả user với `role "teacher"`. Không có cookie thì 401.
  - Sau khi logout, gọi `me` bằng cookie cũ thì 401.
  - Phiên đã hết hạn (dùng `now` giả lùi về sau 31 ngày) thì 401.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Đăng nhập sai luôn trả về cùng một thông báo, không tiết lộ username có tồn tại hay không.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): login, sessions, create-teacher script`.

---

### Task 10: Khoá API

**Files:**
- Create: `apps/api/src/routes/api-keys.ts`, `apps/api/test/api-keys.test.ts`
- Modify: `apps/api/src/auth/middleware.ts` (thêm Bearer), `apps/api/src/app.ts`

**Interfaces:**
- Produces:
  - `POST /api-keys {name}`: chỉ giáo viên dùng được, và chỉ qua phiên đăng nhập. Trả 201 `{id, name, prefix, key}`. Khoá chỉ hiện ra đúng lần này.
  - `GET /api-keys`: trả `{items: {id, name, prefix, createdAt, lastUsedAt, revokedAt}[]}`.
  - `DELETE /api-keys/:id`: trả 204, thao tác là đặt `revoked_at`.
  - Middleware: khi `allowApiKey: true`, chấp nhận header `Authorization: Bearer ttc_...` cho khoá chưa bị thu hồi, đặt `via: "api_key"` và cập nhật `last_used_at`.

- [ ] **Step 1: Viết test thất bại**
  - Tạo khoá thì nhận 201, khoá bắt đầu bằng `ttc_`. Danh sách khoá không chứa trường `key`.
  - Gọi `POST /api-keys` bằng chính một khoá API thì nhận 401 (khoá không tự tạo khoá mới được).
  - Route test được đánh dấu `allowApiKey` chấp nhận khoá còn hiệu lực. Sau khi `DELETE` khoá, route đó trả 401.
  - Khoá sai hoặc khoá không có tiền tố `ttc_` thì nhận 401.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): API keys`.

---

### Task 11: Asset, nhập đề, schema định dạng

**Files:**
- Create: `apps/api/src/routes/{assets,format}.ts`, `apps/api/src/routes/exams.ts` (phần import), `apps/api/test/{assets,import}.test.ts`

**Interfaces:**
- Consumes: `validateBundle`, `collectImageSrcs`, `examBundleJsonSchema` (Task 2), `BlobStore`, `requireUser`.
- Produces:
  - `PUT /assets` (giáo viên, có `allowApiKey`): body là dữ liệu thô, `Content-Type` phải thuộc danh sách cho phép.
    - Tính sha256. Nếu đã có asset trùng thì trả 200 với asset cũ, nếu chưa có thì trả 201.
    - Body trả về: `{id, url: "/api/v1/assets/<id>", sha256}`.
    - Vượt 15 MB thì trả 413 `{error:"too_large"}`. MIME không cho phép thì trả 415 `{error:"unsupported_type"}`.
  - `GET /assets/:id` (công khai): trả dữ liệu từ BlobStore kèm `Content-Type` và `Cache-Control` theo Global Constraints. Không tìm thấy thì 404.
  - `GET /format/schema` (công khai): trả JSON Schema.
  - `POST /exams/import[?replace=true]` (giáo viên, có `allowApiKey`): nhận body là `ExamBundle`, trong đó mọi `src` của ảnh phải ở dạng `asset:<uuid>` của asset đã có.
    - Thành công: 201 `{examId, status:"draft", questionCount}`.
    - Lỗi validate: 400 `{error:"invalid_bundle", issues}`.
    - Có asset không tồn tại: 400 `{error:"invalid_bundle", issues:[{path:"…src", message:"asset không tồn tại"}]}`.
    - Trùng `code`: 409 `{error:"code_exists", examId}`. Riêng khi có `replace=true` và đề cũ còn ở draft thì thay thế trong một transaction. Đề cũ đã published thì vẫn 409.
    - Trường `source` được đặt là `"api"` nếu gọi bằng khoá API, là `"web"` nếu gọi bằng phiên đăng nhập. Header `X-TTC-Source: cli` thì đặt là `"cli"`.

- [ ] **Step 1: Viết test thất bại** cho các tình huống:
  - upload PNG lần đầu nhận 201, upload lại đúng file đó nhận 200 với cùng `id`;
  - upload `text/plain` nhận 415;
  - `GET` asset trả đúng byte và đúng header cache;
  - import bundle hợp lệ (dùng ảnh `asset:<id>` vừa upload) nhận 201, có `questionCount 3`, DB có 3 dòng câu hỏi với `status draft`;
  - import bundle có ảnh `asset:<uuid ngẫu nhiên>` nhận 400 kèm path;
  - import bundle có ảnh `images/x.webp` nhận 400;
  - import trùng `number` nhận 400, `path` là `questions[1].number`;
  - import cùng `code` lần 2 nhận 409. Có `?replace=true` thì nhận 201 và tổng số đề vẫn là 1. Sau khi publish thì `replace` vẫn nhận 409;
  - `GET /format/schema` trả 200, nội dung chứa `ttc-exam/v1`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Import chạy trong `db.transaction`. Group trong bundle (`groups[].id`) được map sang `question_groups.key`.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): assets + exam import + format schema`.

---

### Task 12: Quản lý đề

**Files:**
- Modify: `apps/api/src/routes/exams.ts`
- Create: `apps/api/test/exams.test.ts`

**Interfaces:**
- Produces (chỉ giáo viên dùng được):
  - `GET /exams?status=&q=`: trả `{items: {id, code, title, status, source, questionCount, flaggedCount, createdAt, publishedAt}[]}`, sắp xếp theo `createdAt` giảm dần. `flaggedCount` là số câu có tag `can-kiem-tra`.
  - `GET /exams/:id`: trả `{exam, groups, questions}` đầy đủ, kể cả đáp án. Bundle trả về có cùng hình dạng `ExamBundle` để web dùng chung renderer.
  - `PATCH /exams/:id {title?, durationMinutes?, tags?, description?}`.
  - `POST /exams/:id/publish` và `/unpublish`: trả 200 `{status}`. Không cho publish khi `flaggedCount > 0`, trả 409 `{error:"has_flagged_questions", count}`. Có thể bỏ qua chặn này bằng `?force=true`.
  - `PATCH /exams/:id/questions/:number {answer?, accept?, tags?, solution?, videoUrl?}`: chạy lại `validateBundle` trên câu đã sửa. Cho phép sửa cả khi đề đã publish.
  - `DELETE /exams/:id`: chỉ xoá được đề đang draft (trả 204). Đề không phải draft thì 409 `{error:"not_draft"}`.

- [ ] **Step 1: Viết test thất bại** cho các tình huống:
  - danh sách có `questionCount` đúng và lọc được theo `status`;
  - publish đề có câu bị gắn cờ nhận 409. Sửa đáp án câu đó và bỏ tag `can-kiem-tra` thì publish được 200;
  - `DELETE` đề đã published nhận 409;
  - học sinh (`seedUser(db, {role: "student"})`) gọi `GET /exams` nhận 403 `{error:"forbidden"}`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(api): exam management`.

---

### Task 13: Upload bundle dùng chung và lệnh `ttc push`

**Files:**
- Create: `packages/core/src/upload.ts`, `packages/core/test/upload.test.ts`, `tools/ttc-cli/src/push.ts`
- Modify: `tools/ttc-cli/src/cli.ts`

**Interfaces:**
- Produces:
  - `uploadBundle(bundle: ExamBundle, files: Map<string, Blob>, o: {apiUrl: string; auth: {apiKey: string} | {cookie: "include"}; replace?: boolean; source?: "cli"|"web"; fetch?: typeof fetch; onProgress?: (done: number, total: number) => void}): Promise<{examId: string; questionCount: number}>`
    - Hàm upload từng ảnh (tối đa 4 ảnh song song) qua `PUT /assets`, thay `images/...` bằng `asset:<id>`, sau đó `POST /exams/import`.
    - Lỗi 4xx thì throw `UploadError {status, body}`.
  - Lệnh `ttc push <bundleDir...> --api <url> [--key <k> | env TTC_API_KEY] [--replace]`. Lệnh in kết quả từng đề. Đề lỗi `invalid_bundle` thì in từng issue và chuyển sang đề tiếp theo.

- [ ] **Step 1: Viết test thất bại** `upload.test.ts` dùng `fetch` giả:
  - 2 ảnh thì có 2 lượt gọi `PUT`. Body gửi tới `import` có `src` dạng `asset:a1`, `asset:a2`. Header `X-TTC-Source: cli` có mặt.
  - Thiếu file cho `images/y.webp` thì throw lỗi có message chứa `images/y.webp`, trước khi gọi `import`.
  - Import trả 409 thì throw `UploadError` với `status 409`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS.
- [ ] **Step 5:** Commit `feat: shared bundle upload + ttc push`.

---

### Task 14: Khung web, đăng nhập, hiển thị nội dung

**Files:**
- Create: `apps/web/{package.json,vite.config.ts,index.html,tsconfig.json}`, `apps/web/src/{main,router}.tsx`, `apps/web/src/styles/tokens.css`, `apps/web/public/logo-ttc.png` (chép từ `docs/design/assets/`), `apps/web/src/lib/api.ts`, `apps/web/src/components/{RichText,RichContent,QuestionView,TeacherSidebar}.tsx`, `apps/web/src/pages/Login.tsx`, `apps/web/src/pages/teacher/Layout.tsx`, `apps/web/test/{RichContent,QuestionView}.test.tsx`

**Design:** `docs/design/Main.dc.html` (đăng nhập), `docs/design/GvSidebar.dc.html` (menu trái của layout giáo viên), `docs/design/GvXemTruoc.dc.html` (cách hiện câu hỏi, phương án, nhãn "Cần kiểm tra").

**Interfaces:**
- Consumes: `parseInlineMarkup`, `KATEX_MACROS`, `Block`, `QuestionInput`.
- Produces:
  - `api<T>(path: string, init?: RequestInit): Promise<T>`: luôn gửi kèm `credentials: "include"`. Lỗi thì throw `ApiError {status, code}`.
  - `<RichText text={string} />`: dựng từ `parseInlineMarkup`, công thức render bằng `katex.renderToString(v, {displayMode, macros: KATEX_MACROS, throwOnError: false})`.
  - `<RichContent blocks={Block[]} assetBase="/api/v1/assets/" />`: block `image` có `src` dạng `asset:<id>` thì dùng `${assetBase}<id>`, kèm `loading="lazy"`. Block `table` render ra `<table>` có `colSpan` và `rowSpan`.
  - `<QuestionView q={QuestionInput} group?={Block[]} showAnswer={boolean} />`: phương án đánh nhãn A–D, ý đúng/sai đánh nhãn a–d. Khi `showAnswer` thì tô xanh đáp án đúng. Câu có tag `can-kiem-tra` hiện nhãn cảnh báo màu vàng "Cần kiểm tra".
  - `tokens.css`: khai báo token trong `docs/design/README.md` thành biến Tailwind 4 (`@theme`: `--color-navy: #073B52`, `--color-blue: #1F6FB2`, `--color-bg: #F4F7F9`, `--color-ink: #1B2730`, `--color-muted: #52646F`, `--color-line: #D5E0E6`, `--color-ok: #1E6B45`, `--color-bad: #A3341F`, `--color-warn-bg: #FFF4DC`, `--font-sans: 'Be Vietnam Pro'`). Component dùng token, không viết mã màu rời.
  - `<TeacherSidebar active={string} />`: theo `GvSidebar.dc.html`. Ở P1 chỉ hiện Đề thi, Nhập đề, Khoá API, Đăng xuất.
  - Các route: `/login`, `/teacher` (layout có bảo vệ, nếu `GET /auth/me` trả 401 thì chuyển sang `/login`).
- Dev: dùng `vite` với proxy `/api` tới `http://localhost:8787` (`wrangler dev`).

- [ ] **Step 1: Viết test thất bại** (Vitest với jsdom và Testing Library):
  - `RichContent` với chữ `"Tính $\\dfrac{1}{2}$"` render ra phần tử `.katex`.
  - `$30\\degree$` render không có `.katex-error`.
  - Ảnh `asset:abc` render `img[src="/api/v1/assets/abc"]`.
  - Bảng có `colSpan 2` render ra `td[colspan="2"]`.
  - `QuestionView` của câu mcq có `showAnswer` thì phương án đúng có `data-correct="true"`. Câu có tag `can-kiem-tra` hiện chữ "Cần kiểm tra".
- [ ] **Step 2:** Chạy `pnpm --filter @ttc/web test`. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết code. Màn đăng nhập dựng theo `Main.dc.html`: logo, ô "Số điện thoại hoặc mã học sinh" (giáo viên nhập tên đăng nhập vào ô này), ô "Mật khẩu" có nút hiện/ẩn, nút "Đăng nhập". Lỗi 401 thì hiện "Sai tên đăng nhập hoặc mật khẩu". Link "Đăng ký" và "Quên mật khẩu" để ẩn tới P2.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS. Chạy `pnpm --filter @ttc/web build`. Kết quả mong đợi: build thành công.
- [ ] **Step 5:** So với thiết kế: mở `/login` ở khung 390×844 và `/teacher` ở khung 1280, đặt cạnh `Main.dc.html` và `GvSidebar.dc.html`. Bố cục, màu, chữ phải khớp.
- [ ] **Step 6:** Commit `feat(web): shell, login, rich content renderer`.

---

### Task 15: Các trang giáo viên: danh sách đề, xem trước, nhập đề, khoá API

**Files:**
- Create: `apps/web/src/lib/zip-bundle.ts`, `apps/web/src/pages/teacher/{Exams,ExamPreview,Import,ApiKeys}.tsx`, `apps/web/test/zip-bundle.test.ts`

**Design:** `/teacher/exams` theo `docs/design/GvDanhSachDe.dc.html`, `/teacher/exams/:id` theo `GvXemTruoc.dc.html`, `/teacher/import` theo `GvNhapDe.dc.html`, `/teacher/api-keys` theo `GvKhoaApi.dc.html`. Mỗi trang dùng `TeacherSidebar` với `active` tương ứng.

**Interfaces:**
- Consumes: `uploadBundle`, `validateBundle`, `api`, `QuestionView`, `TeacherSidebar`.
- Produces:
  - `readBundleZip(file: Blob): Promise<{bundles: {bundle: ExamBundle; files: Map<string, Blob>}[]; errors: {name: string; issues: {path: string; message: string}[]}[]}>`
    - Giải nén bằng `fflate.unzipSync`.
    - Mỗi file `exam.json` (ở gốc zip, hoặc trong `<code>/exam.json`) tạo thành một bundle. Các file `images/*` cùng cấp được đưa vào `files`.
    - Bundle được validate ngay trên trình duyệt, trước khi upload.
  - Trang `/teacher/exams`: bảng gồm tên đề, mã, số câu, số câu "Cần kiểm tra", trạng thái và ngày tạo, có lọc theo trạng thái.
  - Trang `/teacher/exams/:id`: hiện mọi câu bằng `QuestionView showAnswer`, đoạn dẫn chung hiện một lần trước nhóm câu.
    - Có nút "Xuất bản" và "Gỡ xuất bản". Khi gặp lỗi 409 `has_flagged_questions` thì hiện "Còn N câu cần kiểm tra" kèm nút "Vẫn xuất bản".
    - Sửa nhanh đáp án từng câu: mcq chọn A–D, short sửa ô chữ, tf bật/tắt 4 ý. Sửa xong thì gỡ tag `can-kiem-tra`.
  - Trang `/teacher/import`: chọn file `.zip`, hiện danh sách đề kèm lỗi validate, có ô "Ghi đè bản nháp cùng mã", thanh tiến trình upload, và link tới trang xem trước sau khi xong.
  - Trang `/teacher/api-keys`: tạo khoá (khoá chỉ hiện một lần, có nút sao chép), xem danh sách và thu hồi khoá.

- [ ] **Step 1: Viết test thất bại** `zip-bundle.test.ts`. Dùng `fflate.zipSync` tạo zip gồm `de01/exam.json`, `de01/images/a.webp` và `de02/exam.json` (đề lỗi, thiếu `title`). Kết quả mong đợi:
  - `bundles.length === 1`, `files.has("images/a.webp")`;
  - `errors[0].name === "de02"` và có issue với `path` là `"exam.title"`.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết `zip-bundle.ts` và 4 trang trên, mỗi trang dựng theo file thiết kế của nó.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS. Kiểm tra thủ công bằng `wrangler dev` và `vite`: tạo giáo viên bằng `create-teacher` trên DB local, đăng nhập, nhập zip từ `bundle-out` của Task 7, xem trước, sửa một đáp án rồi xuất bản. Đặt từng trang cạnh file thiết kế ở khung 1280 để so: bố cục, màu, chữ phải khớp.
- [ ] **Step 5:** Commit `feat(web): teacher exams, preview, import, api keys`.

---

### Task 16: Triển khai 0đ và đánh thức DB

**Files:**
- Create: `apps/api/src/index.ts`, `apps/api/src/cron.ts`, `apps/api/wrangler.jsonc`, `.github/workflows/deploy.yml`, `docs/runbook.md`, `apps/api/test/cron.test.ts`

**Interfaces:**
- Consumes: `createApp`, `createNeonDb`, `r2Store`.
- Produces:
  - Worker `export default { fetch(req, env, ctx), scheduled(evt, env, ctx) }`. Trong `fetch`, chỉ các request `/api/*` đi qua Hono. Các đường dẫn khác do static assets xử lý.
  - `warmDb(db: Db): Promise<void>`: chạy `select 1`.
  - Cấu hình `wrangler.jsonc`:
    - `main: "src/index.ts"`, `compatibility_flags: ["nodejs_compat"]`;
    - `assets: {directory: "../web/dist", not_found_handling: "single-page-application", run_worker_first: ["/api/*"]}`;
    - `r2_buckets: [{binding: "BUCKET", bucket_name: "ttc-assets"}]`;
    - `triggers: {crons: ["*/4 11-15 * * *"]}`;
    - secret `DB_URL`.

- [ ] **Step 1:** Viết test thất bại `cron.test.ts`: `warmDb(testDb)` chạy xong không throw. Gọi `scheduled` với `env` giả thì `warmDb` được gọi đúng 1 lần.
- [ ] **Step 2:** Chạy test. Kết quả mong đợi: FAIL.
- [ ] **Step 3:** Viết `index.ts`, `cron.ts`, `wrangler.jsonc`.
- [ ] **Step 4:** Chạy test. Kết quả mong đợi: PASS. Chạy `pnpm --filter @ttc/web build && pnpm --filter @ttc/api exec wrangler deploy --dry-run --outdir dist`. Kết quả mong đợi: thành công, bundle gzip dưới 3 MB (đọc từ log của wrangler).
- [ ] **Step 5:** Viết `deploy.yml`: chạy khi push lên `main`, gồm install, test, build web, `drizzle-kit migrate` (với `DATABASE_URL`) và `wrangler deploy`. Cần các secret `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL`.
- [ ] **Step 6:** Viết `docs/runbook.md` cho người dùng tự làm, gồm:
  - tạo tài khoản Cloudflare và Neon;
  - tạo DB Neon ở vùng Singapore, cấu hình autoscaling tối thiểu và tối đa đều 0,25 CU;
  - `wrangler r2 bucket create ttc-assets`;
  - `wrangler secret put DB_URL`;
  - thêm GitHub secrets;
  - tạo tài khoản giáo viên bằng `create-teacher`;
  - gắn tên miền;
  - quy trình nhập đề: `ttc convert` → `ttc push` hoặc nhập zip qua web.
- [ ] **Step 7: Kiểm tra trên hệ thống thật** (cần người dùng đã tạo tài khoản):
  - deploy lên;
  - mở `https://<domain>/login` và đăng nhập;
  - `ttc push bundle-out/hsa21-de01 --api https://<domain>`, xem trước có đủ công thức và hình;
  - trên dashboard Cloudflare, thời gian CPU trung bình của các request `/api/v1/*` phải dưới 10 ms. Nếu riêng `login` vượt mức thì ghi lại để cân nhắc lên gói 5 USD, như đã ghi trong spec §11.
- [ ] **Step 8:** Commit `feat: deploy pipeline, cron warm-up, runbook`.

---

## Sau P1

Các plan tiếp theo được viết sau khi P1 chạy ổn trên hệ thống thật: **P2** học sinh và làm bài, **P3** khách và phễu, **P4** thống kê và tài liệu (xem spec §12). Từ P2 trở đi sẽ dùng `gradeQuestion` (Task 3), `QuestionView` (Task 14) và bảng `exams`/`questions` (Task 8). Mỗi plan sau liệt kê màn của giai đoạn đó theo bảng trong `docs/design/README.md` và dựng đúng theo file thiết kế.
