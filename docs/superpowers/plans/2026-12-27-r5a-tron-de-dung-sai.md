# Đợt 5a: Trộn đề theo phần, đúng/sai một phần, đăng xuất đầu trang — kế hoạch triển khai

## Nguyên nhân gốc (P1)

1. **Trộn không biết đề có phần.** `buildQuestionOrder` (`apps/api/src/attempts/shuffle.ts`) nhận `{ number, groupKey }`, gom mỗi `question_groups` thành một đơn vị rồi Fisher–Yates **toàn bộ** đơn vị của đề. Câu lẻ là một đơn vị, nên 12 trắc nghiệm, 4 cụm đúng/sai, 6 trả lời ngắn bị trộn chung. Cụm a–d không vỡ vì đó là một câu `true_false`.
2. **Dữ liệu không có khái niệm phần.** `ttc-exam/v1`, bảng `exams`, `questions` đều không có `section`/`part`; chỉ có `number` và `type`. `createAttempt` (`ops.ts`) đã đọc `type` nhưng không truyền vào hàm trộn.
3. **Vì sao đề thi thử bị trộn dù thầy không chọn.** `createLibraryAssignment` (`catalog/items.ts`) chép `teacher_settings.default_shuffle` vào **cả** `shuffleQuestions` lẫn `shuffleChoices` khi mục đích là `selftest`; thiếu dòng cài đặt thì mặc định là `true`. Vì vậy phương án A–D cũng bị trộn. Link khách dùng cùng công tắc. Giá trị được chép lúc xếp đề vào thư viện, nên đổi cài đặt sau đó không có tác dụng với đề đã xếp.
4. **Tải lại không phải nguyên nhân.** `attempts.question_order` và `choice_orders` lưu lúc bắt đầu; bài đang làm, kết quả của học sinh và của giáo viên đều dựng bằng `toStudentItems` từ đúng hai cột đó. Đáp án lưu theo `number` và chữ cái gốc. Xem trước của giáo viên xếp theo `number` nên đúng thứ tự.

**Goal:** Thi thử THPTQG luôn đi I → II → III có nhãn, chỉ trộn trong phần, có chế độ giữ thứ tự PDF; cụm đúng/sai 1–3 ý hiện "Đúng một phần – 3/4 ý – 0,50 điểm"; Đăng xuất nằm đầu trang.

**Architecture:**
- Phần được **suy từ loại câu** bằng hàm thuần `examSections` trong core, dùng chung cho hàm trộn, bài làm/kết quả (`StudentItem.section`) và xem trước. Không thêm trường vào định dạng đề, nên đề đã nhập đúng ngay, không nhập lại.
- Đề có phần khi có từ hai loại câu trở lên và mỗi loại nằm trong một khối liên tiếp. Các loại xen kẽ hoặc một cụm chứa nhiều loại câu thì đề không có phần: trộn như cũ, cụm vẫn nguyên.
- Cài đặt giáo viên tách `shuffle` (câu) và `shuffleChoices` (phương án). Lưu cài đặt thì cập nhật luôn các assignment thi thử trong thư viện của thầy; lượt đã bắt đầu giữ thứ tự đã lưu.
- Máy chủ trả `tfCorrect` cho câu đúng/sai và dùng lại `summary.partial` của phần tự luận.

**Tech Stack:** TypeScript, Hono, Drizzle (Neon; test dùng PGlite trong bộ nhớ), React 19, TanStack Query, Tailwind 4, Vitest, pnpm monorepo.

**Spec:** `docs/superpowers/specs/2026-12-27-bo-sung-sau-nghiem-thu.md` (mục 1, 2, 6 và yêu cầu Đăng xuất). Mục 3, 4, 5 không thuộc kế hoạch này.

**Global Constraints:**
- Chữ giao diện tiếng Việt; mã và commit tiếng Anh. Màn hình bám `docs/design/*.dc.html`; Task 5 sửa hai file thiết kế có nút Đăng xuất.
- Không mở `.local/pgdata`. Fixture tự bịa, không dùng đề thật.
- Không đổi thuật toán tính điểm, không chấm lại hay xếp lại bài cũ.
- Một migration duy nhất (Task 2), chạy trước khi triển khai Worker mới.
- Làm theo thứ tự 1 → 5; mỗi task dựa trên mã của task trước.

**Review Focus:**
- Bài cũ đã trộn lẫn phần: giữ nguyên thứ tự đã lưu, `section` không được gắn, không có nhãn sai.
- Cụm dùng chung dữ kiện (HSA) không bị tách, kể cả khi cụm chứa hai loại câu.
- `tfCorrect` không được có trong payload lúc đang làm bài, chỉ trong kết quả.
- `PUT /teacher/settings` chỉ đụng assignment `audience = 'library'`, `mode = 'test'` của chính giáo viên đó.
- Bảng điểm lớp không đổi: bài thư viện bị loại bởi `audience = 'students'`.

---


### Task 1: Trộn trong từng phần, gắn số phần cho câu

**Files:**
- Modify: `apps/api/src/attempts/ops.ts`
- Modify: `apps/api/src/attempts/shuffle.ts`
- Modify: `apps/api/src/attempts/view.ts`
- Modify: `apps/api/test/attempts.test.ts`
- Create: `apps/api/test/thptqg.test.ts`
- Modify: `packages/core/src/api-types.ts`
- Modify: `packages/core/src/index.ts`
- Create: `packages/core/src/sections.ts`
- Create: `packages/core/test/sections.test.ts`

**Interfaces:**
```ts
// packages/core/src/sections.ts
export type SectionQuestion = { number: number; type: string; groupKey: string | null };
export function examSections(qs: readonly SectionQuestion[]): Map<number, number> | null; // số câu -> phần (1 = I)
export function sectionLabel(section: number, type: QuestionType): string;               // "Phần I · Trắc nghiệm"
// packages/core/src/api-types.ts
StudentItem.section?: number;   // có mặt cả ở ResultQuestion
// apps/api/src/attempts/shuffle.ts  (thêm `type`)
export function buildQuestionOrder(qs: { number: number; type: string; groupKey: string | null }[], shuffle: boolean, rand: () => number): number[];
```

- [ ] **Step 1: Viết test (chưa sửa mã nguồn)**

Sửa `apps/api/test/attempts.test.ts`:

```diff
@@ -24,5 +24,5 @@ const FORBIDDEN = ["answer", "accept", "solution", "videoUrl"];
 
 describe("buildQuestionOrder / buildChoiceOrders", () => {
-  const qs = [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, groupKey: n >= 2 && n <= 4 ? "g1" : null }));
+  const qs = [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, type: "mcq", groupKey: n >= 2 && n <= 4 ? "g1" : null }));
 
   it("keeps groups contiguous for 100 seeds", () => {
@@ -37,10 +37,10 @@ describe("buildQuestionOrder / buildChoiceOrders", () => {
   // Đề kiểu HSA: 3 cụm (2, 3, 4 câu) xen câu lẻ, đưa vào không theo thứ tự.
   const hsa = [
-    ...[1, 2].map((n) => ({ number: n, groupKey: "a" })),
-    { number: 3, groupKey: null },
-    ...[4, 5, 6].map((n) => ({ number: n, groupKey: "b" })),
-    { number: 7, groupKey: null },
-    { number: 8, groupKey: null },
-    ...[9, 10, 11, 12].map((n) => ({ number: n, groupKey: "c" })),
+    ...[1, 2].map((n) => ({ number: n, type: "short_answer", groupKey: "a" })),
+    { number: 3, type: "short_answer", groupKey: null },
+    ...[4, 5, 6].map((n) => ({ number: n, type: "short_answer", groupKey: "b" })),
+    { number: 7, type: "short_answer", groupKey: null },
+    { number: 8, type: "short_answer", groupKey: null },
+    ...[9, 10, 11, 12].map((n) => ({ number: n, type: "short_answer", groupKey: "c" })),
   ].reverse();
   const CLUSTERS = { a: [1, 2], b: [4, 5, 6], c: [9, 10, 11, 12] };
@@ -78,4 +78,41 @@ describe("buildQuestionOrder / buildChoiceOrders", () => {
   });
 
+  // THPTQG: 12 trắc nghiệm, 4 đúng/sai, 6 trả lời ngắn; câu 20–22 là một cụm.
+  const typeOf = (n: number) => (n <= 12 ? "mcq" : n <= 16 ? "true_false" : "short_answer");
+  const thptqg = Array.from({ length: 22 }, (_, i) => i + 1).map((n) => ({ number: n, type: typeOf(n), groupKey: n >= 20 ? "g" : null }));
+
+  it("THPTQG: parts stay I, II, III for 500 seeds and each part is shuffled inside", () => {
+    const firsts = [new Set<number>(), new Set<number>(), new Set<number>()];
+    for (let s = 1; s <= 500; s++) {
+      const o = buildQuestionOrder([...thptqg].reverse(), true, seeded(s));
+      const parts = [o.slice(0, 12), o.slice(12, 16), o.slice(16)];
+      expect(parts.map((p) => [...p].sort((a, b) => a - b)), `seed ${s}`).toEqual([
+        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20, 21, 22],
+      ]);
+      const i = o.indexOf(20);
+      expect(o.slice(i, i + 3)).toEqual([20, 21, 22]);
+      parts.forEach((p, k) => firsts[k]!.add(p[0]!));
+    }
+    expect(firsts.map((f) => f.size)).toEqual([12, 4, 4]);
+  });
+
+  it("a cluster mixing question types is never split, even if the exam then has no parts", () => {
+    const mixed = [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, type: n <= 3 ? "mcq" : "short_answer", groupKey: n === 3 || n === 4 ? "g" : null }));
+    for (let s = 1; s <= 200; s++) {
+      const o = buildQuestionOrder(mixed, true, seeded(s));
+      expect(o[o.indexOf(3) + 1], `seed ${s}`).toBe(4);
+    }
+  });
+
+  it("section is set for ordered attempts and left out for old attempts that mixed the parts", () => {
+    const rows = thptqg.map((q) => ({ ...q, content: [], choices: null, statements: null, groupId: q.groupKey })) as unknown as QuestionRow[];
+    const keys = new Map([["g", "g"]]);
+    const ok = toStudentItems(rows, keys, buildQuestionOrder(thptqg, true, seeded(7)), null);
+    expect(ok.map((i) => i.section)).toEqual([...Array(12).fill(1), ...Array(4).fill(2), ...Array(6).fill(3)]);
+    const old = toStudentItems(rows, keys, [17, 16, 21, 8], null);
+    expect(old.map((i) => i.number)).toEqual([17, 16, 21, 8]);
+    expect(old.every((i) => i.section === undefined)).toBe(true);
+  });
+
   it("no shuffle gives natural order", () => {
     expect(buildQuestionOrder([...qs].reverse(), false, seeded(1))).toEqual([1, 2, 3, 4, 5, 6]);
```

Tạo `apps/api/test/thptqg.test.ts`:

```ts
import { beforeAll, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./harness";
import { j } from "./helpers";
import { seedLibrary, type LibraryFx } from "./library-fixture";

const text = (t: string) => [{ type: "text" as const, text: t }];
const TF = [true, false, true, false];

/** Đề tự bịa kiểu THPTQG: 12 trắc nghiệm 0,25đ; 4 cụm đúng/sai 1đ; 6 trả lời ngắn 0,5đ. */
function bundle(code: string) {
  return {
    format: "ttc-exam/v1",
    exam: { title: `Đề ${code}`, code, durationMinutes: 90, scale: 10 },
    groups: [],
    questions: Array.from({ length: 22 }, (_, i) => i + 1).map((number) =>
      number <= 12
        ? { number, type: "mcq", content: text(`TN ${number}`), choices: ["1", "2", "3", "4"].map(text), answer: "B", points: 0.25 }
        : number <= 16
          ? { number, type: "true_false", content: text(`DS ${number}`), statements: ["a", "b", "c", "d"].map(text), answer: TF, points: 1 }
          : { number, type: "short_answer", content: text(`TLN ${number}`), answer: "5", points: 0.5 }),
  };
}
/** Trả lời đúng `k` ý đầu của cụm đúng/sai. */
const tf = (k: number) => ({ tf: TF.map((v, i) => (i < k ? v : !v)) });

let h: Harness;
let fx: LibraryFx;
let teacher: string;
let student: string;
let examId: string;
let itemId: string;

const get = async (path: string, cookie: string) => j(await h.req("GET", path, { cookie }));
async function start() {
  const r = await h.req("POST", `/me/library/items/${itemId}/attempts`, { cookie: student });
  expect(r.status).toBe(201);
  return (await j(r)).attemptId as string;
}
async function finish(id: string, mcq: number, tfs: number[], short: number) {
  const answers = [
    ...Array.from({ length: 12 }, (_, i) => ({ number: i + 1, response: { choice: i < mcq ? "B" : "A" } })),
    ...tfs.map((k, i) => ({ number: 13 + i, response: tf(k) })),
    ...Array.from({ length: 6 }, (_, i) => ({ number: 17 + i, response: { text: i < short ? "5" : "6" } })),
  ];
  expect((await h.req("PUT", `/attempts/${id}/answers`, { cookie: student, body: { answers } })).status).toBe(200);
  return j(await h.req("POST", `/attempts/${id}/submit`, { cookie: student }));
}

beforeAll(async () => {
  h = await createHarness();
  fx = await seedLibrary(h.db, h.blobs);
  teacher = await h.loginWith(fx.teacherUsername, fx.teacherPassword);
  student = await h.loginWith(fx.users.s10.username, fx.users.s10.password);
  examId = (await j(await h.req("POST", "/exams/import", { cookie: teacher, body: bundle("thptqg-1") }))).examId;
  expect((await h.req("POST", `/exams/${examId}/publish`, { cookie: teacher })).status).toBe(200);
  const r = await h.req("POST", "/catalog/items", { cookie: teacher, body: { nodeId: fx.A1, examId, purpose: "selftest" } });
  expect(r.status).toBe(201);
  itemId = (await j(r)).id;
});

describe("THPTQG mock exam from the library", () => {
  it("keeps parts I, II, III; order survives reload, submit and history; scores 5.35", async () => {
    const id = await start();
    const v = await get(`/attempts/${id}`, student);
    const numbers: number[] = v.items.map((i: any) => i.number);
    expect(v.items.map((i: any) => i.section)).toEqual([...Array(12).fill(1), ...Array(4).fill(2), ...Array(6).fill(3)]);
    expect(v.items.map((i: any) => i.type)).toEqual([...Array(12).fill("mcq"), ...Array(4).fill("true_false"), ...Array(6).fill("short_answer")]);
    for (const i of v.items.slice(12, 16)) expect(i.statements.map((s: any) => s[0].text)).toEqual(["a", "b", "c", "d"]);
    expect((await get(`/attempts/${id}`, student)).items).toEqual(v.items);

    expect(await finish(id, 10, [0, 1, 2, 3], 4)).toMatchObject({ score: 5.35, maxScore: 10 });
    for (const cookie of [student, teacher]) {
      const r = await get(`/attempts/${id}/result`, cookie);
      expect(r.questions.map((q: any) => q.number)).toEqual(numbers);
      expect(r.questions.map((q: any) => q.section)).toEqual(v.items.map((i: any) => i.section));
      const sum = (s: number) => r.questions.filter((q: any) => q.section === s).reduce((t: number, q: any) => t + q.points, 0);
      expect(sum(1)).toBeCloseTo(2.5, 6);
      expect(sum(2)).toBeCloseTo(0.85, 6);
      expect(sum(3)).toBeCloseTo(2, 6);
    }
  });

  it("all correct is 10/10 and nothing reaches the class gradebook", async () => {
    expect(await finish(await start(), 12, [4, 4, 4, 4], 6)).toMatchObject({ score: 10, maxScore: 10 });
    expect(await get("/assignments", teacher)).toEqual([]);
    expect(await get(`/classes/${fx.c10}/assignments`, teacher)).toEqual([]);
    const cls = await get(`/classes/${fx.c10}`, teacher);
    const row = cls.members.find((m: any) => m.userId === fx.s10);
    expect([cls.class.avg10, row.avg10, row.submittedCount]).toEqual([null, null, 0]);
    expect((await get(`/students/${fx.s10}/stats`, teacher)).history).toEqual([]);
  });
});
```

Tạo `packages/core/test/sections.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { examSections, sectionLabel, type SectionQuestion } from "../src/index";

const run = (type: string, from: number, to: number, groupKey: string | null = null): SectionQuestion[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ number: from + i, type, groupKey }));

describe("examSections", () => {
  it("THPTQG 12/4/6 gives sections 1, 2, 3 whatever the input order", () => {
    const s = examSections([...run("short_answer", 17, 22), ...run("mcq", 1, 12), ...run("true_false", 13, 16)])!;
    expect([s.get(1), s.get(12), s.get(13), s.get(16), s.get(17), s.get(22)]).toEqual([1, 1, 2, 2, 3, 3]);
    expect(s.size).toBe(22);
  });

  it("no sections: one type, interleaved types, mixed-type group, empty", () => {
    expect(examSections(run("mcq", 1, 5))).toBeNull();
    expect(examSections([...run("mcq", 1, 2), ...run("short_answer", 3, 3), ...run("mcq", 4, 5)])).toBeNull();
    expect(examSections([...run("mcq", 1, 2, "g"), ...run("short_answer", 3, 4, "g")])).toBeNull();
    expect(examSections([])).toBeNull();
  });

  it("labels use Roman numerals", () => {
    expect(sectionLabel(1, "mcq")).toBe("Phần I · Trắc nghiệm");
    expect(sectionLabel(2, "true_false")).toBe("Phần II · Đúng / Sai");
    expect(sectionLabel(3, "short_answer")).toBe("Phần III · Trả lời ngắn");
  });
});
```

- [ ] **Step 2: Chạy, phải đỏ**

```bash
pnpm --filter @ttc/core exec vitest run test/sections.test.ts
pnpm --filter @ttc/api exec vitest run test/attempts.test.ts test/thptqg.test.ts
```
Mong đợi: core báo thiếu `examSections`; api đỏ ở "parts stay I, II, III" (`seed 1`), "section is set…" và "keeps parts I, II, III…" (kéo theo "all correct…" vì lượt trước chưa nộp). Test cụm HSA có sẵn và test cụm nhiều loại câu xanh ngay: chúng khoá hành vi cũ.

- [ ] **Step 3: Sửa mã nguồn**

Sửa `apps/api/src/attempts/ops.ts`:

```diff
@@ -69,5 +69,5 @@ export async function createAttempt(
   const groupKey = new Map(groups.map((g) => [g.id, g.key]));
   const questionOrder = buildQuestionOrder(
-    qs.map((q) => ({ number: q.number, groupKey: q.groupId ? (groupKey.get(q.groupId) ?? null) : null })),
+    qs.map((q) => ({ number: q.number, type: q.type, groupKey: q.groupId ? (groupKey.get(q.groupId) ?? null) : null })),
     asg.shuffleQuestions,
     rand,
```

Sửa `apps/api/src/attempts/shuffle.ts`:

```diff
@@ -1,3 +1,3 @@
-import type { Letter } from "@ttc/core";
+import { examSections, type Letter } from "@ttc/core";
 
 const LETTERS: Letter[] = ["A", "B", "C", "D"];
@@ -22,7 +22,8 @@ function fisherYates<T>(xs: T[], rand: () => number): T[] {
  * Thứ tự câu của một attempt. Mỗi đơn vị là một nhóm (các câu xếp theo `number`) hoặc một câu lẻ;
  * nhóm không bao giờ bị tách. Không trộn thì đơn vị xếp theo `number` nhỏ nhất.
+ * Đề có phần (`examSections`): các phần giữ nguyên thứ tự I, II, III, chỉ trộn đơn vị trong từng phần.
  */
 export function buildQuestionOrder(
-  qs: { number: number; groupKey: string | null }[],
+  qs: { number: number; type: string; groupKey: string | null }[],
   shuffle: boolean,
   rand: () => number,
@@ -43,5 +44,13 @@ export function buildQuestionOrder(
     g.push(q.number);
   }
-  return (shuffle ? fisherYates(units, rand) : units).flat();
+  if (!shuffle) return units.flat();
+  const sections = examSections(qs);
+  if (!sections) return fisherYates(units, rand).flat();
+  const parts = new Map<number, number[][]>();
+  for (const u of units) {
+    const s = sections.get(u[0]!)!;
+    parts.set(s, [...(parts.get(s) ?? []), u]);
+  }
+  return [...parts].sort(([a], [b]) => a - b).flatMap(([, us]) => fisherYates(us, rand)).flat();
 }
 
```

Sửa `apps/api/src/attempts/view.ts`:

```diff
@@ -4,5 +4,5 @@
  * (câu đã kiểm tra ở chế độ ôn tập) mới mang lời giải.
  */
-import type { AnswerResponse, AttemptView, Block, Letter, Reveal1, SavedAnswer, StudentItem } from "@ttc/core";
+import { examSections, type AnswerResponse, type AttemptView, type Block, type Letter, type Reveal1, type SavedAnswer, type StudentItem } from "@ttc/core";
 import { and, asc, eq } from "drizzle-orm";
 import type { Db } from "../db/client";
@@ -53,7 +53,19 @@ export function toStudentItems(
     items.push(item);
   }
+  addSections(qs, groupKeys, items);
   return items;
 }
 
+/** Gắn `section` cho từng câu. Bài cũ đã trộn lẫn các phần thì giữ nguyên thứ tự đã lưu và không gắn nhãn phần. */
+function addSections(qs: QuestionRow[], groupKeys: Map<string, string>, items: StudentItem[]): void {
+  const sections = examSections(
+    qs.map((q) => ({ number: q.number, type: q.type, groupKey: q.groupId ? (groupKeys.get(q.groupId) ?? null) : null })),
+  );
+  if (!sections) return;
+  const seq = items.map((it) => sections.get(it.number)!);
+  if (seq.some((s, i) => i > 0 && s < seq[i - 1]!)) return;
+  items.forEach((it, i) => (it.section = seq[i]!));
+}
+
 /** Lời giải của một câu đã kiểm tra (chỉ dùng cho chế độ ôn tập). */
 export function toReveal(q: QuestionRow, correct: boolean, points: number): Reveal1 {
```

Sửa `packages/core/src/api-types.ts`:

```diff
@@ -13,4 +13,5 @@ export type Me = { id: string; role: "teacher" | "student"; username: string; di
   phone: string | null; mustChangePassword: boolean };
 export type StudentItem = { position: number; number: number; type: "mcq" | "true_false" | "short_answer" | "essay";
+  /** Phần của đề (1 = I), chỉ có khi đề chia phần và thứ tự của bài làm không trộn lẫn các phần. */ section?: number;
   maxPoints?: number; groupKey: string | null; content: Block[]; choices?: { key: Letter; content: Block[] }[]; statements?: Block[][] };
 export type EssayImage = { id: string; url: string };
```

Sửa `packages/core/src/index.ts`:

```diff
@@ -14,2 +14,3 @@ export * from "./documents";
 export * from "./sheet";
 export * from "./catalog";
+export * from "./sections";
```

Tạo `packages/core/src/sections.ts`:

```ts
import type { QuestionType } from "./api-types";

export type SectionQuestion = { number: number; type: string; groupKey: string | null };

/**
 * Phần (I, II, III...) của đề, suy từ loại câu: đề có từ hai loại trở lên và mỗi loại nằm trong đúng một khối
 * liên tiếp theo `number` (THPTQG: 12 trắc nghiệm, 4 đúng/sai, 6 trả lời ngắn). Trả số câu -> phần (từ 1).
 * `null` khi đề không chia phần: chỉ một loại câu, các loại xen kẽ nhau, hoặc một nhóm chứa nhiều loại câu
 * (không được tách nhóm để chia phần).
 */
export function examSections(qs: readonly SectionQuestion[]): Map<number, number> | null {
  const sorted = [...qs].sort((a, b) => a.number - b.number);
  const groupType = new Map<string, string>();
  for (const q of sorted) {
    if (q.groupKey == null) continue;
    if ((groupType.get(q.groupKey) ?? q.type) !== q.type) return null;
    groupType.set(q.groupKey, q.type);
  }
  const sectionOf = new Map<string, number>();
  const out = new Map<number, number>();
  let last: string | null = null;
  for (const q of sorted) {
    if (q.type !== last) {
      if (sectionOf.has(q.type)) return null;
      sectionOf.set(q.type, sectionOf.size + 1);
      last = q.type;
    }
    out.set(q.number, sectionOf.get(q.type)!);
  }
  return sectionOf.size > 1 ? out : null;
}

const ROMAN = ["I", "II", "III", "IV"];
const SECTION_TYPE: Record<QuestionType, string> = {
  mcq: "Trắc nghiệm",
  true_false: "Đúng / Sai",
  short_answer: "Trả lời ngắn",
  essay: "Tự luận",
};

/** "Phần II · Đúng / Sai". */
export function sectionLabel(section: number, type: QuestionType): string {
  return `Phần ${ROMAN[section - 1] ?? section} · ${SECTION_TYPE[type]}`;
}
```

- [ ] **Step 4: Chạy lại, phải xanh**

```bash
pnpm --filter @ttc/core exec vitest run test/sections.test.ts
pnpm --filter @ttc/api exec vitest run test/attempts.test.ts test/thptqg.test.ts test/attempt-ops.test.ts
pnpm -r typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/attempts/ops.ts apps/api/src/attempts/shuffle.ts apps/api/src/attempts/view.ts apps/api/test/attempts.test.ts apps/api/test/thptqg.test.ts packages/core/src/api-types.ts packages/core/src/index.ts packages/core/src/sections.ts packages/core/test/sections.test.ts
git commit -m "fix: shuffle questions only within each exam part" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 2: Tách công tắc trộn câu / trộn phương án, chế độ giữ thứ tự PDF

**Files:**
- Create: `apps/api/drizzle/0009_r5_shuffle_choices.sql`
- Modify: `apps/api/src/catalog/items.ts`
- Modify: `apps/api/src/db/schema.ts`
- Modify: `apps/api/src/routes/guest-links.ts`
- Modify: `apps/api/src/routes/settings.ts`
- Modify: `apps/api/src/settings/load.ts`
- Modify: `apps/api/test/guest-links.test.ts`
- Modify: `apps/api/test/settings.test.ts`
- Modify: `apps/api/test/thptqg.test.ts`
- Modify: `apps/web/src/pages/teacher/Assign.tsx`
- Modify: `apps/web/src/pages/teacher/Settings.tsx`
- Modify: `apps/web/test/Assign.test.tsx`
- Modify: `apps/web/test/Settings.test.tsx`
- Modify: `packages/core/src/api-types.ts`
- Generated: `apps/api/drizzle/meta/0009_snapshot.json`, `apps/api/drizzle/meta/_journal.json`

**Interfaces:**
```ts
export type TeacherDefaults = { shuffle: boolean; shuffleChoices: boolean; revealAfterDue: boolean; autoApprove: boolean };
// PUT /teacher/settings: defaults.shuffleChoices?: boolean (thiếu -> bằng defaults.shuffle)
teacherSettings.defaultShuffleChoices // cột default_shuffle_choices boolean not null default true
```

- [ ] **Step 1: Viết test (chưa sửa mã nguồn)**

Sửa `apps/api/test/guest-links.test.ts`:

```diff
@@ -80,12 +80,12 @@ describe("create / list / lock", () => {
   });
 
-  it("uses teacher_settings.defaultShuffle", async () => {
+  it("uses teacher_settings.defaultShuffle and defaultShuffleChoices", async () => {
     const T = await h.login();
-    await h.db.insert(teacherSettings).values({ teacherId: T.id, defaultShuffle: false });
+    await h.db.insert(teacherSettings).values({ teacherId: T.id, defaultShuffle: true, defaultShuffleChoices: false });
     const examId = await exam({ cookie: T.cookie });
     const s = await j(await create({ examId }, T.cookie));
     const [l] = await h.db.select().from(guestLinks).where(eq(guestLinks.id, s.id));
     const [a] = await h.db.select().from(assignments).where(eq(assignments.id, l!.assignmentId));
-    expect(a).toMatchObject({ shuffleQuestions: false, shuffleChoices: false });
+    expect(a).toMatchObject({ shuffleQuestions: true, shuffleChoices: false });
   });
 
```

Sửa `apps/api/test/settings.test.ts`:

```diff
@@ -33,5 +33,5 @@ describe("teacher settings", () => {
     expect(s.cta.zaloUrl).toBe(ZALO);
     expect(s.cta.facebookUrl).toBeNull();
-    expect(s.defaults).toEqual({ shuffle: true, revealAfterDue: true, autoApprove: false });
+    expect(s.defaults).toEqual({ shuffle: true, shuffleChoices: true, revealAfterDue: true, autoApprove: false });
     expect(s.username).toBe("thaylong");
     expect(s.logoUrl).toBeNull();
@@ -65,4 +65,12 @@ describe("teacher settings", () => {
   });
 
+  it("shuffleChoices is separate; a body without it follows shuffle (old tabs)", async () => {
+    const d = (o: object) => input({ defaults: { shuffle: true, revealAfterDue: true, autoApprove: false, ...o } });
+    expect((await j(await put(A.cookie, d({ shuffleChoices: false })))).defaults).toMatchObject({ shuffle: true, shuffleChoices: false });
+    expect((await j(await put(A.cookie, d({ shuffle: false })))).defaults).toMatchObject({ shuffle: false, shuffleChoices: false });
+    expect((await put(A.cookie, d({ shuffleChoices: "no" }))).status).toBe(400);
+    await put(A.cookie, input());
+  });
+
   it("strips control characters from displayName, title and body", async () => {
     const r = await put(
@@ -166,5 +174,5 @@ describe("teacher settings", () => {
     const b = await get(B.cookie);
     expect(b.displayName).not.toBe("Chỉ của A");
-    expect(b.defaults).toEqual({ shuffle: true, revealAfterDue: true, autoApprove: false });
+    expect(b.defaults).toEqual({ shuffle: true, shuffleChoices: true, revealAfterDue: true, autoApprove: false });
     const s = await h.login({ role: "student" });
     expect((await h.req("GET", "/teacher/settings", { cookie: s.cookie })).status).toBe(403);
```

Sửa `apps/api/test/thptqg.test.ts`:

```diff
@@ -81,4 +81,19 @@ describe("THPTQG mock exam from the library", () => {
   });
 
+  it("PDF order: with both switches off, new attempts keep the exam order and A-D", async () => {
+    const s = await get("/teacher/settings", teacher);
+    const put = (defaults: object) =>
+      h.req("PUT", "/teacher/settings", { cookie: teacher, body: { displayName: s.displayName, cta: s.cta, defaults: { ...s.defaults, ...defaults } } });
+    expect((await put({ shuffle: false, shuffleChoices: false })).status).toBe(200);
+    const id = await start();
+    const v = await get(`/attempts/${id}`, student);
+    expect(v.items.map((i: any) => i.number)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
+    for (const i of v.items.slice(0, 12)) expect(i.choices.map((c: any) => c.key)).toEqual(["A", "B", "C", "D"]);
+    // Đổi cài đặt giữa chừng không đổi lượt đang làm.
+    expect((await put({ shuffle: true, shuffleChoices: true })).status).toBe(200);
+    expect((await get(`/attempts/${id}`, student)).items).toEqual(v.items);
+    await finish(id, 0, [0, 0, 0, 0], 0);
+  });
+
   it("all correct is 10/10 and nothing reaches the class gradebook", async () => {
     expect(await finish(await start(), 12, [4, 4, 4, 4], 6)).toMatchObject({ score: 10, maxScore: 10 });
```

Sửa `apps/web/test/Assign.test.tsx`:

```diff
@@ -37,13 +37,13 @@ async function addStudent() {
 
 describe("Teacher Assign", () => {
-  it("applies saved defaults (no shuffle, reveal after due)", async () => {
+  it("applies saved defaults (no choice shuffle, reveal after due)", async () => {
     setup({
       "GET /teacher/settings": {
-        json: { displayName: "T", username: "t", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: false, revealAfterDue: true, autoApprove: false } },
+        json: { displayName: "T", username: "t", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: true, shuffleChoices: false, revealAfterDue: true, autoApprove: false } },
       },
     });
     renderRoute("/teacher/assign?exam=e1");
-    await waitFor(() => expect(screen.getByLabelText("Trộn thứ tự câu")).not.toBeChecked());
-    expect(screen.getByLabelText("Trộn phương án A–D")).not.toBeChecked();
+    await waitFor(() => expect(screen.getByLabelText("Trộn phương án A–D")).not.toBeChecked());
+    expect(screen.getByLabelText("Trộn thứ tự câu")).toBeChecked();
     fireEvent.change(screen.getByLabelText("Hạn nộp"), { target: { value: "2030-01-01T10:00" } });
     expect(screen.getByLabelText(/Sau hạn nộp/)).toBeChecked();
@@ -57,5 +57,5 @@ describe("Teacher Assign", () => {
         await gate;
         return {
-          json: { displayName: "T", username: "t", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: true, revealAfterDue: true, autoApprove: false } },
+          json: { displayName: "T", username: "t", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: true, shuffleChoices: true, revealAfterDue: true, autoApprove: false } },
         };
       },
```

Sửa `apps/web/test/Settings.test.tsx`:

```diff
@@ -9,5 +9,5 @@ const settings: TeacherSettings = {
   logoUrl: null,
   cta: { title: "Tăng lên 40+ điểm trong 8 tuần?", body: "Thầy gọi tư vấn.", zaloUrl: "https://zalo.me/0900000000", facebookUrl: "https://facebook.com/ttc" },
-  defaults: { shuffle: true, revealAfterDue: true, autoApprove: false },
+  defaults: { shuffle: true, shuffleChoices: true, revealAfterDue: true, autoApprove: false },
 };
 
@@ -45,5 +45,5 @@ describe("Teacher Settings", () => {
 
     fireEvent.change(title, { target: { value: "Tiêu đề mới" } });
-    fireEvent.click(screen.getByLabelText("Trộn thứ tự câu và phương án"));
+    fireEvent.click(screen.getByLabelText("Trộn phương án A–D"));
     fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
     expect(await screen.findByText("Đã lưu")).toBeInTheDocument();
@@ -52,5 +52,5 @@ describe("Teacher Settings", () => {
       displayName: "Thầy Long",
       cta: { ...settings.cta, title: "Tiêu đề mới" },
-      defaults: { shuffle: false, revealAfterDue: true, autoApprove: false },
+      defaults: { shuffle: true, shuffleChoices: false, revealAfterDue: true, autoApprove: false },
     });
     expect("logoAssetId" in body).toBe(false);
```

- [ ] **Step 2: Chạy, phải đỏ**

```bash
pnpm --filter @ttc/api exec vitest run test/settings.test.ts test/guest-links.test.ts test/thptqg.test.ts
pnpm --filter @ttc/web exec vitest run test/Settings.test.tsx test/Assign.test.tsx
```
Mong đợi: đỏ ở các test về `shuffleChoices` và "PDF order…".

- [ ] **Step 3: Sửa mã nguồn**

Sửa `schema.ts` trước, rồi sinh migration (không cần DB), sau đó thêm tay câu `UPDATE` vào cuối file SQL như bản dưới để giáo viên đang tắt trộn không bị bật lại trộn phương án:

```bash
pnpm --filter @ttc/api db:generate --name r5_shuffle_choices
```

Số `0009` là số kế tiếp lúc viết kế hoạch. Nếu kế hoạch r5 khác đã thêm migration trước, để drizzle-kit tự sinh số mới, không sửa tay journal/snapshot.

Tạo `apps/api/drizzle/0009_r5_shuffle_choices.sql`:

```sql
ALTER TABLE "teacher_settings" ADD COLUMN "default_shuffle_choices" boolean DEFAULT true NOT NULL;--> statement-breakpoint
UPDATE "teacher_settings" SET "default_shuffle_choices" = "default_shuffle";
```

Sửa `apps/api/src/catalog/items.ts`:

```diff
@@ -20,5 +20,5 @@ export async function createLibraryAssignment(
 ): Promise<string> {
   const test = purpose === "selftest";
-  const shuffle = test ? (await loadSettings(tx as unknown as Db, teacherId, { zaloUrl: null })).defaults.shuffle : false;
+  const defaults = test ? (await loadSettings(tx as unknown as Db, teacherId, { zaloUrl: null })).defaults : null;
   const [a] = await tx
     .insert(assignments)
@@ -32,6 +32,6 @@ export async function createLibraryAssignment(
       dueAt: null,
       maxAttempts: null,
-      shuffleQuestions: shuffle,
-      shuffleChoices: shuffle,
+      shuffleQuestions: defaults?.shuffle ?? false,
+      shuffleChoices: defaults?.shuffleChoices ?? false,
       reveal: "after_submit",
       createdAt: now,
```

Sửa `apps/api/src/db/schema.ts`:

```diff
@@ -471,5 +471,8 @@ export const teacherSettings = pgTable("teacher_settings", {
   facebookUrl: text("facebook_url"),
   logoAssetId: uuid("logo_asset_id").references(() => assets.id),
+  /** Trộn thứ tự câu (đề có phần thì chỉ trộn trong từng phần). */
   defaultShuffle: boolean("default_shuffle").notNull().default(true),
+  /** Trộn phương án A–D của câu trắc nghiệm. */
+  defaultShuffleChoices: boolean("default_shuffle_choices").notNull().default(true),
   defaultRevealAfterDue: boolean("default_reveal_after_due").notNull().default(true),
   defaultAutoApprove: boolean("default_auto_approve").notNull().default(false),
```

Sửa `apps/api/src/routes/guest-links.ts`:

```diff
@@ -56,5 +56,6 @@ guestLinkRoutes.post("/", async (c) => {
 
   const [settings] = await db.select().from(teacherSettings).where(eq(teacherSettings.teacherId, teacherId)).limit(1);
-  const shuffle = settings?.defaultShuffle ?? true;
+  const shuffleQuestions = settings?.defaultShuffle ?? true;
+  const shuffleChoices = settings?.defaultShuffleChoices ?? true;
   const showAnswers = body.showAnswers;
 
@@ -73,6 +74,6 @@ guestLinkRoutes.post("/", async (c) => {
             dueAt: null,
             maxAttempts: null,
-            shuffleQuestions: shuffle,
-            shuffleChoices: shuffle,
+            shuffleQuestions,
+            shuffleChoices,
             reveal: showAnswers ? "after_submit" : "never",
             audience: "guests",
```

Sửa `apps/api/src/routes/settings.ts`:

```diff
@@ -1,7 +1,7 @@
 import type { TeacherSettings } from "@ttc/core";
-import { eq } from "drizzle-orm";
+import { and, eq } from "drizzle-orm";
 import { Hono } from "hono";
 import { requireUser, type AppEnv } from "../auth/middleware";
-import { assets, teacherSettings, users } from "../db/schema";
+import { assets, assignments, teacherSettings, users } from "../db/schema";
 import { loadSettings, normalizeUrl } from "../settings/load";
 import { isObject, isUuid, readJson } from "../util";
@@ -46,4 +46,5 @@ settingsRoutes.put("/", async (c) => {
   if (
     typeof defaults.shuffle !== "boolean" ||
+    (defaults.shuffleChoices !== undefined && typeof defaults.shuffleChoices !== "boolean") ||
     typeof defaults.revealAfterDue !== "boolean" ||
     typeof defaults.autoApprove !== "boolean"
@@ -51,4 +52,7 @@ settingsRoutes.put("/", async (c) => {
     return c.json(bad, 400);
 
+  // Tab cũ chưa tải lại chỉ gửi `shuffle`: hiểu như trước đây, một công tắc cho cả câu và phương án.
+  const shuffleChoices = (defaults.shuffleChoices as boolean | undefined) ?? defaults.shuffle;
+
   const db = c.get("db");
   const me = c.get("user").id;
@@ -70,4 +74,5 @@ settingsRoutes.put("/", async (c) => {
     facebookUrl: fb,
     defaultShuffle: defaults.shuffle,
+    defaultShuffleChoices: shuffleChoices,
     defaultRevealAfterDue: defaults.revealAfterDue,
     defaultAutoApprove: defaults.autoApprove,
@@ -78,4 +83,9 @@ settingsRoutes.put("/", async (c) => {
     await tx.insert(teacherSettings).values({ teacherId: me, ...values }).onConflictDoUpdate({ target: teacherSettings.teacherId, set: values });
     await tx.update(users).set({ displayName }).where(eq(users.id, me));
+    // Đề thi thử trong thư viện theo cài đặt này; chỉ lượt làm bắt đầu từ giờ đổi, lượt cũ giữ thứ tự đã lưu.
+    await tx
+      .update(assignments)
+      .set({ shuffleQuestions: values.defaultShuffle, shuffleChoices })
+      .where(and(eq(assignments.teacherId, me), eq(assignments.audience, "library"), eq(assignments.mode, "test")));
   });
   return c.json(await build(c));
```

Sửa `apps/api/src/settings/load.ts`:

```diff
@@ -24,4 +24,5 @@ export async function loadSettings(
     defaults: {
       shuffle: s?.defaultShuffle ?? true,
+      shuffleChoices: s?.defaultShuffleChoices ?? true,
       revealAfterDue: s?.defaultRevealAfterDue ?? true,
       autoApprove: s?.defaultAutoApprove ?? false,
```

Sửa `apps/web/src/pages/teacher/Assign.tsx`:

```diff
@@ -43,5 +43,5 @@ export default function Assign() {
   const [revealTouched, setReveal] = useState<Reveal | null>(null);
   const shuffleQuestions = shuffleQuestionsTouched ?? defaults?.shuffle ?? true;
-  const shuffleChoices = shuffleChoicesTouched ?? defaults?.shuffle ?? true;
+  const shuffleChoices = shuffleChoicesTouched ?? defaults?.shuffleChoices ?? true;
   const reveal: Reveal = revealTouched ?? (defaults?.revealAfterDue ? "after_due" : "after_submit");
 
```

Sửa `apps/web/src/pages/teacher/Settings.tsx`:

```diff
@@ -32,4 +32,5 @@ type Form = {
   facebookUrl: string;
   shuffle: boolean;
+  shuffleChoices: boolean;
   revealAfterDue: boolean;
   autoApprove: boolean;
@@ -43,4 +44,5 @@ const fromSettings = (s: TeacherSettings): Form => ({
   facebookUrl: s.cta.facebookUrl ?? "",
   shuffle: s.defaults.shuffle,
+  shuffleChoices: s.defaults.shuffleChoices,
   revealAfterDue: s.defaults.revealAfterDue,
   autoApprove: s.defaults.autoApprove,
@@ -100,5 +102,5 @@ export default function Settings() {
         ...(logo ? { logoAssetId: logo.id } : {}),
         cta: { title: f.title, body: f.body, zaloUrl: f.zaloUrl.trim() || null, facebookUrl: f.facebookUrl.trim() || null },
-        defaults: { shuffle: f.shuffle, revealAfterDue: f.revealAfterDue, autoApprove: f.autoApprove },
+        defaults: { shuffle: f.shuffle, shuffleChoices: f.shuffleChoices, revealAfterDue: f.revealAfterDue, autoApprove: f.autoApprove },
       };
       return api<TeacherSettings>("/teacher/settings", { method: "PUT", json: body });
@@ -172,5 +174,5 @@ export default function Settings() {
 
   const canSave = dirty && !save.isPending && !upload.isPending && form.displayName.trim().length > 0;
-  const check = (k: "shuffle" | "revealAfterDue" | "autoApprove", label: string) => (
+  const check = (k: "shuffle" | "shuffleChoices" | "revealAfterDue" | "autoApprove", label: string) => (
     <label className="flex gap-2.5 items-center min-h-6">
       <input type="checkbox" checked={form[k]} onChange={(e) => set(k, e.target.checked)} className="w-[18px] h-[18px]" />
@@ -276,5 +278,7 @@ export default function Settings() {
         <section className={`${CARD} !gap-3 text-sm`} aria-label="Mặc định khi giao đề">
           <h2 className="m-0 text-base text-navy">Mặc định khi giao đề</h2>
-          {check("shuffle", "Trộn thứ tự câu và phương án")}
+          {check("shuffle", "Trộn thứ tự câu (đề có phần I, II, III chỉ trộn trong từng phần)")}
+          {check("shuffleChoices", "Trộn phương án A–D")}
+          <p className="m-0 text-[13px] text-muted">Bỏ chọn cả hai để giữ đúng thứ tự của đề gốc (PDF). Áp dụng cho cả đề thi thử trong thư viện, từ lượt làm sau.</p>
           {check("revealAfterDue", "Chỉ hiện lời giải sau hạn nộp")}
           {check("autoApprove", "Cho học sinh tự đăng ký không cần duyệt")}
```

Sửa `packages/core/src/api-types.ts`:

```diff
@@ -87,5 +87,5 @@ export type GuestRow = { id: string; name: string; phone: string; school: string
 export type GuestListView = { total: number; counts: { all: number; wants_callback: number; new: number };
   page: number; pageSize: number; rows: GuestRow[] };
-export type TeacherDefaults = { shuffle: boolean; revealAfterDue: boolean; autoApprove: boolean };
+export type TeacherDefaults = { /** Trộn thứ tự câu. */ shuffle: boolean; shuffleChoices: boolean; revealAfterDue: boolean; autoApprove: boolean };
 export type TeacherSettings = { displayName: string; username: string; logoUrl: string | null; cta: GuestCta; defaults: TeacherDefaults };
 export type TeacherSettingsInput = { displayName: string; logoAssetId?: string | null; cta: GuestCta; defaults: TeacherDefaults };
```

- [ ] **Step 4: Chạy lại, phải xanh**

```bash
pnpm --filter @ttc/api exec vitest run test/settings.test.ts test/guest-links.test.ts test/thptqg.test.ts test/catalog-items.test.ts test/e2e-p3.test.ts test/db.test.ts
pnpm --filter @ttc/web exec vitest run test/Settings.test.tsx test/Assign.test.tsx
pnpm -r typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/api/drizzle/0009_r5_shuffle_choices.sql apps/api/src/catalog/items.ts apps/api/src/db/schema.ts apps/api/src/routes/guest-links.ts apps/api/src/routes/settings.ts apps/api/src/settings/load.ts apps/api/test/guest-links.test.ts apps/api/test/settings.test.ts apps/api/test/thptqg.test.ts apps/web/src/pages/teacher/Assign.tsx apps/web/src/pages/teacher/Settings.tsx apps/web/test/Assign.test.tsx apps/web/test/Settings.test.tsx packages/core/src/api-types.ts apps/api/drizzle/meta
git commit -m "feat: separate question and choice shuffle defaults, apply to library mock exams" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 3: Nhãn Phần I, II, III ở bài làm, kết quả và xem trước

**Files:**
- Modify: `apps/web/src/components/student/QuestionGridPanel.tsx`
- Modify: `apps/web/src/components/student/QuestionNavSheet.tsx`
- Create: `apps/web/src/components/student/SectionBreak.tsx`
- Modify: `apps/web/src/lib/format.ts`
- Modify: `apps/web/src/pages/student/Practice.tsx`
- Modify: `apps/web/src/pages/student/Result.tsx`
- Modify: `apps/web/src/pages/student/TakeTest.tsx`
- Modify: `apps/web/src/pages/teacher/ExamPreview.tsx`
- Modify: `apps/web/test/ExamPreview.test.tsx`
- Modify: `apps/web/test/Result.test.tsx`
- Modify: `apps/web/test/TakeTest.test.tsx`

**Interfaces:**
```ts
// apps/web/src/lib/format.ts
export function itemSection(item: Pick<StudentItem, "section" | "type">): string | undefined;
// apps/web/src/components/student/SectionBreak.tsx
export function SectionBreak(p: { cells: readonly { section?: string }[]; index: number }): JSX.Element | null;
NavCell.section?: string; GridCell.section?: string;
```

- [ ] **Step 1: Viết test (chưa sửa mã nguồn)**

Sửa `apps/web/test/ExamPreview.test.tsx`:

```diff
@@ -54,4 +54,17 @@ describe("ExamPreview page", () => {
   });
 
+  it("labels parts I, II, III like the student attempt, and not when the exam has none", async () => {
+    const d = detail();
+    setup({ ...d, questions: d.questions.filter((q) => q.number !== 4) }); // trắc nghiệm, đúng/sai, rồi trả lời ngắn
+    const { unmount } = renderRoute("/teacher/exams/e1");
+    const heads = await screen.findAllByRole("heading", { name: /^Phần / });
+    expect(heads.map((e) => e.textContent)).toEqual(["Phần I · Trắc nghiệm", "Phần II · Đúng / Sai", "Phần III · Trả lời ngắn"]);
+    unmount();
+    setup(); // trả lời ngắn nằm hai khối: không chia phần
+    renderRoute("/teacher/exams/e1");
+    await screen.findByText("Còn 1 câu cần kiểm tra");
+    expect(screen.queryByRole("heading", { name: /^Phần / })).toBeNull();
+  });
+
   it("offers placing the exam into the library", async () => {
     setup();
```

Sửa `apps/web/test/Result.test.tsx`:

```diff
@@ -52,4 +52,13 @@ describe("Result", () => {
   });
 
+  it("groups the grid by part when the exam has parts", async () => {
+    const r = result("full");
+    r.questions = r.questions.map((q, i) => (i < 2 ? { ...q, section: 1 } : { ...q, section: 2, type: "short_answer", choices: undefined, answer: "5", response: { text: "5" } }));
+    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/at1/result": { json: r } });
+    renderRoute("/attempts/at1/result");
+    const grid = await screen.findByLabelText("Lưới câu");
+    expect([...grid.children].map((e) => e.textContent)).toEqual(["Phần I · Trắc nghiệm", "1", "2", "Phần II · Trả lời ngắn", "3", "4"]);
+  });
+
   it("pending: colored grid only, no answers, shows reveal time", async () => {
     mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/at1/result": { json: result("pending") } });
```

Sửa `apps/web/test/TakeTest.test.tsx`:

```diff
@@ -62,4 +62,44 @@ function setup(v: AttemptView, extra: Parameters<typeof mockApi>[0] = {}) {
 const choices = () => within(screen.getByRole("group", { name: "Phương án" })).getAllByRole("button");
 
+describe("TakeTest sections", () => {
+  beforeEach(() => localStorage.clear());
+
+  function sectioned() {
+    const v = view();
+    // Đề chia phần: 2 trắc nghiệm (I), 1 đúng/sai (II), 1 trả lời ngắn (III).
+    const [mcq1, tf, mcq2, short] = v.items as [any, any, any, any];
+    v.groups = [];
+    v.items = [{ ...mcq1, section: 1 }, { ...mcq2, section: 1 }, { ...tf, section: 2 }, { ...short, section: 3 }]
+      .map((it, i) => ({ ...it, position: i + 1, groupKey: null }));
+    return v;
+  }
+
+  it("shows the part above the question and as headings in the question sheet", async () => {
+    setup(sectioned());
+    renderTake();
+    expect(await screen.findByText("Phần I · Trắc nghiệm")).toBeInTheDocument();
+    fireEvent.click(screen.getByRole("button", { name: "Danh sách câu hỏi" }));
+    const sheet = screen.getByRole("dialog", { name: "Danh sách câu" });
+    expect(within(sheet).getAllByText(/^Phần /).map((e) => e.textContent)).toEqual([
+      "Phần I · Trắc nghiệm", "Phần II · Đúng / Sai", "Phần III · Trả lời ngắn",
+    ]);
+    fireEvent.click(within(sheet).getByRole("button", { name: "Câu 3" }));
+    expect(screen.getByText("Phần II · Đúng / Sai")).toBeInTheDocument();
+  });
+
+  it("desktop grid has the headings too; an exam without parts has none", async () => {
+    stubViewport(1280);
+    setup(sectioned());
+    const { unmount } = renderTake();
+    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
+    expect(within(panel).getAllByText(/^Phần /)).toHaveLength(3);
+    unmount();
+    setup(view());
+    renderTake();
+    await screen.findByText("Câu hỏi một");
+    expect(screen.queryByText(/^Phần /)).toBeNull();
+  });
+});
+
 describe("TakeTest", () => {
   beforeEach(() => {
```

- [ ] **Step 2: Chạy, phải đỏ**

```bash
pnpm --filter @ttc/web exec vitest run test/TakeTest.test.tsx test/Result.test.tsx test/ExamPreview.test.tsx
```
Mong đợi: 4 test mới đỏ (không tìm thấy "Phần I · Trắc nghiệm").

- [ ] **Step 3: Sửa mã nguồn**

Sửa `apps/web/src/components/student/QuestionGridPanel.tsx`:

```diff
@@ -1,7 +1,8 @@
-import type { ReactNode } from "react";
+import { Fragment, type ReactNode } from "react";
 import { cellLabel, type NavCell } from "./QuestionNavSheet";
+import { SectionBreak } from "./SectionBreak";
 
 export type GridTone = "done" | "flagged" | "blank" | "correct" | "wrong";
-export type GridCell = { position: number; tone: GridTone; label: string };
+export type GridCell = { position: number; tone: GridTone; label: string; section?: string };
 
 const TONE: Record<GridTone, string> = {
@@ -26,4 +27,5 @@ export function testCells(cells: NavCell[]): GridCell[] {
     tone: c.flagged ? "flagged" : c.answered ? "done" : "blank",
     label: cellLabel(c),
+    section: c.section,
   }));
 }
@@ -50,17 +52,19 @@ export function QuestionGridPanel({
         {top}
         <div className="grid grid-cols-5 gap-2">
-          {cells.map((c) => {
+          {cells.map((c, i) => {
             const on = c.position === current;
             return (
-              <button
-                key={c.position}
-                type="button"
-                aria-label={c.label}
-                aria-current={on ? "true" : undefined}
-                onClick={() => onPick(c.position)}
-                className={`h-10 rounded-lg text-[13px] box-border ${TONE[c.tone]} ${on ? "border-2 border-blue font-extrabold" : BORDER[c.tone]}`}
-              >
-                {c.position}
-              </button>
+              <Fragment key={c.position}>
+                <SectionBreak cells={cells} index={i} />
+                <button
+                  type="button"
+                  aria-label={c.label}
+                  aria-current={on ? "true" : undefined}
+                  onClick={() => onPick(c.position)}
+                  className={`h-10 rounded-lg text-[13px] box-border ${TONE[c.tone]} ${on ? "border-2 border-blue font-extrabold" : BORDER[c.tone]}`}
+                >
+                  {c.position}
+                </button>
+              </Fragment>
             );
           })}
```

Sửa `apps/web/src/components/student/QuestionNavSheet.tsx`:

```diff
@@ -1,6 +1,7 @@
-import { useEffect, useRef } from "react";
+import { Fragment, useEffect, useRef } from "react";
 import { formatRemainingLong } from "../../lib/clock";
+import { SectionBreak } from "./SectionBreak";
 
-export type NavCell = { position: number; answered: boolean; flagged: boolean };
+export type NavCell = { position: number; answered: boolean; flagged: boolean; /** Tên phần của đề, nếu có. */ section?: string };
 
 type Props = {
@@ -101,5 +102,5 @@ export function QuestionNavSheet({ title, cells, current, remainingMs, clock, es
           </div>
           <div className="grid grid-cols-8 gap-1.5">
-            {cells.map((c) => {
+            {cells.map((c, i) => {
               const cls = c.flagged
                 ? "bg-warn-chip text-warn-ink border border-warn-border"
@@ -108,6 +109,7 @@ export function QuestionNavSheet({ title, cells, current, remainingMs, clock, es
                   : "bg-white text-muted border-[1.5px] border-border";
               return (
+                <Fragment key={c.position}>
+                <SectionBreak cells={cells} index={i} />
                 <button
-                  key={c.position}
                   type="button"
                   aria-label={cellLabel(c)}
@@ -120,4 +122,5 @@ export function QuestionNavSheet({ title, cells, current, remainingMs, clock, es
                   {c.position}
                 </button>
+                </Fragment>
               );
             })}
```

Tạo `apps/web/src/components/student/SectionBreak.tsx`:

```tsx
/** Tên phần chiếm trọn một hàng của lưới số câu, đặt trước ô đầu tiên của mỗi phần. */
export function SectionBreak({ cells, index }: { cells: readonly { section?: string }[]; index: number }) {
  const label = cells[index]?.section;
  if (!label || label === cells[index - 1]?.section) return null;
  return <span className="col-span-full text-left text-xs font-semibold text-navy">{label}</span>;
}
```

Sửa `apps/web/src/lib/format.ts`:

```diff
@@ -1,3 +1,3 @@
-import type { CommonWrong, StudentItem } from "@ttc/core";
+import { sectionLabel, type CommonWrong, type StudentItem } from "@ttc/core";
 
 const TZ = "Asia/Ho_Chi_Minh";
@@ -129,4 +129,9 @@ export function initials(name: string): string {
 const ITEM_TYPE_LABEL = { mcq: "Trắc nghiệm", true_false: "Đúng / Sai", short_answer: "Trả lời ngắn", essay: "Tự luận" } as const;
 
+/** "Phần I · Trắc nghiệm", hoặc undefined khi đề không chia phần. */
+export function itemSection(item: Pick<StudentItem, "section" | "type">): string | undefined {
+  return item.section ? sectionLabel(item.section, item.type) : undefined;
+}
+
 /** Nhãn loại câu của học sinh: tự luận kèm điểm tối đa ("Tự luận · 2 điểm"). */
 export function itemTypeLabel(item: Pick<StudentItem, "type" | "maxPoints">): string {
```

Sửa `apps/web/src/pages/student/Practice.tsx`:

```diff
@@ -9,5 +9,5 @@ import { api, ApiError } from "../../lib/api";
 import { hasAnswer, initialAnswers, type Local } from "../../lib/attempt-state";
 import { attachLeaveFlush, bestEffortFlush, createAutosaver, pendingKey, type Autosaver } from "../../lib/autosave";
-import { itemTypeLabel } from "../../lib/format";
+import { itemSection, itemTypeLabel } from "../../lib/format";
 import { studentError } from "../../lib/student-errors";
 import { useIsDesktop } from "../../lib/useMediaQuery";
@@ -219,5 +219,5 @@ function PracticeSession({ view }: { view: AttemptView }) {
     const answered = hasAnswer(answers.get(it.number)?.response) || (it.type === "essay" && (images[it.number]?.length ?? 0) > 0);
     const tone: GridTone = r ? (r.correct ? "correct" : "wrong") : answered ? "done" : "blank";
-    return { position: it.position, tone, label: `Câu ${it.position}${r ? (r.correct ? ", đúng" : ", sai") : ""}` };
+    return { position: it.position, tone, section: itemSection(it), label: `Câu ${it.position}${r ? (r.correct ? ", đúng" : ", sai") : ""}` };
   });
 
@@ -235,4 +235,5 @@ function PracticeSession({ view }: { view: AttemptView }) {
       )}
       <section className="bg-white rounded-xl px-3.5 py-4 flex flex-col gap-3">
+        {itemSection(item) && <span className="self-start rounded-md bg-tab px-2 py-1 text-xs font-bold text-navy-2">{itemSection(item)}</span>}
         <span className="text-[13px] font-bold text-navy">
           Câu {item.position} · {itemTypeLabel(item)}
```

Sửa `apps/web/src/pages/student/Result.tsx`:

```diff
@@ -1,3 +1,3 @@
-import { useState } from "react";
+import { Fragment, useState } from "react";
 import { Link, useLocation, useParams } from "react-router";
 import { useQuery } from "@tanstack/react-query";
@@ -5,7 +5,8 @@ import type { ResultQuestion, ResultView } from "@ttc/core";
 import { RichContent } from "../../components/RichContent";
 import { EssayResult } from "../../components/student/EssayResult";
+import { SectionBreak } from "../../components/student/SectionBreak";
 import { api, ApiError } from "../../lib/api";
 import { hasAnswer } from "../../lib/attempt-state";
-import { formatDayMonthTime, formatScore } from "../../lib/format";
+import { formatDayMonthTime, formatScore, itemSection } from "../../lib/format";
 import { studentError } from "../../lib/student-errors";
 
@@ -167,4 +168,5 @@ export function ReviewSection({ r }: { r: ResultView }) {
   const [sel, setSel] = useState<number | null>(first ? first.number : null);
   const cur = questions.find((q) => q.number === sel);
+  const cells = questions.map((q) => ({ section: itemSection(q) }));
   return r.reveal === "score_only" ? (
     <section className="bg-white rounded-xl p-3.5 text-[13px] text-muted">Thầy chỉ cho xem điểm ở bài này</section>
@@ -176,10 +178,9 @@ export function ReviewSection({ r }: { r: ResultView }) {
       </div>
       <div aria-label="Lưới câu" className="grid grid-cols-10 gap-1 text-[11px] font-semibold text-center">
-        {questions.map((q) => {
+        {questions.map((q, i) => {
           const st = statusOf(q);
           const cls = `rounded ${CELL[st]}`;
-          return r.reveal === "full" ? (
+          const cell = r.reveal === "full" ? (
             <button
-              key={q.number}
               type="button"
               aria-label={`Câu ${q.position}`}
@@ -193,8 +194,14 @@ export function ReviewSection({ r }: { r: ResultView }) {
             </button>
           ) : (
-            <span key={q.number} className={cls} aria-label={`Câu ${q.position}: ${STATUS_LABEL[st]}`}>
+            <span className={cls} aria-label={`Câu ${q.position}: ${STATUS_LABEL[st]}`}>
               {q.position}
             </span>
           );
+          return (
+            <Fragment key={q.number}>
+              <SectionBreak cells={cells} index={i} />
+              {cell}
+            </Fragment>
+          );
         })}
       </div>
```

Sửa `apps/web/src/pages/student/TakeTest.tsx`:

```diff
@@ -22,5 +22,5 @@ import { hasAnswer, initialAnswers, readPending, type Local } from "../../lib/at
 import { formatClock, remainingMs, serverOffsetMs } from "../../lib/clock";
 import { studentError } from "../../lib/student-errors";
-import { classLabel, itemTypeLabel } from "../../lib/format";
+import { classLabel, itemSection, itemTypeLabel } from "../../lib/format";
 import { useIsDesktop } from "../../lib/useMediaQuery";
 
@@ -277,5 +277,5 @@ export function TestSession({ view, endpoints, layout = "auto" }: { view: Attemp
       items.map((it) => {
         const a = answers.get(it.number);
-        return { position: it.position, answered: hasAnswer(a?.response) || (it.type === "essay" && (images[it.number]?.length ?? 0) > 0), flagged: !!a?.flagged };
+        return { position: it.position, answered: hasAnswer(a?.response) || (it.type === "essay" && (images[it.number]?.length ?? 0) > 0), flagged: !!a?.flagged, section: itemSection(it) };
       }),
     [items, answers, images],
@@ -325,4 +325,5 @@ export function TestSession({ view, endpoints, layout = "auto" }: { view: Attemp
         )}
         <section className="bg-white rounded-xl px-3.5 py-4 flex flex-col gap-3.5 shadow-[0_1px_2px_rgba(7,59,82,0.08)]">
+          {itemSection(item) && <span className="self-start rounded-md bg-tab px-2 py-1 text-xs font-bold text-navy-2">{itemSection(item)}</span>}
           <div className="flex items-center justify-between gap-2">
             <span className="text-[13px] font-bold text-navy">
```

Sửa `apps/web/src/pages/teacher/ExamPreview.tsx`:

```diff
@@ -3,5 +3,5 @@ import { useMemo, useState } from "react";
 import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
 import { Link, useNavigate, useParams, useSearchParams } from "react-router";
-import type { Block, QuestionInput, QuestionStat, QuestionStatsView } from "@ttc/core";
+import { examSections, sectionLabel, type Block, type QuestionInput, type QuestionStat, type QuestionStatsView } from "@ttc/core";
 import { QuestionView, isFlagged } from "../../components/QuestionView";
 import { RichContent } from "../../components/RichContent";
@@ -267,4 +267,15 @@ export default function ExamPreview() {
     return { first, members };
   }, [data]);
+  /** Số câu mở đầu mỗi phần -> tên phần; cùng cách chia phần với bài làm của học sinh. */
+  const sectionStart = useMemo(() => {
+    const qs = data?.questions ?? [];
+    const sections = examSections(qs.map((q) => ({ number: q.number, type: q.type, groupKey: q.groupId ?? null })));
+    const out = new Map<number, string>();
+    if (sections) qs.forEach((q, i) => {
+      const s = sections.get(q.number)!;
+      if (i === 0 || sections.get(qs[i - 1]!.number) !== s) out.set(q.number, sectionLabel(s, q.type));
+    });
+    return out;
+  }, [data]);
 
   if (detail.isPending) return <span className="text-sm text-muted">Đang tải…</span>;
@@ -426,4 +437,5 @@ export default function ExamPreview() {
             return (
               <div key={q.number} className="flex flex-col gap-3.5">
+                {!filterActive && sectionStart.has(q.number) && <h2 className="m-0 text-base text-navy">{sectionStart.get(q.number)}</h2>}
                 {showGroup && (
                   <section
```

- [ ] **Step 4: Chạy lại, phải xanh**

```bash
pnpm --filter @ttc/web exec vitest run test/TakeTest.test.tsx test/Practice.test.tsx test/Result.test.tsx test/ExamPreview.test.tsx test/ExamPreview-stats.test.tsx test/GuestTest.test.tsx
pnpm --filter @ttc/web typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/student/QuestionGridPanel.tsx apps/web/src/components/student/QuestionNavSheet.tsx apps/web/src/components/student/SectionBreak.tsx apps/web/src/lib/format.ts apps/web/src/pages/student/Practice.tsx apps/web/src/pages/student/Result.tsx apps/web/src/pages/student/TakeTest.tsx apps/web/src/pages/teacher/ExamPreview.tsx apps/web/test/ExamPreview.test.tsx apps/web/test/Result.test.tsx apps/web/test/TakeTest.test.tsx
git commit -m "feat(web): label exam parts in attempts, results and the teacher preview" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 4: Cụm đúng/sai "Đúng một phần – 3/4 ý – 0,50 điểm"

**Files:**
- Modify: `apps/api/src/attempts/result.ts`
- Modify: `apps/api/test/thptqg.test.ts`
- Modify: `apps/web/src/components/student/QuestionGridPanel.tsx`
- Modify: `apps/web/src/lib/format.ts`
- Modify: `apps/web/src/pages/student/Practice.tsx`
- Modify: `apps/web/src/pages/student/Result.tsx`
- Modify: `apps/web/test/Practice.test.tsx`
- Modify: `apps/web/test/Result.test.tsx`
- Modify: `packages/core/src/api-types.ts`
- Modify: `packages/core/src/grading.ts`
- Modify: `packages/core/test/grading.test.ts`

**Interfaces:**
```ts
// packages/core/src/grading.ts
export function tfCorrectCount(answer: unknown, r: Response | null): number; // 0..4
ResultQuestion.tfCorrect?: number;            // chỉ ở câu true_false
// apps/web/src/lib/format.ts
export function tfPartialLabel(count: number, points: number): string;
GridTone = "done" | "flagged" | "blank" | "correct" | "partial" | "wrong";
```

- [ ] **Step 1: Viết test (chưa sửa mã nguồn)**

Sửa `apps/api/test/thptqg.test.ts`:

```diff
@@ -78,4 +78,8 @@ describe("THPTQG mock exam from the library", () => {
       expect(sum(2)).toBeCloseTo(0.85, 6);
       expect(sum(3)).toBeCloseTo(2, 6);
+      const clusters = r.questions.filter((q: any) => q.type === "true_false").sort((a: any, b: any) => a.number - b.number);
+      expect(clusters.map((q: any) => [q.tfCorrect, q.points, q.correct])).toEqual([[0, 0, false], [1, 0.1, false], [2, 0.25, false], [3, 0.5, false]]);
+      // 10 + 4 câu đúng; 3 cụm đúng một phần; sai: 2 trắc nghiệm, 1 cụm 0 ý, 2 trả lời ngắn.
+      expect(r.summary).toEqual({ correct: 14, partial: 3, wrong: 5, blank: 0 });
     }
   });
```

Sửa `apps/web/test/Practice.test.tsx`:

```diff
@@ -100,4 +100,18 @@ describe("Practice", () => {
   });
 
+  it("a true/false cluster with 3 right statements is partly right, not wrong", async () => {
+    const v = view({
+      checked: [{ number: 7, correct: false, points: 0.5, answer: [true, false, true, false] }],
+      answers: [{ number: 7, response: { tf: [true, false, true, true] }, flagged: false }],
+    });
+    v.items = [{ position: 1, number: 7, type: "true_false", groupKey: null, content: t("Cụm"), statements: ["a", "b", "c", "d"].map(t) }];
+    stubViewport(1280);
+    setup(v);
+    renderPractice();
+    expect(await screen.findByText("Đúng một phần – 3/4 ý – 0,50 điểm. Đáp án: Đ, S, Đ, S")).toBeInTheDocument();
+    expect(screen.queryByText(/Chưa đúng/)).toBeNull();
+    expect(screen.getByRole("button", { name: "Câu 1, đúng một phần" })).toBeInTheDocument();
+  });
+
   it("shows an already-checked question as checked on entry", async () => {
     setup(view({
```

Sửa `apps/web/test/Result.test.tsx`:

```diff
@@ -52,4 +52,20 @@ describe("Result", () => {
   });
 
+  it.each([
+    [0, 0, "Sai"], [1, 0.1, "Đúng một phần – 1/4 ý – 0,10 điểm"], [2, 0.25, "Đúng một phần – 2/4 ý – 0,25 điểm"],
+    [3, 0.5, "Đúng một phần – 3/4 ý – 0,50 điểm"], [4, 1, "Đúng"],
+  ])("true/false cluster with %i right statements", async (k, points, label) => {
+    const answer = [true, false, true, false];
+    const r = result("full");
+    r.questions = [{ position: 1, number: 13, type: "true_false", groupKey: null, content: t("Cum"), statements: ["a", "b", "c", "d"].map(t),
+      response: { tf: answer.map((v, i) => (i < k ? v : !v)) }, correct: k === 4, points, tfCorrect: k, answer }];
+    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /attempts/at1/result": { json: r } });
+    renderRoute("/teacher/attempts/at1");
+    expect((await screen.findByText(/^Câu 1 ·/)).textContent).toBe(`Câu 1 · ${label}`);
+    const cell = screen.getByRole("button", { name: "Câu 1" });
+    expect(cell).toHaveClass(k === 0 ? "bg-bad-bg" : k === 4 ? "bg-ok-bg" : "bg-warn-bg");
+    expect(screen.getAllByText(/^Bạn chọn: /).filter((e) => e.classList.contains("text-ok"))).toHaveLength(k);
+  });
+
   it("groups the grid by part when the exam has parts", async () => {
     const r = result("full");
```

Sửa `packages/core/test/grading.test.ts`:

```diff
@@ -1,4 +1,4 @@
 import { describe, expect, it } from "vitest";
-import { gradeQuestion, type QuestionInput } from "../src/index";
+import { gradeQuestion, tfCorrectCount, type QuestionInput } from "../src/index";
 
 const c = [{ type: "text" as const, text: "x" }];
@@ -43,4 +43,11 @@ describe("gradeQuestion true_false", () => {
     pts.forEach((p, n) => expect(gradeQuestion(tf(), { tf: flips(n) }).points).toBe(p));
   });
+  it("tfCorrectCount counts matching statements, 0 for blank or bad shapes", () => {
+    const ans = [T, F, T, T];
+    expect(tfCorrectCount(ans, { tf: [T, F, T, F] })).toBe(3);
+    expect(tfCorrectCount(ans, { tf: [T, null, null, null] })).toBe(1);
+    expect(tfCorrectCount(ans, { tf: ans })).toBe(4);
+    for (const r of [null, { tf: [null, null, null, null] }, { text: "x" }, { tf: [T, F] }] as any[]) expect(tfCorrectCount(ans, r)).toBe(0);
+  });
   it("null response and wrong shape", () => {
     expect(gradeQuestion(tf(), null)).toEqual({ correct: false, points: 0 });
```

- [ ] **Step 2: Chạy, phải đỏ**

```bash
pnpm --filter @ttc/core exec vitest run test/grading.test.ts
pnpm --filter @ttc/api exec vitest run test/thptqg.test.ts
pnpm --filter @ttc/web exec vitest run test/Result.test.tsx test/Practice.test.tsx
```
Mong đợi: core báo thiếu `tfCorrectCount`; api đỏ ở `clusters`; web đỏ ở 1, 2, 3 ý và ở màn ôn tập (0 ý và 4 ý vốn đã đúng).

- [ ] **Step 3: Sửa mã nguồn**

Sửa `apps/api/src/attempts/result.ts`:

```diff
@@ -1,3 +1,3 @@
-import { isBlank, type AnswerResponse, type Block, type EssayResult, type ResultQuestion, type ResultView, type RubricStep } from "@ttc/core";
+import { isBlank, tfCorrectCount, type AnswerResponse, type Block, type EssayResult, type ResultQuestion, type ResultView, type RubricStep } from "@ttc/core";
 import { asc, eq, sql } from "drizzle-orm";
 import type { Db } from "../db/client";
@@ -83,9 +83,11 @@ export async function buildResult(db: Db, attemptId: string, viewer: Viewer, now
     const correct = isEssay ? confirmed && Number(rev!.points) === q.points : r?.correct === true;
     const points = isEssay ? (confirmed ? Number(rev!.points) : 0) : (r?.points ?? 0);
+    const tfCorrect = q.type === "true_false" ? tfCorrectCount(q.answer, response) : undefined;
     if (isBlank(response) && images.length === 0) summary.blank++;
     else if (correct) summary.correct++;
-    else if (isEssay && points > 0) summary.partial = (summary.partial ?? 0) + 1;
+    else if (isEssay ? points > 0 : (tfCorrect ?? 0) > 0) summary.partial = (summary.partial ?? 0) + 1;
     else summary.wrong++;
     const rq: ResultQuestion = { ...item, response, correct, points };
+    if (tfCorrect !== undefined) rq.tfCorrect = tfCorrect;
     if (isEssay) {
       const rubric = (q.rubric as RubricStep[] | null) ?? [];
```

Sửa `apps/web/src/components/student/QuestionGridPanel.tsx`:

```diff
@@ -3,5 +3,5 @@ import { cellLabel, type NavCell } from "./QuestionNavSheet";
 import { SectionBreak } from "./SectionBreak";
 
-export type GridTone = "done" | "flagged" | "blank" | "correct" | "wrong";
+export type GridTone = "done" | "flagged" | "blank" | "correct" | "partial" | "wrong";
 export type GridCell = { position: number; tone: GridTone; label: string; section?: string };
 
@@ -11,4 +11,5 @@ const TONE: Record<GridTone, string> = {
   blank: "bg-white text-ink",
   correct: "bg-ok text-white",
+  partial: "bg-warn-bg text-warn-ink",
   wrong: "bg-bad text-white",
 };
@@ -19,4 +20,5 @@ const BORDER: Record<GridTone, string> = {
   blank: "border border-border",
   correct: "border-none",
+  partial: "border border-warn-border",
   wrong: "border-none",
 };
```

Sửa `apps/web/src/lib/format.ts`:

```diff
@@ -57,4 +57,10 @@ export function formatScore(n: number): string {
 }
 
+/** "Đúng một phần – 3/4 ý – 0,50 điểm": cụm đúng/sai đúng 1–3 ý. */
+export function tfPartialLabel(count: number, points: number): string {
+  const p = points.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
+  return `Đúng một phần – ${count}/4 ý – ${p} điểm`;
+}
+
 /** "Thứ Tư, 16/12/2026" (giờ Việt Nam). */
 export function formatLongDate(d: Date = new Date()): string {
```

Sửa `apps/web/src/pages/student/Practice.tsx`:

```diff
@@ -2,5 +2,5 @@ import { useCallback, useEffect, useRef, useState } from "react";
 import { Link, Navigate, useNavigate, useParams } from "react-router";
 import { useQuery, useQueryClient } from "@tanstack/react-query";
-import type { AttemptView, EssayImage, Reveal1, StudentItem } from "@ttc/core";
+import { tfCorrectCount, type AnswerResponse, type AttemptView, type EssayImage, type Reveal1, type StudentItem } from "@ttc/core";
 import { RichContent } from "../../components/RichContent";
 import { AnswerInput } from "../../components/student/AnswerInput";
@@ -9,5 +9,5 @@ import { api, ApiError } from "../../lib/api";
 import { hasAnswer, initialAnswers, type Local } from "../../lib/attempt-state";
 import { attachLeaveFlush, bestEffortFlush, createAutosaver, pendingKey, type Autosaver } from "../../lib/autosave";
-import { itemSection, itemTypeLabel } from "../../lib/format";
+import { itemSection, itemTypeLabel, tfPartialLabel } from "../../lib/format";
 import { studentError } from "../../lib/student-errors";
 import { useIsDesktop } from "../../lib/useMediaQuery";
@@ -22,4 +22,8 @@ function answerText(a: Reveal1["answer"], choices?: StudentItem["choices"]): str
 }
 
+/** Số ý đúng khi cụm đúng/sai chỉ đúng một phần (1–3 ý), ngược lại 0. */
+const partialCount = (r: Reveal1, response: AnswerResponse | null | undefined): number =>
+  r.correct ? 0 : tfCorrectCount(r.answer, response ?? null);
+
 function Centered({ children }: { children: React.ReactNode }) {
   return <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted">{children}</div>;
@@ -218,8 +222,16 @@ function PracticeSession({ view }: { view: AttemptView }) {
     const r = checked.get(it.number);
     const answered = hasAnswer(answers.get(it.number)?.response) || (it.type === "essay" && (images[it.number]?.length ?? 0) > 0);
-    const tone: GridTone = r ? (r.correct ? "correct" : "wrong") : answered ? "done" : "blank";
-    return { position: it.position, tone, section: itemSection(it), label: `Câu ${it.position}${r ? (r.correct ? ", đúng" : ", sai") : ""}` };
+    const checkedTone = r && (r.correct ? "correct" : partialCount(r, answers.get(it.number)?.response) > 0 ? "partial" : "wrong");
+    const tone: GridTone = checkedTone ? checkedTone : answered ? "done" : "blank";
+    return { position: it.position, tone, section: itemSection(it), label: `Câu ${it.position}${checkedTone ? { correct: ", đúng", partial: ", đúng một phần", wrong: ", sai" }[checkedTone] : ""}` };
   });
 
+  const partial = reveal ? partialCount(reveal, cur.response) : 0;
+  const verdict = reveal && (reveal.correct
+    ? { text: "Chính xác!", box: "bg-ok-soft border-ok", ink: "text-ok" }
+    : partial > 0
+      ? { text: `${tfPartialLabel(partial, reveal.points)}.`, box: "bg-warn-bg border-warn-border", ink: "text-warn-ink" }
+      : { text: "Chưa đúng.", box: "bg-bad-bg border-bad", ink: "text-bad" });
+
   const question = (
     <>
@@ -258,16 +270,14 @@ function PracticeSession({ view }: { view: AttemptView }) {
       </section>
 
-      {reveal && (
+      {reveal && verdict && (
         <section
           aria-label="Kết quả kiểm tra"
-          className={`rounded-xl border-[1.5px] p-3.5 flex flex-col gap-2.5 ${
-            reveal.correct ? "bg-ok-soft border-ok" : "bg-bad-bg border-bad"
-          }`}
+          className={`rounded-xl border-[1.5px] p-3.5 flex flex-col gap-2.5 ${verdict.box}`}
         >
-          <span className={`flex items-center gap-2 text-[15px] font-extrabold ${reveal.correct ? "text-ok" : "text-bad"}`}>
+          <span className={`flex items-center gap-2 text-[15px] font-extrabold ${verdict.ink}`}>
             <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
               <path d={reveal.correct ? "M5 12l5 5L20 7" : "M6 6l12 12M18 6L6 18"} />
             </svg>
-            {reveal.correct ? "Chính xác!" : "Chưa đúng."} Đáp án: {answerText(reveal.answer, item.choices)}
+            {verdict.text} Đáp án: {answerText(reveal.answer, item.choices)}
           </span>
           {reveal.solution && reveal.solution.length > 0 && (
@@ -360,5 +370,5 @@ function PracticeSession({ view }: { view: AttemptView }) {
             onPick={goToPosition}
             top={<span className="text-[13px] font-bold text-navy">{`${done}/${total} câu đã kiểm tra`}</span>}
-            legend="Xanh lá: đúng · Đỏ: sai · Viền xanh: câu hiện tại"
+            legend="Xanh lá: đúng · Vàng: đúng một phần · Đỏ: sai · Viền xanh: câu hiện tại"
           />
         </div>
```

Sửa `apps/web/src/pages/student/Result.tsx`:

```diff
@@ -8,5 +8,5 @@ import { SectionBreak } from "../../components/student/SectionBreak";
 import { api, ApiError } from "../../lib/api";
 import { hasAnswer } from "../../lib/attempt-state";
-import { formatDayMonthTime, formatScore, itemSection } from "../../lib/format";
+import { formatDayMonthTime, formatScore, itemSection, tfPartialLabel } from "../../lib/format";
 import { studentError } from "../../lib/student-errors";
 
@@ -19,5 +19,10 @@ const statusOf = (q: ResultQuestion): Status =>
   q.type === "essay"
     ? !hasAnswer(q.response) && !(q.essay?.images.length ?? 0) ? "blank" : q.correct ? "correct" : q.points > 0 ? "partial" : "wrong"
-    : !hasAnswer(q.response) ? "blank" : q.correct ? "correct" : "wrong";
+    : !hasAnswer(q.response) ? "blank" : q.correct ? "correct" : (q.tfCorrect ?? 0) > 0 ? "partial" : "wrong";
+/** Chữ trạng thái đầy đủ; cụm đúng/sai đúng 1–3 ý kèm số ý và điểm. */
+const statusText = (q: ResultQuestion): string => {
+  const s = statusOf(q);
+  return s === "partial" && q.tfCorrect ? tfPartialLabel(q.tfCorrect, q.points) : STATUS_LABEL[s];
+};
 const STATUS_LABEL: Record<Status, string> = { correct: "Đúng", partial: "Một phần", wrong: "Sai", blank: "Bỏ trống" };
 const STATUS_COLOR: Record<Status, string> = { correct: "text-ok", partial: "text-warn-ink", wrong: "text-bad", blank: "text-muted" };
@@ -64,5 +69,5 @@ function Review({ q, full }: { q: ResultQuestion; full: boolean }) {
     <div className="border-t border-line-soft pt-2.5 flex flex-col gap-2">
       <span className="text-[13px] font-bold">
-        Câu {q.position} · <span className={STATUS_COLOR[s]}>{STATUS_LABEL[s]}</span>
+        Câu {q.position} · <span className={STATUS_COLOR[s]}>{statusText(q)}</span>
       </span>
       <div className="text-[13px] leading-[1.55]">
@@ -194,5 +199,5 @@ export function ReviewSection({ r }: { r: ResultView }) {
             </button>
           ) : (
-            <span className={cls} aria-label={`Câu ${q.position}: ${STATUS_LABEL[st]}`}>
+            <span className={cls} aria-label={`Câu ${q.position}: ${statusText(q)}`}>
               {q.position}
             </span>
```

Sửa `packages/core/src/api-types.ts`:

```diff
@@ -25,9 +25,9 @@ export type AttemptView = { attempt: { id: string; assignmentId: string; mode: A
 export type EssayResult = { text: string; images: EssayImage[]; review: { points: number; maxPoints: number;
   steps: { text: string; max: number; points: number }[]; comment: string | null } | null };
-export type ResultQuestion = StudentItem & { essay?: EssayResult; response: AnswerResponse | null; correct: boolean; points: number;
+export type ResultQuestion = StudentItem & { essay?: EssayResult; /** Số ý đúng (0..4), chỉ ở câu đúng/sai. */ tfCorrect?: number; response: AnswerResponse | null; correct: boolean; points: number;
   answer?: AnswerKey; accept?: string[]; solution?: Block[]; videoUrl?: string | null };
 export type ResultView = { attempt: { id: string; mode: AssignmentMode; startedAt: string; submittedAt: string;
   autoSubmitted: boolean; durationSeconds: number; score: number | null; status: "submitted" | "awaiting_review"; maxScore: number; examTitle: string; studentName: string };
-  summary: { correct: number; wrong: number; blank: number; /** Tự luận chấm được một phần điểm. */ partial?: number }; byTag: { tag: string; correct: number; total: number }[];
+  summary: { correct: number; wrong: number; blank: number; /** Tự luận được một phần điểm, hoặc cụm đúng/sai đúng 1–3 ý. */ partial?: number }; byTag: { tag: string; correct: number; total: number }[];
   reveal: "full" | "pending" | "score_only" | "awaiting_review"; revealAt: string | null; questions: ResultQuestion[] };
 export type StudentAssignment = { id: string; examTitle: string; mode: AssignmentMode; className: string | null;
```

Sửa `packages/core/src/grading.ts`:

```diff
@@ -19,4 +19,11 @@ export function isAutoGraded(type: string): boolean {
 }
 
+/** Số ý (0..4) trả lời đúng của một cụm đúng/sai; sai dạng hoặc bỏ trống là 0. */
+export function tfCorrectCount(answer: unknown, r: Response | null): number {
+  const tf = r != null && typeof r === "object" ? (r as { tf?: unknown }).tf : undefined;
+  if (!Array.isArray(tf) || tf.length !== 4 || !Array.isArray(answer)) return 0;
+  return answer.filter((a, i) => tf[i] === a).length;
+}
+
 export function gradeQuestion(
   q: QuestionInput,
@@ -32,8 +39,5 @@ export function gradeQuestion(
     }
     case "true_false": {
-      const tf = (r as { tf?: unknown }).tf;
-      if (!Array.isArray(tf) || tf.length !== 4) return WRONG;
-      let k = 0;
-      for (let i = 0; i < 4; i++) if (tf[i] === q.answer[i]) k++;
+      const k = tfCorrectCount(q.answer, r);
       if (k === 0) return WRONG;
       return { correct: k === 4, points: tfScale[k - 1]! * pts };
```

- [ ] **Step 4: Chạy lại, phải xanh**

```bash
pnpm --filter @ttc/core test
pnpm --filter @ttc/api exec vitest run test/thptqg.test.ts test/practice-result.test.ts test/guest-attempt.test.ts test/essay-review.test.ts
pnpm --filter @ttc/web exec vitest run test/Result.test.tsx test/Practice.test.tsx test/StudentEssay.test.tsx test/GuestResult.test.tsx
pnpm -r typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/attempts/result.ts apps/api/test/thptqg.test.ts apps/web/src/components/student/QuestionGridPanel.tsx apps/web/src/lib/format.ts apps/web/src/pages/student/Practice.tsx apps/web/src/pages/student/Result.tsx apps/web/test/Practice.test.tsx apps/web/test/Result.test.tsx packages/core/src/api-types.ts packages/core/src/grading.ts packages/core/test/grading.test.ts
git commit -m "fix: show partly right true/false clusters as partial with count and points" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 5: Đăng xuất ở đầu trang

**Files:**
- Modify: `apps/web/src/components/TeacherSidebar.tsx`
- Modify: `apps/web/src/pages/student/Account.tsx`
- Modify: `apps/web/test/Layout.test.tsx`
- Modify: `apps/web/test/student-home.test.tsx`
- Modify: `docs/design/GvSidebar.dc.html`
- Modify: `docs/design/HsTaiKhoan.dc.html`

**Interfaces:**
```ts
// Không đổi kiểu. TeacherSidebar giữ nguyên props (onLogout); chỉ đổi vị trí nút.
```

- [ ] **Step 1: Viết test (chưa sửa mã nguồn)**

Sửa `apps/web/test/Layout.test.tsx`:

```diff
@@ -41,4 +41,13 @@ describe("Teacher layout (protected)", () => {
   });
 
+  it("puts Đăng xuất above every menu item (no scrolling to log out)", async () => {
+    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } } });
+    renderRoute("/teacher");
+    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
+    const logout = within(nav).getByRole("button", { name: "Đăng xuất" });
+    const first = within(nav).getByRole("link", { name: "Tổng quan" });
+    expect(logout.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
+  });
+
   it("marks the active item from the route", async () => {
     mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /exams": { json: { items: [] } } });
```

Sửa `apps/web/test/student-home.test.tsx`:

```diff
@@ -254,4 +254,19 @@ describe("account", () => {
   });
 
+  it("logs out from the page header", async () => {
+    const api = mockApi({
+      "GET /auth/me": { json: { user: student } },
+      "GET /public/config": { json: { zaloUrl: null } },
+      "GET /me/classes": { json: [] },
+      "POST /auth/logout": { status: 204 },
+    });
+    const { router } = renderRoute("/me");
+    const header = (await screen.findByRole("heading", { name: "Nguyễn Minh Anh" })).closest("header")!;
+    expect(screen.getAllByRole("button", { name: "Đăng xuất" })).toHaveLength(1);
+    fireEvent.click(within(header).getByRole("button", { name: "Đăng xuất" }));
+    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
+    expect(api.to("POST", "/auth/logout")).toHaveLength(1);
+  });
+
   it("maps join errors", async () => {
     mockApi({
```

- [ ] **Step 2: Chạy, phải đỏ**

```bash
pnpm --filter @ttc/web exec vitest run test/Layout.test.tsx test/student-home.test.tsx
```
Mong đợi: đỏ ở "puts Đăng xuất above every menu item" và "logs out from the page header".

- [ ] **Step 3: Sửa mã nguồn**

Sửa `apps/web/src/components/TeacherSidebar.tsx`:

```diff
@@ -76,4 +76,11 @@ export function TeacherSidebar({
         </span>
       </Link>
+      <button
+        type="button"
+        onClick={onLogout}
+        className={`${ITEM} w-full justify-center bg-transparent border border-side-label text-side-text font-semibold hover:text-white`}
+      >
+        Đăng xuất
+      </button>
       {GROUPS.map((g) => (
         <div key={g.label} className="flex flex-col gap-0.5">
@@ -95,12 +102,4 @@ export function TeacherSidebar({
         </div>
       ))}
-      <div className="flex-1" />
-      <button
-        type="button"
-        onClick={onLogout}
-        className={`${ITEM} w-full text-left bg-transparent border-none text-side-text hover:text-white`}
-      >
-        Đăng xuất
-      </button>
     </nav>
   );
```

Sửa `apps/web/src/pages/student/Account.tsx`:

```diff
@@ -55,5 +55,5 @@ export default function Account() {
       <header className="bg-navy text-white px-4 pt-7 pb-[22px] flex items-center gap-3.5">
         <span className="w-16 h-16 rounded-full bg-white text-navy text-[22px] font-extrabold flex items-center justify-center">{initials(user.displayName)}</span>
-        <div className="flex flex-col gap-[3px]">
+        <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
           <h1 className="m-0 text-[19px] font-extrabold">{user.displayName}</h1>
           <span className="text-[13px] text-side-sub">
@@ -61,4 +61,11 @@ export default function Account() {
           </span>
         </div>
+        <button
+          type="button"
+          onClick={() => logout.mutate()}
+          className="flex-none min-h-11 px-3.5 rounded-[10px] bg-transparent border border-side-sub text-white text-sm font-semibold"
+        >
+          Đăng xuất
+        </button>
       </header>
       <div className="flex-1 overflow-auto px-4 py-3.5 flex flex-col gap-3.5 bg-bg">
@@ -119,12 +126,4 @@ export default function Account() {
           )}
         </section>
-
-        <button
-          type="button"
-          onClick={() => logout.mutate()}
-          className="flex items-center justify-center min-h-[50px] rounded-xl bg-white border border-border text-bad text-[15px] font-bold"
-        >
-          Đăng xuất
-        </button>
       </div>
     </div>
```

Sửa `docs/design/GvSidebar.dc.html`:

```diff
@@ -19,4 +19,5 @@ body{margin:0}
     <div style="display: flex; flex-direction: column"><span style="font-size: 14px; font-weight: 700">Toán Thực Chiến</span><span style="font-size: 11px; color: #B9D3E0">Thầy Long · Giáo viên</span></div>
   </div>
+  <a href="Main.dc.html" style="display: flex; align-items: center; justify-content: center; min-height: 44px; box-sizing: border-box; text-decoration: none; border: 1px solid #8FB3C7; border-radius: 8px; padding: 9px 12px; font-size: 14px; font-weight: 600; color: #D3E4EC">Đăng xuất</a>
   <sc-for list="{{groups}}" as="g" hint-placeholder-count="4">
     <span style="font-size: 11px; font-weight: 600; color: #8FB3C7; padding: 12px 12px 4px; letter-spacing: 0.04em">{{g.label}}</span>
@@ -25,6 +26,4 @@ body{margin:0}
     </sc-for>
   </sc-for>
-  <div style="flex: 1"></div>
-  <a href="Main.dc.html" style="display: block; text-decoration: none; border-radius: 8px; padding: 9px 12px; font-size: 14px; color: #D3E4EC">Đăng xuất</a>
 </nav>
 </x-dc>
```

Sửa `docs/design/HsTaiKhoan.dc.html`:

```diff
@@ -18,8 +18,9 @@ a{color:#1F6FB2;text-decoration:none}a:hover{color:#0B4F6C}
   <header style="background: #073B52; color: #FFFFFF; padding: 28px 16px 22px; display: flex; align-items: center; gap: 14px">
     <span style="width: 64px; height: 64px; border-radius: 50%; background: #FFFFFF; color: #073B52; font-size: 22px; font-weight: 800; display: flex; align-items: center; justify-content: center">MA</span>
-    <div style="display: flex; flex-direction: column; gap: 3px">
+    <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px">
       <h1 style="margin: 0; font-size: 19px; font-weight: 800">Nguyễn Minh Anh</h1>
       <span style="font-size: 13px; color: #B9D3E0">0912 345 678 · Mã HS: TTC-0142</span>
     </div>
+    <a href="Main.dc.html" style="flex: none; display: flex; align-items: center; min-height: 44px; box-sizing: border-box; padding: 0 14px; border: 1px solid #B9D3E0; border-radius: 10px; color: #FFFFFF; font-size: 14px; font-weight: 600; text-decoration: none">Đăng xuất</a>
   </header>
   <main style="flex: 1; overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 14px">
@@ -35,5 +36,4 @@ a{color:#1F6FB2;text-decoration:none}a:hover{color:#0B4F6C}
       <a href="#" style="display: flex; justify-content: space-between; align-items: center; min-height: 52px; color: #1B2730; font-size: 14px">Liên hệ thầy (Zalo)<span style="color: #52646F">›</span></a>
     </section>
-    <a href="Main.dc.html" style="display: flex; align-items: center; justify-content: center; min-height: 50px; border-radius: 12px; background: #FFFFFF; border: 1px solid #C3D2DA; color: #A3341F; font-size: 15px; font-weight: 700">Đăng xuất</a>
   </main>
   <dc-import name="HsTabBar" active="me" hint-size="390px,70px"></dc-import>
```

- [ ] **Step 4: Chạy lại, phải xanh**

```bash
pnpm --filter @ttc/web exec vitest run test/Layout.test.tsx test/student-home.test.tsx
pnpm test
pnpm typecheck
pnpm build
```

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/TeacherSidebar.tsx apps/web/src/pages/student/Account.tsx apps/web/test/Layout.test.tsx apps/web/test/student-home.test.tsx docs/design/GvSidebar.dc.html docs/design/HsTaiKhoan.dc.html
git commit -m "feat(web): move logout to the top of the account page and teacher menu" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

## Kiểm lại theo yêu cầu nghiệm thu

| Yêu cầu | Test |
| --- | --- |
| Ba phần liên tiếp, chỉ trộn trong phần | `attempts.test.ts` 500 seed; `thptqg.test.ts` |
| Tải lại, nộp, xem lại (học sinh và thầy) cùng thứ tự | `thptqg.test.ts` |
| 10/12 = 2,50; cụm 0, 1, 2, 3 ý = 0,85; 4/6 = 2,00; tổng 5,35; đúng hết 10,00 | `thptqg.test.ts` |
| Giữ thứ tự PDF, giữ A–D | `thptqg.test.ts` "PDF order" |
| Điểm thi thử không vào bảng điểm lớp | `thptqg.test.ts` "all correct…"; đã có sẵn trong `catalog-items.test.ts` |
| Cụm HSA liền nhau, đúng thứ tự, số hiển thị liền nhau | đã có trong `attempts.test.ts` (500 và 200 seed); thêm ca cụm nhiều loại câu |

## Không làm trong đợt này

- "Theo chuyên đề" và "% đúng" trong thống kê vẫn tính cụm đúng một phần là chưa đúng. Ghi chú của thầy không yêu cầu đổi.
- Link khách đã tạo giữ cấu hình trộn lúc tạo (vẫn được sửa lỗi trộn giữa phần). Chỉ link mới theo công tắc mới.
- Đề xen kẽ loại câu vẫn trộn toàn đề khi bật trộn; muốn giữ thứ tự thì tắt trộn câu.
