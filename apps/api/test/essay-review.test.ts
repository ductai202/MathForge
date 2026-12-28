import { strFromU8, unzipSync } from "fflate";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { finalizeExpired } from "../src/attempts/finalize";
import { attempts, essayReviews, exams, questionRevisions, questions } from "../src/db/schema";
import { buildGradeInput } from "../src/grading/run";
import { aiSecrets } from "../src/grading/secrets";
import { seedEssayExam, type EssayFx } from "./essay-fixture";
import { createHarness, type Harness } from "./harness";
import { j } from "./helpers";

let h: Harness;
let fx: EssayFx;

beforeEach(async () => {
  h = await createHarness();
  fx = await seedEssayExam(h);
});

async function submitWithEssay(f: EssayFx = fx, cookie = f.s.cookie) {
  const a = await f.startAttempt(cookie);
  await h.req("PUT", `/attempts/${a}/answers`, { cookie, body: { answers: [{ number: 1, response: { choice: "A" } }, { number: 2, response: { essay: "MA + MC = 2MO" } }] } });
  const img = f.jpeg(10, 10);
  await h.req("PUT", `/attempts/${a}/essay-images?number=2`, { cookie, raw: img as BodyInit, type: "image/jpeg", headers: { "content-length": String(img.byteLength) } });
  return { a, submit: await j(await h.req("POST", `/attempts/${a}/submit`, { cookie })) };
}
const confirm = (a: string, n: number, steps: number[], comment: string | null = null, cookie = fx.t.cookie) =>
  h.req("PUT", `/teacher/essays/${a}/${n}`, { cookie, body: { steps, comment } });

function sheetText(buf: ArrayBuffer): string {
  const files = unzipSync(new Uint8Array(buf));
  return Object.entries(files).filter(([k]) => k.startsWith("xl/")).map(([, v]) => strFromU8(v)).join("\n");
}

describe("awaiting review", () => {
  it("submits into awaiting_review with no score; a blank essay is confirmed at 0 automatically", async () => {
    const { a, submit } = await submitWithEssay();
    expect(submit).toMatchObject({ status: "awaiting_review", score: null, maxScore: 4 });
    const rows = await h.db.select().from(essayReviews).where(eq(essayReviews.attemptId, a)).orderBy(essayReviews.questionNumber);
    expect(rows.map((r) => [r.questionNumber, r.status, r.points])).toEqual([[2, "pending", null], [3, "confirmed", 0]]);
    const [att] = await h.db.select().from(attempts).where(eq(attempts.id, a));
    expect([att!.status, att!.score]).toEqual(["awaiting_review", null]);
    expect((await j(await h.req("POST", `/attempts/${a}/submit`, { cookie: fx.s.cookie })))).toMatchObject({ status: "awaiting_review", score: null }); // idempotent
  });
  it("an essay with only images is pending too", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    const img = fx.jpeg(10, 10);
    await h.req("PUT", `/attempts/${a}/essay-images?number=3`, { cookie: fx.s.cookie, raw: img as BodyInit, type: "image/jpeg", headers: { "content-length": String(img.byteLength) } });
    expect(await j(await h.req("POST", `/attempts/${a}/submit`, { cookie: fx.s.cookie }))).toMatchObject({ status: "awaiting_review" });
    const rows = await h.db.select().from(essayReviews).where(eq(essayReviews.attemptId, a)).orderBy(essayReviews.questionNumber);
    expect(rows.map((r) => [r.questionNumber, r.status])).toEqual([[2, "confirmed"], [3, "pending"]]);
  });
  it("auto-finalize by cron also lands in awaiting_review", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    await h.req("PUT", `/attempts/${a}/answers`, { cookie: fx.s.cookie, body: { answers: [{ number: 2, response: { essay: "bài làm" } }] } });
    h.clock.now = new Date(h.clock.now.getTime() + 46 * 60_000 + 31_000);
    expect(await finalizeExpired(h.db, {}, h.clock.now)).toBe(1);
    const [att] = await h.db.select().from(attempts).where(eq(attempts.id, a));
    expect([att!.status, att!.score, att!.autoSubmitted]).toEqual(["awaiting_review", null, true]);
  });
  it("an exam whose essays are all blank is submitted directly", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    await h.req("PUT", `/attempts/${a}/answers`, { cookie: fx.s.cookie, body: { answers: [{ number: 1, response: { choice: "A" } }] } });
    expect(await j(await h.req("POST", `/attempts/${a}/submit`, { cookie: fx.s.cookie }))).toMatchObject({ status: "submitted", score: 1, maxScore: 4 });
  });
});

describe("unconfirmed attempts are never counted", () => {
  it("scores, export, question stats, overview, averages, student stats and history show no score until confirmed", async () => {
    const { a } = await submitWithEssay();
    const asgId = fx.assignmentId;
    const scores = await j(await h.req("GET", `/assignments/${asgId}/scores`, { cookie: fx.t.cookie }));
    const row = scores.rows.find((r: any) => r.studentId === fx.s.id);
    expect([row.score, row.pendingReview, scores.stats.submitted, scores.stats.awaitingReview, scores.stats.avgScore]).toEqual([null, true, 0, 1, null]);
    expect((await j(await h.req("GET", `/assignments/${asgId}/question-stats`, { cookie: fx.t.cookie }))).counted).toBe(0);
    const overview = await j(await h.req("GET", "/teacher/overview", { cookie: fx.t.cookie }));
    expect([overview.submissions7d, overview.todos.pendingEssays]).toEqual([0, 1]);
    expect((await j(await h.req("GET", "/classes", { cookie: fx.t.cookie })))[0].avg10).toBeNull();
    expect((await j(await h.req("GET", `/classes/${fx.classId}`, { cookie: fx.t.cookie }))).members.find((m: any) => m.userId === fx.s.id).avg10).toBeNull();
    const me = await j(await h.req("GET", "/me/stats", { cookie: fx.s.cookie }));
    expect([me.avg10, me.doneCount]).toEqual([null, 0]);
    expect((await j(await h.req("GET", "/me/attempts", { cookie: fx.s.cookie })))[0]).toMatchObject({ attemptId: a, status: "awaiting_review", score: null, hasEssay: true });
    expect((await j(await h.req("GET", "/me/assignments", { cookie: fx.s.cookie })))[0]).toMatchObject({ state: "done", pendingReview: true, best: null });
    const xlsx = await h.req("GET", `/assignments/${asgId}/export`, { cookie: fx.t.cookie });
    expect(sheetText(await xlsx.arrayBuffer())).toContain("Chờ chấm");

    expect((await confirm(a, 2, [0.75, 0.75, 0.25], "Em nhớ ghi dấu vectơ ở kết luận.")).status).toBe(200);
    const after = await j(await h.req("GET", `/assignments/${asgId}/scores`, { cookie: fx.t.cookie }));
    expect(after.rows.find((r: any) => r.studentId === fx.s.id)).toMatchObject({ score: 2.75, pendingReview: false });
    expect(after.stats).toMatchObject({ submitted: 1, awaitingReview: 0 });
    expect((await j(await h.req("GET", "/me/stats", { cookie: fx.s.cookie }))).doneCount).toBe(1);
    expect((await j(await h.req("GET", "/teacher/overview", { cookie: fx.t.cookie }))).todos.pendingEssays).toBe(0);
    const qs = await j(await h.req("GET", `/assignments/${asgId}/question-stats`, { cookie: fx.t.cookie }));
    expect(qs.counted).toBe(1);
    expect(qs.questions.find((q: any) => q.number === 2)).toMatchObject({ type: "essay", counted: 1, correct: 0, commonWrong: null });
  });
  it("regrading an objective question does not set a score on an awaiting attempt; confirm uses the new key", async () => {
    const { a } = await submitWithEssay();
    await h.req("PATCH", `/exams/${fx.examId}/questions/1`, { cookie: fx.t.cookie, body: { answer: "B", regrade: true } });
    expect((await h.db.select().from(attempts).where(eq(attempts.id, a)))[0]!.score).toBeNull();
    await confirm(a, 2, [0.75, 0.75, 0.5]);
    expect((await h.db.select().from(attempts).where(eq(attempts.id, a)))[0]!.score).toBe(2);
  });
});

describe("confirming", () => {
  it("validates steps against the rubric and owner", async () => {
    const { a } = await submitWithEssay();
    for (const steps of [[0.75, 0.75], [1, 0.75, 0.5], [0.3, 0.75, 0.5], [-0.25, 0.75, 0.5]]) expect((await confirm(a, 2, steps)).status).toBe(400);
    expect((await confirm(a, 2, [0.75, 0.75, 0.5], "x".repeat(1001))).status).toBe(400);
    expect((await confirm(a, 2, [0.75, 0.75, 0.5], null, fx.t2.cookie)).status).toBe(404);
    expect((await confirm(a, 1, [1])).status).toBe(404); // not an essay
    expect((await h.req("PUT", `/teacher/essays/${a}/2`, { cookie: fx.s.cookie, body: { steps: [0, 0, 0] } })).status).toBe(403);
  });
  it("re-confirming a finalized essay recalculates the score", async () => {
    const { a } = await submitWithEssay();
    await confirm(a, 2, [0.75, 0.75, 0.5]);
    await confirm(a, 2, [0.5, 0.5, 0]);
    expect((await h.db.select().from(attempts).where(eq(attempts.id, a)))[0]).toMatchObject({ status: "submitted", score: 2 });
  });
  it("refuses an attempt that is still in progress", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    await h.db.insert(essayReviews).values({ attemptId: a, questionNumber: 2 });
    expect(await j(await confirm(a, 2, [0, 0, 0]))).toEqual({ error: "attempt_open" });
  });
});

describe("student result", () => {
  it("awaiting: only the submitted essay, no score, no answers", async () => {
    const { a } = await submitWithEssay();
    const r = await j(await h.req("GET", `/attempts/${a}/result`, { cookie: fx.s.cookie }));
    expect(r).toMatchObject({ reveal: "awaiting_review", attempt: { score: null, status: "awaiting_review" } });
    expect(r.questions.map((q: any) => q.number)).toEqual([2, 3]);
    expect(r.questions[0].essay).toMatchObject({ text: "MA + MC = 2MO", review: null });
    expect(r.questions[0].essay.images).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("rubric");
    expect(JSON.stringify(r)).not.toContain("Lời giải tham khảo");
  });
  it("awaiting: an essay already confirmed is still hidden from the student until every essay is", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    await h.req("PUT", `/attempts/${a}/answers`, { cookie: fx.s.cookie, body: { answers: [{ number: 2, response: { essay: "bài 2" } }, { number: 3, response: { essay: "bài 3" } }] } });
    await h.req("POST", `/attempts/${a}/submit`, { cookie: fx.s.cookie });
    expect((await confirm(a, 2, [0.75, 0.75, 0.5], "Tốt lắm")).status).toBe(200);
    const r = await j(await h.req("GET", `/attempts/${a}/result`, { cookie: fx.s.cookie }));
    expect(r.attempt).toMatchObject({ status: "awaiting_review", score: null });
    expect(r.questions.map((q: any) => q.essay.review)).toEqual([null, null]);
    expect(JSON.stringify(r)).not.toContain("Tốt lắm");
    expect(r.questions.every((q: any) => q.points === 0 && q.correct === false)).toBe(true);
    // Giáo viên vẫn thấy đủ.
    const t = await j(await h.req("GET", `/attempts/${a}/result`, { cookie: fx.t.cookie }));
    expect(t.questions.find((q: any) => q.number === 2).essay.review).toMatchObject({ points: 2, comment: "Tốt lắm" });
  });
  it("confirmed: steps with rubric text, points and the teacher comment", async () => {
    const { a } = await submitWithEssay();
    await confirm(a, 2, [0.75, 0.75, 0.25], "Em nhớ ghi dấu vectơ ở kết luận.");
    const r = await j(await h.req("GET", `/attempts/${a}/result`, { cookie: fx.s.cookie }));
    expect(r.attempt).toMatchObject({ score: 2.75, status: "submitted" });
    // 1.75/2 là một phần, không phải sai; câu 3 chưa làm là bỏ trống.
    expect(r.summary).toEqual({ correct: 1, partial: 1, wrong: 0, blank: 1 });
    expect(r.questions.find((q: any) => q.number === 2).essay.review).toEqual({
      points: 1.75, maxPoints: 2, comment: "Em nhớ ghi dấu vectơ ở kết luận.",
      steps: [{ text: expect.any(String), max: 0.75, points: 0.75 }, { text: expect.any(String), max: 0.75, points: 0.75 }, { text: expect.any(String), max: 0.5, points: 0.25 }],
    });
  });
  it("the teacher sees the awaiting attempt in full, without a score", async () => {
    const { a } = await submitWithEssay();
    const r = await j(await h.req("GET", `/attempts/${a}/result`, { cookie: fx.t.cookie }));
    expect(r).toMatchObject({ reveal: "full", attempt: { score: null, status: "awaiting_review" } });
    expect(r.questions).toHaveLength(3);
  });
});

describe("teacher queue", () => {
  it("lists pending essays newest first with class name, paginates, filters by class, hides other teachers", async () => {
    const first = await submitWithEssay();
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const second = await submitWithEssay(fx, fx.s2.cookie);
    const q = await j(await h.req("GET", "/teacher/essays?status=pending", { cookie: fx.t.cookie }));
    expect(q.pendingTotal).toBe(2);
    expect(q.rows.map((r: any) => [r.attemptId, r.number])).toEqual([[second.a, 2], [first.a, 2]]);
    expect(q.rows[0]).toMatchObject({ className: "Lớp 10A9 Bí Mật", ai: "none", maxPoints: 2, status: "pending", points: null, studentName: "Trần Thị Khác" });
  });
  it("pages without overlap and filters by class and owner", async () => {
    const a = await submitWithEssay();
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const b = await submitWithEssay(fx, fx.s2.cookie);
    const { essayQueue } = await import("../src/essays/review");
    const p1 = await essayQueue(h.db, fx.t.id, { status: "pending", classId: null, cursor: null }, 1);
    expect(p1.rows.map((r) => r.attemptId)).toEqual([b.a]);
    const p2 = await essayQueue(h.db, fx.t.id, { status: "pending", classId: null, cursor: p1.nextCursor }, 1);
    expect(p2.rows.map((r) => r.attemptId)).toEqual([a.a]);
    expect(p2.nextCursor).toBeNull();
    const own = await j(await h.req("GET", `/teacher/essays?status=pending&classId=${fx.classId}`, { cookie: fx.t.cookie }));
    expect(own.rows).toHaveLength(2);
    const other = await j(await h.req("GET", `/teacher/essays?status=pending&classId=${fx.classId}`, { cookie: fx.t2.cookie }));
    expect(other).toMatchObject({ rows: [], pendingTotal: 0 });
    expect((await h.req("GET", `/teacher/essays/${a.a}/2`, { cookie: fx.t2.cookie })).status).toBe(404);
    expect((await h.req("GET", "/teacher/essays?status=xyz", { cookie: fx.t.cookie })).status).toBe(400);
    expect((await h.req("GET", "/teacher/essays?status=confirmed", { cookie: fx.t.cookie })).status).toBe(200);
  });
  it("detail shows rubric, solution, typed text, images and queue position", async () => {
    const first = await submitWithEssay();
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const second = await submitWithEssay(fx, fx.s2.cookie);
    const d = await j(await h.req("GET", `/teacher/essays/${first.a}/2`, { cookie: fx.t.cookie }));
    expect(d.question.rubric).toHaveLength(3);
    expect(d.question.maxPoints).toBe(2);
    expect(d.question.solution).not.toBeNull();
    expect(d.answer.text).toBe("MA + MC = 2MO");
    expect(d.answer.images[0].url).toMatch(/^\/api\/v1\/essay-images\//);
    expect(d.position).toEqual({ index: 2, total: 2, prev: { attemptId: second.a, number: 2 }, next: null });
    expect(d).toMatchObject({ aiAvailable: false, studentName: "Nguyễn Văn Bí Mật", className: "Lớp 10A9 Bí Mật", review: { status: "pending" }, ai: { status: "none", error: null } });
  });
  it("rubric is editable until any attempt exists (even one still in progress)", async () => {
    const edit = (steps: unknown) => h.req("PATCH", `/exams/${fx.examId}/questions/3`, { cookie: fx.t.cookie, body: { rubric: steps } });
    const r = await edit([{ text: "a", points: 0.5 }, { text: "b", points: 0.5 }]);
    expect(r.status).toBe(200);
    expect((await j(r)).question).toMatchObject({ points: 1, rubric: [{ points: 0.5 }, { points: 0.5 }] });
    expect((await h.req("PATCH", `/exams/${fx.examId}/questions/1`, { cookie: fx.t.cookie, body: { rubric: [{ text: "a", points: 1 }] } })).status).toBe(400);
    expect((await h.req("PATCH", `/exams/${fx.examId}/questions/2`, { cookie: fx.t.cookie, body: { answer: "A" } })).status).toBe(400);
    await fx.startAttempt(fx.s.cookie); // đang làm dở, chưa có review nào
    const locked = await edit([{ text: "a", points: 1 }]);
    expect([locked.status, await j(locked)]).toEqual([409, { error: "rubric_locked" }]);
    expect((await h.req("PATCH", `/exams/${fx.examId}/questions/2`, { cookie: fx.t.cookie, body: { rubric: [{ text: "z", points: 2 }] } })).status).toBe(409);
  });
});

describe("library badge", () => {
  it("shows the essay badge for exams with essays", async () => {
    const { catalogItems, catalogNodes } = await import("../src/db/schema");
    const [n] = await h.db.insert(catalogNodes).values({ teacherId: fx.t.id, track: "toan10", title: "Ôn", searchText: "on" }).returning({ id: catalogNodes.id });
    await h.db.insert(catalogItems).values({ nodeId: n!.id, examId: fx.examId, purpose: "graded", searchText: "de" });
    const items = await j(await h.req("GET", `/catalog/nodes/${n!.id}/items`, { cookie: fx.t.cookie }));
    expect(items[0].badge).toBe("TỰ LUẬN");
  });
});

describe("pinned essay revision", () => {
  it("GET /teacher/essays/:attempt/2 and buildGradeInput keep the pinned prompt after question content changes", async () => {
    const { a } = await submitWithEssay();
    const [ex] = await h.db.select().from(exams).where(eq(exams.id, fx.examId));
    const [q2] = await h.db.select().from(questions).where(and(eq(questions.examId, fx.examId), eq(questions.number, 2)));
    await h.db.insert(questionRevisions).values({
      questionId: q2!.id,
      lastRevision: ex!.revision,
      content: q2!.content,
      choices: q2!.choices,
      statements: q2!.statements,
      answer: q2!.answer,
      accept: q2!.accept,
      solution: q2!.solution,
      replacedAt: h.clock.now,
      replacedBy: fx.t.id,
    });
    await h.db
      .update(questions)
      .set({ content: [{ type: "text", text: "Đề tự luận mới" }] })
      .where(eq(questions.id, q2!.id));
    await h.db.update(exams).set({ revision: ex!.revision + 1 }).where(eq(exams.id, fx.examId));

    const d = await j(await h.req("GET", `/teacher/essays/${a}/2`, { cookie: fx.t.cookie }));
    expect(d.question.content).toEqual(q2!.content);

    const built = await buildGradeInput(
      h.db,
      { attemptId: a, number: 2 },
      { secrets: aiSecrets("test-secret-test-secret-test-secret-0123456789")!, origin: "https://ttc.example.com", now: h.clock.now },
    );
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.input.text).toContain("Chứng minh MA + MB + MC + MD = 4MO");
      expect(built.input.text).not.toContain("Đề tự luận mới");
    }
  });
});
