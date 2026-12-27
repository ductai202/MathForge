# R5b: Bảng biến thiên, phiên bản câu hỏi, PDF nhiều lớp – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bảng biến thiên hiển thị đúng hình học, sửa được hình/bảng của đề đã xuất bản mà bài làm cũ giữ nguyên câu và đáp án, và một PDF mở được cho nhiều lớp.

**Architecture:**
- **Bảng biến thiên:** thêm khối `variation` (dữ liệu có cấu trúc) vào `ttc-exam/v1`. Web vẽ bằng HTML + SVG từ một hàm bố cục thuần. Khối `table` không đổi. Ảnh vẫn là đường lui.
- **Phiên bản:** copy-on-write. `questions` luôn là bản mới nhất; khi sửa, bản cũ được chép sang `question_revisions` và `exams.revision` tăng 1. Mỗi attempt ghim `attempts.exam_revision` lúc bắt đầu; mọi chỗ đọc câu hỏi của một attempt đi qua bản ghim.
- **PDF nhiều lớp:** bảng nối `document_classes` thay `documents.class_id`. Quyền qua thư viện (`class_catalog_access` + `GRADE_TRACKS`) giữ nguyên.

**Tech Stack:** TypeScript, Zod 4, Hono, Drizzle (Postgres/Neon, PGlite trong test), React 19, Tailwind 4, KaTeX, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-bo-sung-sau-nghiem-thu.md` mục 3, 4, 5. (Mục 1, 2, 6 thuộc kế hoạch khác, không làm ở đây.)

## Global Constraints

- Không đổi cách hiển thị hay dữ liệu của bảng thống kê thông thường (`type: "table"` không có mũi tên).
- "Các bài làm cũ vẫn gắn với phiên bản, câu và đáp án lúc học sinh làm. Không xóa hay tính lại lịch sử ngoài phạm vi cần thiết."
- Quyền theo khối (đã có, không đổi): 10 → toan10; 11 → toan10, toan11; 12 → toan11, toan12, thptqg; HSA → chỉ hsa.
- Một PDF nhiều lớp dùng chung một blob R2; không nhân bản tệp.
- Migration chỉ thêm (expand): không xoá cột, không ghi lại dòng `questions`/`attempts`. Tạo bằng `pnpm --filter @ttc/api db:generate --name <tên>`. Số thứ tự do drizzle cấp; nếu kế hoạch song song đã thêm migration thì rebase rồi tạo lại, không sửa số bằng tay.
- Chữ giao diện và lỗi bằng tiếng Việt, xưng "thầy", không lộ mã lỗi thô. Nút cao tối thiểu 44px (`min-h-11`).
- Giao diện theo `docs/design/*.dc.html`; lệch thì sửa file thiết kế trước, trong cùng commit.
- Không mở `.local/pgdata`. Test API dùng PGlite trong bộ nhớ; chạy thử trên trình duyệt dùng `TTC_LOCAL_DIR` riêng.
- `pnpm typecheck` của cả repo xanh sau mỗi task. Commit kết thúc bằng `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Giáo viên sửa phương án khi học sinh đang làm dở: học sinh tải lại trang vẫn thấy đúng phương án cũ và được chấm theo đáp án cũ (Task 3).
2. Sửa đáp án sai sau khi có bài nộp: không tự chấm lại, cũng không im lặng; giáo viên phải chọn (Task 4, 8).
3. Bài đã làm trong thư viện, đề bị gỡ xuất bản rồi nhập đè `replace=true`: phải bị chặn, không mất câu hỏi của bài cũ (Task 4).
4. Bảng biến thiên có dấu và mũi tên mâu thuẫn: bị từ chối khi nhập với đường dẫn lỗi, không vẽ sai (Task 1).
5. Học sinh lớp 10A xem tài liệu mở cho 10A và 11B: không thấy tên lớp 11B (Task 5).

## Bản đồ file

| File | Trách nhiệm |
|---|---|
| `packages/core/src/variation.ts` (mới) | Schema `variation`, tính mũi tên, chữ thay thế, đổi từ bảng lưới |
| `packages/core/src/question-checks.ts` (mới) | Cảnh báo nội dung trước khi xuất bản |
| `tools/ttc-cli/src/tex/tkztab.ts` (mới) | `\tkzTabInit/Line/Var` → `variation` |
| `apps/api/src/exams/revisions.ts` (mới) | Đọc bản ghim, chụp bản cũ, liệt kê phiên bản |
| `apps/api/src/documents/classes.ts` (mới) | Đọc/ghi lớp của tài liệu |
| `apps/web/src/lib/variation-layout.ts`, `components/VariationTable.tsx` (mới) | Hình học và vẽ |
| `apps/web/src/components/teacher/BlocksField.tsx`, `VariationForm.tsx` (mới) | Soạn khối; tách khỏi `QuestionEditor.tsx` |
| `apps/web/src/components/teacher/PublishCheck.tsx`, `RevisionHistory.tsx` (mới) | Kiểm tra trước khi xuất bản, lịch sử |

---

### Task 1: Khối `variation` trong core

**Files:**
- Create: `packages/core/src/variation.ts`, `packages/core/test/variation.test.ts`
- Modify: `packages/core/src/content.ts` (thêm vào `BlockSchema`), `packages/core/src/tags.ts` (`blocksText`), `packages/core/src/index.ts`, `apps/api/src/grading/prompt.ts` (`blocksToText`), `apps/web/src/components/RichContent.tsx`, `apps/web/src/components/teacher/QuestionEditor.tsx`
- Test: `packages/core/test/tags.test.ts`, `apps/api/test/ai-run.test.ts`

**Interfaces:**
- Produces (export từ `@ttc/core`):

```ts
export type VariationLevel = "low" | "mid" | "high";
export type VariationValue = { text: string; at: VariationLevel };
export type VariationPoint = {
  x: string;
  d?: "0" | "||";            // f' bằng 0 / không xác định tại điểm
  f?: VariationValue;         // giá trị liên tục
  left?: VariationValue;      // giới hạn trái; có left/right thì vẽ hai vạch ở hàng f
  right?: VariationValue;
};
export type VariationBlock = {
  type: "variation";
  labels?: { x?: string; d?: string; f?: string }; // mặc định "$x$", "$f'(x)$", "$f(x)$"
  points: VariationPoint[];   // 2..9
  signs: ("+" | "-" | "")[];  // đúng points.length - 1
};
export type VariationArrow = { from: number; to: number; dir: "up" | "down" | "flat" };
export const VariationBlockSchema = z.object({ /* như trên */ }).superRefine(/* luật ở Step 3 */); // không ghi kiểu ZodType: discriminatedUnion cần kiểu suy ra
export function variationLabels(b: VariationBlock): { x: string; d: string; f: string };
export function variationArrows(b: VariationBlock): VariationArrow[];
export function variationText(b: VariationBlock): string;
export function hasVariationArrows(t: TableBlock): boolean;
export function variationFromTable(t: TableBlock): VariationBlock | null;
```

`variation.ts` chỉ `import type` từ `content.ts` để không tạo vòng import lúc chạy.

- [ ] **Step 1: Viết test hỏng** (`variation.test.ts`)

```ts
import { describe, expect, it } from "vitest";
import { BlockSchema, examBundleJsonSchema, hasVariationArrows, variationArrows, variationFromTable, variationText, type TableBlock, type VariationBlock } from "../src";

/** y = x³ − 3x² */
const cubic: VariationBlock = {
  type: "variation",
  points: [
    { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } },
    { x: "$0$", d: "0", f: { text: "$0$", at: "high" } },
    { x: "$2$", d: "0", f: { text: "$-4$", at: "low" } },
    { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } },
  ],
  signs: ["+", "-", "+"],
};
/** y = (x+1)/(x−1) */
const hyperbola: VariationBlock = {
  type: "variation",
  points: [
    { x: "$-\\infty$", f: { text: "$1$", at: "high" } },
    { x: "$1$", d: "||", left: { text: "$-\\infty$", at: "low" }, right: { text: "$+\\infty$", at: "high" } },
    { x: "$+\\infty$", f: { text: "$1$", at: "low" } },
  ],
  signs: ["-", "-"],
};
const issues = (b: unknown) => BlockSchema.safeParse(b).error?.issues.map((i) => i.path.join(".")) ?? [];

describe("variation block", () => {
  it("accepts valid tables and derives arrows from levels", () => {
    expect(BlockSchema.parse(cubic)).toEqual(cubic);
    expect(BlockSchema.parse(hyperbola)).toEqual(hyperbola);
    expect(variationArrows(cubic).map((a) => a.dir)).toEqual(["up", "down", "up"]);
    expect(variationArrows(hyperbola)).toEqual([{ from: 0, to: 1, dir: "down" }, { from: 1, to: 2, dir: "down" }]);
  });
  it("one arrow spans a critical point that has no value (inflection)", () => {
    const b: VariationBlock = { type: "variation", signs: ["+", "+"], points: [
      { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } }, { x: "$0$", d: "0" }, { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } }] };
    expect(BlockSchema.safeParse(b).success).toBe(true);
    expect(variationArrows(b)).toEqual([{ from: 0, to: 2, dir: "up" }]);
  });
  it("rejects contradictions with the exact path", () => {
    expect(issues({ ...cubic, signs: ["-", "-", "+"] })).toEqual(["signs.0"]);           // dấu − nhưng giá trị đi lên
    expect(issues({ ...cubic, signs: ["+", "-"] })).toEqual(["signs"]);
    expect(issues({ ...cubic, points: cubic.points.map((p, i) => (i === 1 ? { x: p.x, d: p.d } : p)) })).toEqual(["signs.0"]); // đổi dấu mà thiếu cực trị: low→low, dấu + sai trước
    expect(issues({ ...cubic, points: [{ x: "a" }, ...cubic.points.slice(1)] })).toEqual(["points.0"]);
    expect(issues({ ...hyperbola, points: hyperbola.points.map((p, i) => (i === 1 ? { ...p, f: { text: "0", at: "mid" } } : p)) })).toEqual(["points.1"]);
    expect(issues({ ...hyperbola, points: hyperbola.points.map((p, i) => (i === 1 ? { ...p, right: undefined } : p)) })).toEqual(["points.1"]);
  });
  it("reads as text with minus signs, bars and arrows", () => {
    expect(variationText(cubic)).toBe("Bảng biến thiên. $x$: $-\\infty$ | $0$ | $2$ | $+\\infty$. $f'(x)$: + 0 - 0 +. $f(x)$: $-\\infty$ ↗ $0$ ↘ $-4$ ↗ $+\\infty$");
    expect(variationText(hyperbola)).toContain("$f'(x)$: - ‖ -. $f(x)$: $1$ ↘ $-\\infty$ ‖ $+\\infty$ ↘ $1$");
  });
  it("is in the public JSON schema", () => {
    expect(JSON.stringify(examBundleJsonSchema())).toContain('"variation"');
  });
});

describe("variationFromTable", () => {
  const c = (...xs: string[]) => xs.map((text) => ({ text }));
  const flat: TableBlock = { type: "table", rows: [
    c("$x$", "$-\\infty$", "", "$0$", "", "$2$", "", "$+\\infty$"),
    c("$y'$", "", "$+$", "$0$", "$-$", "$0$", "+", ""),
    c("$y$", "$-\\infty$", "$\\nearrow$", "$0$", "$\\searrow$", "$-4$", "$\\nearrow$", "$+\\infty$")] };
  it("rebuilds high/low positions from the arrows, even when the grid put all values on one row", () => {
    expect(variationFromTable(flat)).toEqual({ ...cubic, labels: { x: "$x$", d: "$y'$", f: "$y$" } });
  });
  it("same result when values sit on three rows", () => {
    const rows = [...flat.rows.slice(0, 2),
      c("", "", "", "$0$", "", "", "", "$+\\infty$"),
      c("$y$", "", "$\\nearrow$", "", "$\\searrow$", "", "$\\nearrow$", ""),
      c("", "$-\\infty$", "", "", "", "$-4$", "", "")];
    expect(variationFromTable({ type: "table", rows })).toEqual({ ...cubic, labels: { x: "$x$", d: "$y'$", f: "$y$" } });
  });
  it("leaves statistics tables alone and gives up instead of guessing", () => {
    const stats: TableBlock = { type: "table", headerRows: 1, rows: [c("Nhóm", "[0;5)", "[5;10)"), c("Tần số", "3", "7")] };
    expect(hasVariationArrows(stats)).toBe(false);
    expect(variationFromTable(stats)).toBeNull();
    const broken = { ...flat, rows: [flat.rows[0]!, c("$y'$", "", "$-$", "$0$", "$-$", "$0$", "+", ""), flat.rows[2]!] }; // dấu trái mũi tên
    expect(hasVariationArrows(broken)).toBe(true);
    expect(variationFromTable(broken)).toBeNull();
  });
});
```

Thêm vào `tags.test.ts`: `questionSearchText` của câu có khối `cubic` chứa `"-4"`. Thêm vào `ai-run.test.ts`: `blocksToText([cubic], null).text === variationText(cubic)`.

- [ ] **Step 2: Chạy, phải hỏng** – `pnpm --filter @ttc/core exec vitest run test/variation.test.ts` → FAIL (`variationText is not a function` hoặc lỗi import).

- [ ] **Step 3: Viết `variation.ts`**

Luật kiểm (`superRefine`, mỗi lỗi đúng một issue, message tiếng Việt):
- `signs.length !== points.length - 1` → path `["signs"]`, dừng.
- Điểm có cả `f` và `left`/`right`; điểm giữa chỉ có một trong `left`/`right`; điểm đầu không có `f` hoặc `right`; điểm cuối không có `f` hoặc `left` → path `["points", i]`; có lỗi loại này thì dừng.
- Với mỗi mũi tên (nối hai điểm liên tiếp có giá trị, bỏ qua điểm không có giá trị; đầu lấy `right ?? f`, cuối lấy `left ?? f`; hạng low < mid < high): khoảng đầu tiên có dấu `+` mà không đi lên, hoặc `-` mà không đi xuống → path `["signs", i]`, báo một lỗi cho mỗi mũi tên. Dấu `""` luôn hợp lệ.

`variationFromTable`:
1. Trải `colSpan`/`rowSpan` thành lưới. `hasVariationArrows` = có ô chứa `\nearrow`, `\searrow`, `↗` hoặc `↘`; không có thì trả `null`.
2. Hàng 0 bắt đầu bằng ô mà bỏ `$` và khoảng trắng còn `x` hoặc `t`; hàng 1 có ô đầu chứa `'`; các hàng còn lại là hàng f. Khác thì `null`.
3. Cột có chữ ở hàng 0 là điểm, cột còn lại là khoảng; giữa hai điểm liên tiếp phải đúng một cột khoảng.
4. Dấu: bỏ `$`, `−` thành `-`; ở điểm `0` → `d: "0"`, `||` hoặc `\|` → `d: "||"`, trống → không có `d`; ký hiệu khác → `null`.
5. Mỗi khoảng có đúng một mũi tên, mỗi điểm có đúng một giá trị trên mọi hàng f; khác thì `null`.
6. `at` suy từ mũi tên hai bên, không từ vị trí hàng: điểm đầu (lên→low, xuống→high), điểm cuối (lên→high, xuống→low), giữa (lên,xuống→high; xuống,lên→low; cùng chiều→mid).
7. Kết quả phải qua `VariationBlockSchema.safeParse`, không qua thì `null`.

`tags.ts`: đẩy `x` và mọi `text` giá trị. `prompt.ts`: `variationText(b)`. `RichContent` và `BlocksField` tạm thời hiện `<RichText text={variationText(b)} />` (Task 6, 7 thay).

- [ ] **Step 4: Chạy lại** – `pnpm --filter @ttc/core test`, `pnpm --filter @ttc/api exec vitest run test/ai-run.test.ts`, `pnpm typecheck` → PASS.

- [ ] **Step 5: Commit** – `git add packages/core apps/api apps/web && git commit -m "feat(core): add variation table block"`

---

### Task 2: Công cụ LaTeX và hướng dẫn nhập đề

**Files:**
- Create: `tools/ttc-cli/src/tex/tkztab.ts`, `tools/ttc-cli/test/tkztab.test.ts`
- Modify: `tools/ttc-cli/src/dethi/parse-exam.ts` (`materialize`), `tools/ttc-cli/src/figures/render.ts` (nhánh XeLaTeX), `apps/web/src/content/huong-dan-nhap-de.md`
- Test: `tools/ttc-cli/test/parse-exam.test.ts`, `tools/ttc-cli/test/render.test.ts`

**Interfaces:**
- Consumes: `VariationBlockSchema`, `variationFromTable`, `hasVariationArrows`.
- Produces: `tkzTabToVariation(src: string): VariationBlock | null`.

- [ ] **Step 1: Test hỏng**

```ts
// tkztab.test.ts
const src = String.raw`\begin{tikzpicture}
\tkzTabInit[lgt=1.5,espcl=2]{$x$/1,$y'$/1,$y$/2}{$-\infty$,$0$,$2$,$+\infty$}
\tkzTabLine{,+,0,-,0,+,}
\tkzTabVar{-/$-\infty$,+/$0$,-/$-4$,+/$+\infty$}
\end{tikzpicture}`;
it("converts tkz-tab", () => {
  const b = tkzTabToVariation(src)!;
  expect(b.labels).toEqual({ x: "$x$", d: "$y'$", f: "$y$" });
  expect(b.signs).toEqual(["+", "-", "+"]);
  expect(b.points.map((p) => p.f)).toEqual([
    { text: "$-\\infty$", at: "low" }, { text: "$0$", at: "high" }, { text: "$-4$", at: "low" }, { text: "$+\\infty$", at: "high" }]);
});
it("double bar and R", () => {
  const h = tkzTabToVariation(String.raw`\tkzTabInit{$x$/1,$y'$/1,$y$/2}{$-\infty$,$1$,$+\infty$}\tkzTabLine{,-,d,-,}\tkzTabVar{+/$1$,-D+/$-\infty$/$+\infty$,-/$1$}`)!;
  expect(h.points[1]).toEqual({ x: "$1$", d: "||", left: { text: "$-\\infty$", at: "low" }, right: { text: "$+\\infty$", at: "high" } });
  const r = tkzTabToVariation(String.raw`\tkzTabInit{$x$/1,$y'$/1,$y$/2}{$-\infty$,$0$,$+\infty$}\tkzTabLine{,+,z,+,}\tkzTabVar{-/$-\infty$,R,+/$+\infty$}`)!;
  expect(r.points[1]).toEqual({ x: "$0$", d: "0" });
});
it("returns null for anything else", () => {
  expect(tkzTabToVariation(String.raw`\draw (0,0)--(1,1);`)).toBeNull();
  expect(tkzTabToVariation(src.replace("+/$0$", "+H/$0$"))).toBeNull();
});
```

`parse-exam.test.ts`, dùng hàm `parse` có sẵn:
- `\cau{... tikzpicture ở trên}` + `\hsaO` → `content` có một khối `variation`, `figures` rỗng.
- `tabular` có hàng `x`, `y'`, `y` với `\nearrow`/`\searrow` hợp lệ → khối `variation`, `warnings` có `"đã dựng lại bảng biến thiên từ tabular, hãy đối chiếu"`.
- `tabular` có mũi tên nhưng dấu mâu thuẫn → khối `image`, `figures[0].kind === "tex-render"`, `tags` chứa `can-kiem-tra`, cảnh báo chứa `"bảng biến thiên"`.
- Bảng tần số trong fixture vẫn là `table`, không cảnh báo mới (test `table in stem` cũ giữ nguyên).

`render.test.ts`: với `exec` giả, hình `tikz` có `\tkzTab` → `fig.tex` chứa `\usepackage{tkz-tab}`; hình không có thì không chứa.

- [ ] **Step 2: Chạy** – `pnpm --filter ./tools/ttc-cli test` → FAIL.

- [ ] **Step 3: Cài đặt**
  - Tách danh sách theo dấu phẩy ở mức ngoài `{}` và ngoài `$...$`. Chỉ nhận đúng một `\tkzTabInit` có 3 hàng, một `\tkzTabLine`, một `\tkzTabVar`.
  - `TabLine`: phần tử lẻ/chẵn là điểm/khoảng; `0`,`z` → `"0"`, `d` → `"||"`, `t` và trống → không có `d`. `TabVar`: `+`→high, `-`→low, `R`→không giá trị, `+D-`,`-D+`,`+D+`,`-D-`→`left`/`right`; ký hiệu khác → `null`. Chữ trong ô qua `latexToMarkup`. Kết quả phải qua `VariationBlockSchema`.
  - `materialize`: tikz có `\tkzTabVar` thử `tkzTabToVariation` trước, `null` thì vẽ ảnh như cũ. Bảng có `hasVariationArrows`: thử `variationFromTable`, `null` thì ảnh `tex-render` và gắn `FLAG_TAG` cho câu. `materialize` không thấy `flagQuestion`: ghi số câu vào một `Set` trên `ctx`, nơi dựng câu đọc lại để gắn cờ (đoạn dẫn thì chỉ cảnh báo).

- [ ] **Step 4: Sửa hướng dẫn** (`huong-dan-nhap-de.md`)
  - Thêm dòng vào bảng "Khối nội dung": `Bảng biến thiên | type: "variation", points, signs, labels`, và khối JSON của `cubic` (Task 1) làm ví dụ, kèm nghĩa của `at`, `d`, `left`/`right`.
  - Trong lời nhắc AI, sau câu về bảng: `Bảng biến thiên KHÔNG dùng "table": dùng {"type":"variation","points":[{"x":"$-\\infty$","f":{"text":"$-\\infty$","at":"low"}},{"x":"$0$","d":"0","f":{"text":"$0$","at":"high"}},{"x":"$+\\infty$","f":{"text":"$-\\infty$","at":"low"}}],"signs":["+","-"]}. "at" là vị trí cao/thấp (high, mid, low) và phải khớp dấu. Bảng có khoảng không xác định thì dùng ảnh.`
  - Bảng "Cú pháp LaTeX": thêm `\tkzTabInit`, `\tkzTabLine`, `\tkzTabVar` → Bảng biến thiên; `tabular` có mũi tên → Bảng biến thiên hoặc ảnh, xem lại.

- [ ] **Step 5: Chạy** – `pnpm --filter ./tools/ttc-cli test`, `pnpm --filter @ttc/web exec vitest run test/Guide.test.tsx test/downloads.test.ts`, `pnpm typecheck` → PASS. Commit: `feat(cli): convert variation tables from tkz-tab and tabular`.

---

### Task 3: Bảng phiên bản và đọc theo bản ghim

**Files:**
- Create: `apps/api/src/exams/revisions.ts`, `apps/api/drizzle/*_r5_question_revisions.sql`, `apps/api/test/revisions.test.ts`, `apps/api/test/schema-r5.test.ts`
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/attempts/{view,finalize,result,ops,regrade}.ts`, `apps/api/src/routes/attempts.ts` (`/check`), `apps/api/src/essays/review.ts` (`essayReview`), `apps/api/src/grading/run.ts` (`buildGradeInput`)

**Interfaces:**
- Produces (cột):

```ts
exams.revision: integer not null default 1
attempts.examRevision ("exam_revision"): integer not null default 1
questionRevisions ("question_revisions"): {
  questionId uuid → questions.id on delete cascade,
  lastRevision integer,           // phiên bản đề cuối cùng còn dùng nội dung này
  content jsonb not null, choices jsonb, statements jsonb, answer jsonb, accept jsonb, solution jsonb,
  replacedAt timestamptz not null, replacedBy uuid → users.id,
  primary key (questionId, lastRevision), check question_revisions_last_check (last_revision >= 1)
}
```

- Produces (hàm):

```ts
// revisions.ts
export async function overlayRevisions(db: Db, rows: QuestionRow[], revision: number): Promise<QuestionRow[]>;
// view.ts – tham số revision BẮT BUỘC để trình biên dịch chỉ ra mọi chỗ gọi
export async function loadExamQuestions(db: Db, examId: string, revision: number): Promise<...như cũ>;
// regrade.ts
export async function regradeQuestion(db: Db, examId: string, number: number): Promise<{ regraded: number; skipped: number }>;
```

Quy tắc đọc: với attempt ghim `R`, câu dùng dòng `question_revisions` có `last_revision` nhỏ nhất `>= R`; không có thì dùng `questions`. Chỉ 6 cột nội dung bị thay; `tags`, `level`, `points`, `rubric`, `videoUrl`, `number`, `type`, nhóm luôn lấy từ `questions`.

- [ ] **Step 1: Test migration trên DB có dữ liệu** (`schema-r5.test.ts`, chép khung `schema-r3.test.ts`: chạy các file `<` file `r5_question_revisions`, chèn dữ liệu, rồi chạy file mới)

```ts
expect((await client.query("select revision from exams")).rows).toEqual([{ revision: 1 }]);
expect((await client.query("select status, score, exam_revision from attempts")).rows).toEqual([{ status: "submitted", score: "1", exam_revision: 1 }]);
expect((await client.query("select count(*)::int as n from question_revisions")).rows).toEqual([{ n: 0 }]);
```

- [ ] **Step 2: Test đọc theo bản ghim** (`revisions.test.ts`; `publish`, `student`, `assign`, `take` chép từ `scores.test.ts`). Hàm phụ `replaceQ1(examId, set)`: chép câu 1 vào `questionRevisions` với `lastRevision` = `exams.revision`, sửa `questions`, tăng `exams.revision`.

```ts
const old = [{ type: "text", text: "Tính $1+1$" }];
it("finished and running attempts keep the question and key they started with", async () => {
  // done: đã nộp chọn B (đúng); running: đang làm; cả hai ở revision 1
  await replaceQ1(examId, { content: [{ type: "text", text: "Đề mới" }], answer: "C", choices: ["9", "8", "7", "6"].map((v) => [{ type: "text", text: v }]) });
  const res = await j(await h.req("GET", `/attempts/${done}/result`, { cookie: s1.cookie }));
  expect(res.attempt.score).toBe(1);
  expect(res.questions.find((q: any) => q.number === 1)).toMatchObject({ content: old, answer: "B", correct: true });
  const view = await j(await h.req("GET", `/attempts/${running}`, { cookie: s2.cookie }));
  const q1 = view.items.find((i: any) => i.number === 1);
  expect(q1.content).toEqual(old);
  expect(q1.choices.map((c: any) => c.content[0].text)).toEqual(["$1$", "$2$", "$3$", "$4$"]);
  await h.req("PUT", `/attempts/${running}/answers`, { cookie: s2.cookie, body: { answers: [{ number: 1, response: { choice: "B" } }] } });
  expect((await j(await h.req("POST", `/attempts/${running}/submit`, { cookie: s2.cookie }))).score).toBe(1);
});
it("a new attempt uses the new version", async () => { /* bắt đầu sau replaceQ1: content "Đề mới"; chọn C → score 1; attempts.examRevision = 2 */ });
it("three versions resolve to the right one", async () => { /* attempt ở revision 1, 2, 3 đọc đúng nội dung v1, v2, v3 */ });
it("practice /check reveals the pinned key", async () => { /* mode practice, bắt đầu, replaceQ1, check choice B → { correct: true, answer: "B" } */ });
it("regradeQuestion grades every attempt with its own pinned key", async () => {
  // done chọn B (rev 1), sau đó replaceQ1 answer C
  expect(await regradeQuestion(h.db, examId, 1)).toEqual({ regraded: 0, skipped: 1 });
});
```

Viết đủ thân ba test tóm tắt theo đúng giá trị ghi trong chú thích. Thêm vào `essay-review.test.ts`: sau khi thay `content` câu 2 bằng bản mới, `GET /teacher/essays/:attempt/2` và `buildGradeInput` vẫn trả đề bài cũ.

- [ ] **Step 3: Chạy** – `pnpm --filter @ttc/api exec vitest run test/schema-r5.test.ts test/revisions.test.ts` → FAIL.

- [ ] **Step 4: Cài đặt**
  - Sửa `schema.ts`, rồi `pnpm --filter @ttc/api db:generate --name r5_question_revisions`. File SQL chỉ được có `CREATE TABLE`, `ADD COLUMN ... DEFAULT 1 NOT NULL` và khoá ngoại.
  - `overlayRevisions`: một truy vấn `inArray(questionId)` + `gte(lastRevision, revision)`, sắp tăng, lấy dòng đầu mỗi câu. `rows` rỗng thì không truy vấn.
  - `createAttempt` đọc `exams.revision` **trước** khi đọc câu hỏi và ghi `examRevision`. (Đề bị sửa ngay sau đó thì attempt vẫn đọc đúng bản cũ qua lịch sử.)
  - `finalizeAttempt`, `buildAttemptView`, `buildResult`, `/check` truyền `a.examRevision`. `essayReview` và `buildGradeInput` thêm `attempts.examRevision` vào select rồi `overlayRevisions(db, [r.q], rev)`.
  - `regradeQuestion`: lấy thêm `attempts.examRevision`, nạp các bản cũ của câu một lần, chấm mỗi bài theo khoá của bản ghim. `skipped` = số bài `submitted`/`awaiting_review` có `answer`/`accept` bản ghim khác bản hiện tại (so bằng `sameJson`, Task 4 cũng dùng: `export function sameJson(a: unknown, b: unknown): boolean` trong `util.ts`, không phụ thuộc thứ tự khoá, `null` bằng `undefined`). Cập nhật chỗ gọi ở `routes/exams.ts` cho khớp kiểu, vẫn trả `regraded` là số.

- [ ] **Step 5: Chạy** – `pnpm --filter @ttc/api test`, `pnpm typecheck` → PASS. Commit: `feat(api): pin attempts to question revisions`.

---

### Task 4: Sửa câu có phiên bản, kiểm trước, chọn chấm lại

**Files:**
- Create: `packages/core/src/question-checks.ts`, `packages/core/test/question-checks.test.ts`
- Modify: `apps/api/src/routes/exams.ts` (PATCH câu, `/import`), `apps/api/src/exams/revisions.ts`, `packages/core/src/api-types.ts`
- Test: `apps/api/test/revisions.test.ts`; sửa `scores.test.ts`, `e2e-p2.test.ts`, `essay-review.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces:

```ts
// core
export function contentWarnings(q: QuestionInput): Issue[];
export type QuestionEditResult = {
  question: QuestionInput; regraded: number; skipped: number;
  warnings: Issue[]; impact: { attempts: number; inProgress: number; newRevision: boolean };
};
export type QuestionRevision = { lastRevision: number; replacedAt: string; replacedBy: string | null; attempts: number; question: QuestionInput };
```

- `PATCH /exams/:id/questions/:number[?dryRun=true]`, body thêm khoá tuỳ chọn `regrade: boolean` → `QuestionEditResult`.
- `409 { error: "regrade_choice_required", attempts }` khi đổi `answer`/`accept`, đề có attempt, thiếu `regrade`, không phải dry run.
- `GET /exams/:id/questions/:number/revisions` (giáo viên) → `{ items: QuestionRevision[] }`, mới nhất trước. `attempts` = số attempt ghim vào bản đó.
- `POST /exams/import?replace=true` trên đề đã có attempt → `409 { error: "exam_has_attempts", examId }`.

Quy tắc trong một transaction (khoá `exams` rồi `questions`, đều `for update`):

| Thay đổi (so bằng `sameJson`, gửi lại giá trị cũ không tính) | Kết quả |
|---|---|
| `content`, `choices`, `statements` đổi | Chụp bản cũ, `revision + 1` |
| `answer`/`accept` đổi, `regrade: false` | Chụp bản cũ, `revision + 1`, không chấm lại |
| `answer`/`accept` đổi, `regrade: true` | Ghi đáp án mới vào câu và vào mọi bản cũ có `choices` và `statements` giống bản mới, rồi `regradeQuestion` |
| `answer`/`accept` đổi, chưa có attempt | Như `regrade: false` |
| Chỉ `solution`, `videoUrl`, `tags`, `level`, `rubric` | Sửa tại chỗ, không tạo bản |

Chỉ chụp khi đề `published` hoặc đã có attempt; đề nháp chưa ai làm thì sửa tại chỗ. Lời giải thêm sau vì vậy vẫn tới học sinh đã làm; bản đã bị thay thì giữ lời giải của bản đó.

- [ ] **Step 1: Test hỏng**

```ts
// question-checks.test.ts
it("warns about an arrow table and a figure without alt text", () => {
  const q = { number: 1, type: "short_answer", answer: "1", content: [
    { type: "table", rows: [[{ text: "$y$" }, { text: "$\\nearrow$" }]] }, { type: "image", src: "asset:x" }] } as QuestionInput;
  expect(contentWarnings(q)).toEqual([
    { path: "content[0]", message: "Bảng có mũi tên nhưng là bảng lưới: nên đổi sang bảng biến thiên hoặc ảnh." },
    { path: "content[1]", message: "Hình chưa có mô tả." }]);
});
```

```ts
// revisions.test.ts
const patch = (examId: string, body: unknown, qs = "") => h.req("PATCH", `/exams/${examId}/questions/1${qs}`, { cookie: T.cookie, body });
it("replacing a table by an image creates a version; the finished attempt still shows the table", async () => {
  // câu 1 nhập với content [table]; done đã nộp
  const r = await j(await patch(examId, { content: [{ type: "image", src: `asset:${imageId}`, alt: "BBT" }] }));
  expect(r).toMatchObject({ regraded: 0, skipped: 0, impact: { attempts: 1, inProgress: 0, newRevision: true } });
  const res = await j(await h.req("GET", `/attempts/${done}/result`, { cookie: s1.cookie }));
  expect(res.questions.find((q: any) => q.number === 1).content[0].type).toBe("table");
  const revs = await j(await h.req("GET", `/exams/${examId}/questions/1/revisions`, { cookie: T.cookie }));
  expect(revs.items).toHaveLength(1);
  expect(revs.items[0]).toMatchObject({ lastRevision: 1, attempts: 1, question: { answer: "B", content: [{ type: "table" }] } });
});
it("dryRun validates, reports impact and writes nothing", async () => {
  const before = await j(await h.req("GET", `/exams/${examId}`, { cookie: T.cookie }));
  expect(await j(await patch(examId, { answer: "C" }, "?dryRun=true"))).toMatchObject({ question: { answer: "C" }, impact: { attempts: 1, newRevision: true } });
  expect((await patch(examId, { content: [] }, "?dryRun=true")).status).toBe(400);
  expect(await j(await h.req("GET", `/exams/${examId}`, { cookie: T.cookie }))).toEqual(before);
});
it("a key change needs an explicit choice", async () => {
  const r = await patch(examId, { answer: "C" });
  expect(r.status).toBe(409);
  expect(await j(r)).toEqual({ error: "regrade_choice_required", attempts: 1 });
  expect((await patch(examId, { answer: "C", regrade: "yes" })).status).toBe(400);
  expect(await j(await patch(examId, { answer: "C", regrade: false }))).toMatchObject({ regraded: 0, impact: { newRevision: true } });
  expect(await scoreOf(done)).toBe(1); // chọn B, giữ đáp án cũ
});
it("regrade: true corrects old versions with the same options and skips those with other options", async () => {
  // a1 nộp B ở v1; đổi content (v2); a2 nộp B ở v2; đổi choices (v3); a3 nộp B ở v3
  expect(await j(await patch(examId, { answer: "C", regrade: true }))).toMatchObject({ regraded: 1, skipped: 2 });
  expect([await scoreOf(a1), await scoreOf(a2), await scoreOf(a3)]).toEqual([1, 1, 0]);
});
it("a solution added later reaches students who already finished", async () => { /* PATCH { solution } → newRevision false; result của done có solution mới */ });
it("sending unchanged content creates no version", async () => { /* PATCH lại đúng content → newRevision false, revisions rỗng */ });
it("two parallel content edits of different questions both get a version", async () => {
  // Promise.all PATCH câu 1 và câu 2 → 200, 200; exams.revision = 3; attempt cũ thấy cả hai câu bản đầu
});
it("replace import is refused once a library attempt exists", async () => {
  // đề trong thư viện có 1 attempt đã nộp, unpublish → 200, import?replace=true → 409 exam_has_attempts, kết quả cũ vẫn mở được
});
it("revisions: 403 for a student, 404 for an unknown question", async () => {});
```

Viết đủ thân các test tóm tắt theo chú thích. Test cũ: thêm `regrade: true` vào các PATCH đổi `answer` khi đã có bài ở `scores.test.ts`, `e2e-p2.test.ts:165`, `essay-review.test.ts:97`. Test `content edit on an exam with attempts` đổi kỳ vọng: bài đã nộp và đang làm giữ nội dung **cũ**.

- [ ] **Step 2: Chạy** – `pnpm --filter @ttc/core exec vitest run test/question-checks.test.ts` và `pnpm --filter @ttc/api exec vitest run test/revisions.test.ts` → FAIL.

- [ ] **Step 3: Cài đặt**
  - `regrade` không thuộc `EDITABLE`: tách ra trước khi kiểm khoá lạ, không phải boolean thì `400 invalid_body`.
  - Dry run chạy cùng đường kiểm, dừng trước mọi lệnh ghi.
  - `warnings` = `contentWarnings(q)` cộng `{ path, message: "Ảnh gần như trống (dưới 200 byte)." }` cho asset có `bytes < 200`.
  - `/import`: kiểm attempt trong transaction, trước khi xoá câu hỏi.

- [ ] **Step 4: Chạy** – `pnpm --filter @ttc/core test`, `pnpm --filter @ttc/api test`, `pnpm typecheck` → PASS. Commit: `feat(api): versioned question edits with dry run and explicit regrade`.

---

### Task 5: Tài liệu mở cho nhiều lớp (API)

**Files:**
- Create: `apps/api/src/documents/classes.ts`, `apps/api/drizzle/*_r5_document_classes.sql`, `apps/api/test/document-classes.test.ts`
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/documents/{access,upload,view}.ts`, `apps/api/src/routes/{documents,me}.ts`, `packages/core/src/api-types.ts`
- Test: sửa `documents.test.ts`, `schema-p4.test.ts`, `library-fixture.ts`, `library-student.test.ts`, `e2e-p4.test.ts`, `schema-r5.test.ts`

**Interfaces:**
- Produces:

```ts
documentClasses ("document_classes"): { documentId → documents.id cascade, classId → classes.id cascade, createdAt; pk (documentId, classId); index (classId) }
// documents.classId giữ lại nhưng không đọc nữa; bỏ check documents_visibility_class_check
export const DOC_CLASSES_MAX = 50;
export async function resolveClassIds(db: Db, teacherId: string, visibility: DocVisibility, raw: unknown): Promise<string[] | undefined>; // thay resolveClassId; undefined = không hợp lệ
export async function setDocumentClasses(tx: Db, documentId: string, classIds: string[]): Promise<void>;
export async function classesOf(db: Db, documentIds: string[]): Promise<Map<string, { id: string; name: string }[]>>; // theo tên
// TeacherDocument: bỏ classId, className; thêm
classes: { id: string; name: string }[];
```

- `POST /documents/pdf?...&classIds=<uuid>,<uuid>`; `POST /documents/video` và `PATCH /documents/:id` nhận `classIds: string[]`. `classId` đơn vẫn được nhận như danh sách một phần tử (tab cũ còn mở sau khi deploy); có `classIds` thì bỏ qua `classId`.
- `visibility = "class"` cần 1 đến 50 lớp, đều của giáo viên; mức khác mà gửi lớp → 400. PATCH không gửi lớp thì giữ nguyên.

- [ ] **Step 1: Test hỏng**

`schema-r5.test.ts`: DB trước migration có `documents` (class → lớp L1; students → null). Sau migration, `document_classes` có đúng một dòng (tài liệu class, L1).

```ts
// document-classes.test.ts – dữ liệu từ seedLibrary(h.db, h.blobs)
const open = (id: string, u: string) => h.req("GET", `/documents/${id}/file`, { cookie: cookies[u] });
it("one file, two classes: both read it, nobody else does", async () => {
  // PATCH fx.dA1 { visibility: "class", classIds: [fx.c11, fx.c12] } → classes có 2 lớp; số blob không đổi
  for (const [u, status] of [["s11", 200], ["s12", 200], ["sHsa", 404], ["sNull", 404], ["sT2", 404]] as const) expect((await open(fx.dA1, u)).status, u).toBe(status);
  expect((await h.req("GET", `/documents/${fx.dA1}/file`)).status).toBe(404);                     // ẩn danh
  expect((await h.req("GET", `/documents/${fx.dA1}/file`, { cookie: teacher2 })).status).toBe(404); // giáo viên khác
});
it("s10 still reads it through the library node opened for class 10", async () => { expect((await open(fx.dA1, "s10")).status).toBe(200); });
it("direct access does not open the tree or search", async () => {
  // s11: cây không có A1; /me/library/nodes/A1 → 404; /me/library/items/<items.dA1> → 404; tìm "vecto" không có hit itemId = items.dA1
});
it("an HSA document stays with the HSA class until the teacher adds another", async () => {
  // tài liệu D đặt ở mục H, classIds [cHsa]: sHsa 200; s12, s10 → 404 ở file, không có trong /me/documents, tree, search
});
it("a student sees only their own class name", async () => {
  // /me/documents của s11: audience "Lớp L11"; JSON không chứa "L12"
});
it("removing a class revokes it at once; switching to students clears the list", async () => {});
it("pending and rejected members of an added class get 404", async () => {});
it("rejects another teacher's class, duplicates collapse, empty and 51 are 400", async () => {
  // [c10, cT2] → 400 và danh sách cũ còn nguyên; [c10, c10] → 1 lớp; [] → 400; 51 uuid → 400
});
it("GET /documents?classId=c12 lists a document shared by c11 and c12 once", async () => {});
```

Viết đủ thân theo chú thích. Test cũ: đổi `classId`/`className` trong kỳ vọng thành `classes: [{ id, name }]`; `library-fixture.ts` và `library-student.test.ts` chèn/xoá `document_classes` thay vì `classId`; bỏ hai kỳ vọng `documents_visibility_class_check` ở `schema-p4.test.ts` (dòng 86–87) và đổi test xoá lớp thành cascade dòng nối. Giữ nguyên các request gửi `classId` đơn: chúng kiểm luôn tính tương thích.

- [ ] **Step 2: Chạy** – `pnpm --filter @ttc/api exec vitest run test/document-classes.test.ts test/schema-r5.test.ts` → FAIL.

- [ ] **Step 3: Cài đặt**
  - `db:generate --name r5_document_classes`, rồi thêm cuối file SQL: `INSERT INTO document_classes (document_id, class_id) SELECT id, class_id FROM documents WHERE visibility = 'class' AND class_id IS NOT NULL ON CONFLICT DO NOTHING;`
  - `studentDocumentsWhere`: nhánh `class` thành `exists (document_classes dc join class_members cm on cm.class_id = dc.class_id ...)`, cùng điều kiện `active`. `canReadDocument` giữ chữ ký.
  - Ghi tài liệu và lớp trong một transaction; lỗi thì xoá blob như hiện nay. Mọi lần ghi đặt `documents.classId = null`.
  - `/me/documents`: cột `className` là tên lớp đầu tiên (theo tên) mà chính học sinh là thành viên `active`; viết tay `documents.id` trong subquery vì Drizzle bỏ tiền tố bảng.

- [ ] **Step 4: Chạy** – `pnpm --filter @ttc/api test` → PASS. `apps/web` hỏng kiểu ở `Documents.tsx`/`DocumentDialog.tsx`: sửa tối thiểu (đọc `classes[0]`), Task 9 làm giao diện. `pnpm typecheck` xanh. Commit: `feat(api): share one document with several classes`.

---

### Task 6: Vẽ bảng biến thiên trên web

**Files:**
- Create: `apps/web/src/lib/variation-layout.ts`, `apps/web/src/components/VariationTable.tsx`, `apps/web/test/variation.test.tsx`
- Modify: `apps/web/src/components/RichContent.tsx`

**Interfaces:**
- Consumes: `VariationBlock`, `variationArrows`, `variationLabels`, `variationText`.
- Produces:

```ts
export type VariationLayout = {
  width: number; height: number;
  cols: { x: number; w: number }[];                       // tâm và bề rộng cột điểm
  values: { x: number; y: number; text: string }[];
  arrows: { x1: number; y1: number; x2: number; y2: number }[];
  bars: { x: number; row: "d" | "f" }[];                  // hai vạch
};
export function layoutVariation(b: VariationBlock): VariationLayout;
export function VariationTable(p: { block: VariationBlock }): JSX.Element;
```

Hằng số (px): cột nhãn 52; khoảng giữa hai điểm 36; hàng x 36, hàng f′ 36, hàng f 120; trong hàng f: high 20, mid 60, low 100. Bề rộng chữ = `max(40, 8 * n + 12)`, `n` là số ký tự sau khi bỏ `$ { } ^ _` và khoảng trắng, mỗi lệnh `\abc` tính 1. Cột điểm rộng bằng chữ rộng nhất trong cột; cột có `left`/`right` = tổng hai bề rộng + 8. Mũi tên nối mép phải cột đầu với mép trái cột cuối.

- [ ] **Step 1: Test hỏng** (`cubic`, `hyperbola` như Task 1)

```tsx
it("places values high/low and draws arrows in the right direction", () => {
  const l = layoutVariation(cubic);
  expect(l.values.map((v) => v.y)).toEqual([172, 92, 172, 92]);
  expect(l.arrows).toEqual([
    { x1: 92, y1: 172, x2: 128, y2: 92 }, { x1: 168, y1: 92, x2: 204, y2: 172 }, { x1: 244, y1: 172, x2: 280, y2: 92 }]);
});
it("a four-point table is 320 px wide, so it fits a 360 px phone without shrinking", () => {
  expect(layoutVariation(cubic)).toMatchObject({ width: 320, height: 192 });
});
it("draws double bars and both one-sided limits at a discontinuity", () => {
  const l = layoutVariation(hyperbola);
  expect(l.bars.map((b) => b.row)).toEqual(["d", "f"]);
  expect(l.values).toHaveLength(4);
});
it("renders math, keeps minus signs and has a text alternative", () => {
  const { container } = render(<RichContent blocks={[cubic]} />);
  expect(screen.getByRole("img", { name: variationText(cubic) })).toBeInTheDocument();
  expect(container.querySelectorAll("line[data-arrow]")).toHaveLength(3);
  expect(container.querySelector(".katex-error")).toBeNull();
  expect(container.querySelector("table")).toBeNull();
  expect(container.textContent).toContain("−4");
});
it("ordinary tables render exactly as before", () => { /* bảng thống kê: có <table>, không có line[data-arrow] */ });
```

- [ ] **Step 2: Chạy** – `pnpm --filter @ttc/web exec vitest run test/variation.test.tsx` → FAIL.
- [ ] **Step 3: Cài đặt** – một `div role="img"` rộng cố định trong `TableScroll`; SVG tuyệt đối cho viền, vạch, mũi tên (`marker` với `id` từ `useId`); chữ là `RichText inline` định vị tuyệt đối, `aria-hidden`. Màu `currentColor`. Không co chữ khi màn hẹp; bảng dài thì cuộn ngang trong khung.
- [ ] **Step 4: Chạy** – test trên, `RichContent.test.tsx`, `table-scroll.test.tsx` → PASS. Mở bằng trình duyệt ở 360 px với `TTC_LOCAL_DIR` riêng, một đề có `cubic` và `hyperbola`: chữ không đè mũi tên, trang không cuộn ngang. Commit: `feat(web): render variation tables`.

---

### Task 7: Soạn hình, bảng, bảng biến thiên trong "Sửa câu"

**Files:**
- Create: `apps/web/src/components/teacher/BlocksField.tsx`, `apps/web/src/components/teacher/VariationForm.tsx`, `apps/web/src/lib/assets.ts`, `apps/web/test/BlocksField.test.tsx`
- Modify: `apps/web/src/components/teacher/QuestionEditor.tsx` (chuyển `BlocksField` ra), `docs/design/GvXemTruoc.dc.html`

**Interfaces:**
- Consumes: `variationFromTable`, `VariationBlockSchema`, `PUT /assets`.
- Produces:

```ts
export function BlocksField(p: { label: string; blocks: Block[]; onChange: (b: Block[]) => void; rows?: number }): JSX.Element;
export function VariationForm(p: { name: string; block: VariationBlock; onChange: (b: VariationBlock) => void }): JSX.Element;
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";
export async function uploadImage(file: File): Promise<string>; // "asset:<uuid>"; sai loại hoặc > 15 MB thì throw LocalError tiếng Việt, không gọi API
export class LocalError extends Error {} // chuyển từ DocumentDialog.tsx sang đây, DocumentDialog import lại
```

- [ ] **Step 1: Cập nhật thiết kế** – thêm vào `GvXemTruoc.dc.html` thanh công cụ khối và form bảng biến thiên.
- [ ] **Step 2: Test hỏng** (render `BlocksField` với state bọc ngoài, `mockApi({ "PUT /assets": { status: 201, json: { id: A1, url: "" } } })`)

```tsx
it("replaces a table by an uploaded image in the same position", async () => {
  // blocks [text, table, text]; "Thay bằng ảnh – Đề bài (bảng 1)" + chọn file png
  await waitFor(() => expect(last()).toEqual([textA, { type: "image", src: `asset:${A1}` }, textB]));
});
it("adds, describes, resizes and removes a figure", async () => {
  // "Thêm hình vào Đề bài" → khối ảnh ở cuối; ô "Mô tả hình" → alt; "Độ rộng (%)" 50 → widthPct 50, để trống → không có widthPct; "Xoá hình" → khối biến mất
});
it("moves a block up and down", () => { /* "Đưa lên" / "Đưa xuống"; nút ở đầu/cuối bị disabled */ });
it("converts an arrow table into a variation table", () => { /* bảng flat (Task 1) có nút "Đổi sang bảng biến thiên" → khối variation; bảng thống kê không có nút */ });
it("edits a variation table and shows the contradiction", () => {
  // đổi dấu khoảng 1 thành "-" → alert "Dấu và chiều mũi tên không khớp ở khoảng 1"
});
it("adding a point keeps signs in step", () => { /* "Thêm điểm" → points 5, signs 4 */ });
it("rejects a PDF or a 16 MB image without calling the API", async () => { expect(api.to("PUT", "/assets")).toHaveLength(0); });
it("a failed upload keeps the table", async () => { /* 507 storage_full → thông báo, blocks không đổi */ });
```

- [ ] **Step 3: Chạy** – `pnpm --filter @ttc/web exec vitest run test/BlocksField.test.tsx` → FAIL.
- [ ] **Step 4: Cài đặt** – mỗi khối không phải chữ có hàng nút: Đưa lên, Đưa xuống, Xoá; bảng thêm "Thay bằng ảnh", bảng có mũi tên thêm "Đổi sang bảng biến thiên" (`null` thì báo "Không đọc được bảng này, hãy thay bằng ảnh"). Dưới ô: "Thêm đoạn chữ", "Thêm hình", "Thêm bảng biến thiên" (mẫu 3 điểm, dấu `+`, `-`). `VariationForm` chọn vị trí bằng `Cao/Giữa/Thấp`, có ô "Gián đoạn" để nhập hai giới hạn. Bấm Lưu khi khối `variation` không hợp lệ thì chặn như ô trống. Không cho Lưu khi đang tải ảnh.
- [ ] **Step 5: Chạy** – test trên và `ExamPreview.test.tsx` → PASS. Commit: `feat(web): edit figures and variation tables in questions`.

---

### Task 8: Kiểm tra trước khi xuất bản, chọn chấm lại, lịch sử

**Files:**
- Create: `apps/web/src/components/teacher/PublishCheck.tsx`, `apps/web/src/components/teacher/RevisionHistory.tsx`
- Modify: `apps/web/src/components/teacher/QuestionEditor.tsx`, `apps/web/src/pages/teacher/ExamPreview.tsx`, `apps/web/src/lib/teacher-errors.ts`, `docs/design/GvXemTruoc.dc.html`, `apps/web/src/content/huong-dan-nhap-de.md` (mục "Sửa trên web")
- Test: `apps/web/test/ExamPreview.test.tsx`

**Interfaces:**
- Consumes: `QuestionEditResult`, `QuestionRevision`, `PATCH ...?dryRun=true`, `409 regrade_choice_required` (Task 4).
- Produces:

```ts
export function PublishCheck(p: {
  before: QuestionInput; group?: Block[]; result: QuestionEditResult; keyChanged: boolean;
  pending: boolean; error: string | null; onBack: () => void; onPublish: (regrade?: boolean) => void;
}): JSX.Element;
export function RevisionHistory(p: { examId: string; number: number; onClose: () => void }): JSX.Element;
```

- [ ] **Step 1: Test hỏng** (trong `describe("ExamPreview: sửa câu")`; mock PATCH trả theo `req.search`)

```tsx
it("a published exam is checked first, then published", async () => {
  // sửa đề bài, bấm "Kiểm tra trước khi xuất bản" → PATCH ?dryRun=true; hộp hiện "Đang dùng" và "Bản sửa",
  // "3 bài đã làm hoặc đang làm giữ nguyên câu và đáp án cũ." (impact.attempts = 3) và cảnh báo từ máy chủ
  // bấm "Xuất bản bản sửa" → PATCH không có dryRun, body không có regrade
});
it("a key change asks: chỉ áp dụng cho bài làm mới, or chấm lại", async () => {
  // keyChanged và attempts 3: nút xuất bản disabled tới khi chọn; "Chấm lại bài cũ" → body.regrade === true
  // trả { regraded: 2, skipped: 1 } → "Đã chấm lại 2 bài. 1 bài thuộc phiên bản có phương án khác nên giữ nguyên."
});
it("the quick answer edit shows the same choice on 409 regrade_choice_required", async () => {});
it("warns when a formula does not render", async () => { /* "$\\khongco{1}$" → "Có công thức không hiển thị được" */ });
it("a draft saves directly as before", async () => { /* không có request dryRun */ });
it("history lists old versions with date and attempt count, and opens one read-only", async () => {
  // "Lịch sử câu 3" → "Dùng đến 27/12/2026 · 4 bài"; mở ra thấy nội dung cũ, không có nút sửa
});
```

Sửa test cũ: `asks to confirm option edits on a published exam` và `does not ask when a published exam's stem changes` bỏ phần đề đã xuất bản (bản ghim thay cho cảnh báo thứ tự); `warns on a published exam...` kỳ vọng câu mới: `Đề đã xuất bản: bản sửa chỉ áp dụng cho lượt làm mới. Bài đã làm và đang làm giữ câu cũ.`

- [ ] **Step 2: Chạy** – `pnpm --filter @ttc/web exec vitest run test/ExamPreview.test.tsx` → FAIL.
- [ ] **Step 3: Cài đặt** – thông báo mới trong `teacher-errors.ts`: `regrade_choice_required` → "Đề đã có bài làm: hãy chọn có chấm lại bài cũ hay không."; `exam_has_attempts` → "Đề đã có học sinh làm nên không nhập đè được. Hãy sửa từng câu hoặc dùng mã đề khác." Công thức lỗi: đếm `.katex-error` trong bản xem trước. Hướng dẫn: thay đoạn "Đoạn dẫn chung, link video, thêm bớt câu hoặc hình" bằng "Đoạn dẫn chung, link video, thêm bớt câu", và một câu về phiên bản.
- [ ] **Step 4: Chạy** – `pnpm --filter @ttc/web test`, `pnpm typecheck` → PASS. Commit: `feat(web): check, publish and review question versions`.

---

### Task 9: Chọn nhiều lớp cho tài liệu

**Files:**
- Modify: `apps/web/src/components/teacher/DocumentDialog.tsx`, `apps/web/src/pages/teacher/Documents.tsx`, `docs/design/GvTaiLieu.dc.html`, `docs/progress.md`, `docs/runbook.md`
- Test: `apps/web/test/Documents.test.tsx`

**Interfaces:**
- Consumes: `TeacherDocument.classes`, `classIds` (Task 5), `GRADE_LABELS`.

- [ ] **Step 1: Test hỏng** – đổi hàm `doc()` sang `classes: [{ id: "c1", name: "HSA K25" }]`, thêm lớp `c2` "12A1" vào mock.

```tsx
it("shares one PDF with two classes", async () => {
  // Sửa d1: "Theo lớp" đang chọn, "Lớp HSA K25" đã tick; tick "Lớp 12A1"; Lưu
  expect(api.to("PATCH", "/documents/d1")[0]!.body).toMatchObject({ visibility: "class", classIds: ["c1", "c2"] });
});
it("cannot save with no class ticked", async () => { /* bỏ tick hết → Lưu disabled, "Chọn ít nhất một lớp" */ });
it("Mọi học sinh sends no classes", async () => { /* body không có classIds */ });
it("lists the classes in the table, shortened after two", async () => { /* "Lớp HSA K25, Lớp 12A1 và 1 lớp khác" */ });
it("keeps an archived class that is already attached", async () => { /* lớp không có trong /classes vẫn hiện và được gửi lại */ });
```

Test tải lên cũ: query kết thúc bằng `&visibility=class&classIds=c1&pageCount=2`. Test sửa cũ: `classIds: ["c1"]`.

- [ ] **Step 2: Chạy** – `pnpm --filter @ttc/web exec vitest run test/Documents.test.tsx` → FAIL.
- [ ] **Step 3: Cài đặt** – `fieldset` "Ai xem được" có ba radio: "Theo lớp", "Mọi học sinh", "Công khai (cả khách)"; "Theo lớp" mở danh sách checkbox, mỗi dòng có tên lớp và `GRADE_LABELS[grade]` (hoặc "Chưa chọn khối"), khung cao tối đa 240px và cuộn. Dưới danh sách: "Muốn hiện trong cây thư viện thì xếp tài liệu vào mục rồi mở mục cho lớp."
- [ ] **Step 4: Tài liệu dự án** – `progress.md`: bỏ giới hạn "thêm/xoá hình", ghi các giới hạn mới (đoạn dẫn chung chưa có phiên bản; thống kê từng câu gộp theo chữ A–D của mọi phiên bản). `runbook.md`: hai migration R5, và cảnh báo lùi mã: mã cũ không thấy lớp trong `document_classes` (tài liệu bị ẩn, không bị lộ) và không đọc bản ghim (bài cũ hiện câu mới).
- [ ] **Step 5: Kiểm toàn bộ** – `pnpm test`, `pnpm typecheck`, `pnpm build` → PASS. Commit: `feat(web): pick several classes for a document`.
