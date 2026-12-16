import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attempts } from "../src/db/schema";
import { createHarness, deepKeys, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

const T0 = new Date("2026-12-16T10:00:00Z");
const MIN = 60_000;
const SECRET = ["answer", "accept", "solution", "videoUrl"];

let h: Harness;
let T: { id: string; cookie: string };
let n = 0;
beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
});
beforeEach(() => {
  h.clock.now = new Date(T0);
});

async function setup(cfg: Record<string, unknown> = {}, bundleTweak?: (b: ReturnType<typeof makeBundle>) => void) {
  const code = `pr-${++n}`;
  const bundle = makeBundle(code);
  bundleTweak?.(bundle);
  const { examId } = await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: bundle }));
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
  const s = await seedStudent(h.db);
  const cls = await seedClass(h.db, T.id, { code: `PR-${n}`, members: [{ userId: s.id, status: "active" }] });
  const r = await h.req("POST", "/assignments", {
    cookie: T.cookie,
    body: {
      examId,
      mode: "practice",
      maxAttempts: 3,
      shuffleQuestions: false,
      shuffleChoices: false,
      reveal: "after_submit",
      targets: { classIds: [cls.id], studentIds: [] },
      ...cfg,
    },
  });
  expect(r.status).toBe(201);
  const a = await j(r);
  const cookie = await h.loginWith(s.username, s.password);
  return { assignmentId: a.id as string, student: s, cookie };
}

const start = async (id: string, cookie: string) => (await j(await h.req("POST", `/me/assignments/${id}/attempts`, { cookie }))).attemptId as string;
const view = async (id: string, cookie: string) => j(await h.req("GET", `/attempts/${id}`, { cookie }));
const save = (id: string, cookie: string, answers: unknown[]) => h.req("PUT", `/attempts/${id}/answers`, { cookie, body: { answers } });
const check = (id: string, cookie: string, number: number, response: unknown) =>
  h.req("POST", `/attempts/${id}/check`, { cookie, body: { number, response } });
const submit = (id: string, cookie: string) => h.req("POST", `/attempts/${id}/submit`, { cookie });
const result = (id: string, cookie: string) => h.req("GET", `/attempts/${id}/result`, { cookie });

describe("check", () => {
  it("reveals one question, one-shot, then locks the response", async () => {
    const { assignmentId, cookie } = await setup();
    const id = await start(assignmentId, cookie);
    const r = await check(id, cookie, 1, { choice: "B" });
    expect(r.status).toBe(200);
    const b = await j(r);
    expect(b).toMatchObject({ number: 1, correct: true, answer: "B" });
    expect(b.solution).toBeTruthy();
    const again = await check(id, cookie, 1, { choice: "A" });
    expect(again.status).toBe(409);
    expect((await j(again)).error).toBe("already_checked");
    const put = await save(id, cookie, [{ number: 1, response: { choice: "A" } }]);
    expect(put.status).toBe(409);
    expect((await j(put)).error).toBe("already_checked");
    const v = await view(id, cookie);
    expect(v.checked).toHaveLength(1);
    expect(v.checked[0].number).toBe(1);
    // câu khác chưa bị lộ
    expect(JSON.stringify(v.items)).not.toContain("solution");
  });

  it("400 not_practice on a test assignment", async () => {
    const { assignmentId, cookie } = await setup({ mode: "test" });
    const id = await start(assignmentId, cookie);
    const r = await check(id, cookie, 1, { choice: "B" });
    expect(r.status).toBe(400);
    expect((await j(r)).error).toBe("not_practice");
  });

  it("rejects bad input and other students' attempts", async () => {
    const a = await setup();
    const id = await start(a.assignmentId, a.cookie);
    expect((await check(id, a.cookie, 99, { choice: "B" })).status).toBe(400);
    expect((await check(id, a.cookie, 1, { choice: "Z" })).status).toBe(400);
    expect((await check(id, a.cookie, 1, null)).status).toBe(400);
    const other = await setup();
    expect((await check(id, other.cookie, 1, { choice: "B" })).status).toBe(404);
  });
});

describe("result reveal rules", () => {
  it("after_submit gives full with answers", async () => {
    const { assignmentId, cookie } = await setup({ mode: "test", reveal: "after_submit" });
    const id = await start(assignmentId, cookie);
    await save(id, cookie, [{ number: 1, response: { choice: "B" } }]);
    expect((await result(id, cookie)).status).toBe(409);
    await submit(id, cookie);
    const r = await j(await result(id, cookie));
    expect(r.reveal).toBe("full");
    expect(r.questions[0].answer).toBe("B");
    expect(r.attempt.studentName).toBeTruthy();
  });

  it("practice result is full", async () => {
    const { assignmentId, cookie } = await setup({ reveal: "never" });
    const id = await start(assignmentId, cookie);
    await submit(id, cookie);
    expect((await j(await result(id, cookie))).reveal).toBe("full");
  });

  it("after_due is pending before dueAt (no secrets), full after", async () => {
    const due = new Date(T0.getTime() + 60 * MIN);
    const { assignmentId, cookie } = await setup({ mode: "test", reveal: "after_due", dueAt: due.toISOString() });
    const id = await start(assignmentId, cookie);
    await save(id, cookie, [{ number: 1, response: { choice: "B" } }]);
    await submit(id, cookie);
    const r = await j(await result(id, cookie));
    expect(r.reveal).toBe("pending");
    expect(r.revealAt).toBe(due.toISOString());
    expect(r.questions).toHaveLength(3);
    expect(r.questions[0]).toMatchObject({ response: { choice: "B" }, correct: true });
    const keys = deepKeys(r);
    for (const k of SECRET) expect(keys.has(k)).toBe(false);
    h.clock.now = due;
    const r2 = await j(await result(id, cookie));
    expect(r2.reveal).toBe("full");
    expect(r2.questions[0].answer).toBe("B");
  });

  it("never gives score_only with correct summary, but teacher sees full", async () => {
    const { assignmentId, cookie } = await setup({ mode: "test", reveal: "never" });
    const id = await start(assignmentId, cookie);
    await save(id, cookie, [{ number: 1, response: { choice: "B" } }]);
    await submit(id, cookie);
    const r = await j(await result(id, cookie));
    expect(r.reveal).toBe("score_only");
    expect(r.questions).toEqual([]);
    expect(r.summary).toEqual({ correct: 1, wrong: 0, blank: 2 });
    for (const k of SECRET) expect(deepKeys(r).has(k)).toBe(false);
    const t = await h.req("GET", `/attempts/${id}/result`, { cookie: T.cookie });
    expect(t.status).toBe(200);
    const tb = await j(t);
    expect(tb.reveal).toBe("full");
    expect(tb.questions[0].answer).toBe("B");
  });

  it("another student or another teacher gets 404", async () => {
    const a = await setup({ mode: "test" });
    const id = await start(a.assignmentId, a.cookie);
    await submit(id, a.cookie);
    const other = await setup({ mode: "test" });
    expect((await result(id, other.cookie)).status).toBe(404);
    const T2 = await h.login();
    expect((await h.req("GET", `/attempts/${id}/result`, { cookie: T2.cookie })).status).toBe(404);
    expect((await h.req("GET", `/attempts/${id}/result`)).status).toBe(401);
  });

  it("summary counts correct / wrong / blank", async () => {
    const { assignmentId, cookie } = await setup({ mode: "test" });
    const id = await start(assignmentId, cookie);
    await save(id, cookie, [
      { number: 1, response: { choice: "B" } },
      { number: 2, response: { tf: [false, true, false, true] } },
    ]);
    await submit(id, cookie);
    const r = await j(await result(id, cookie));
    expect(r.summary).toEqual({ correct: 1, wrong: 1, blank: 1 });
  });

  it("byTag counts each tag once per question, in first-seen order", async () => {
    const { assignmentId, cookie } = await setup({ mode: "test" }, (b) => {
      (b.questions[0] as { tags: string[] }).tags = ["ham-so", "vd"];
    });
    const id = await start(assignmentId, cookie);
    await save(id, cookie, [{ number: 1, response: { choice: "B" } }]);
    await submit(id, cookie);
    const r = await j(await result(id, cookie));
    expect(r.byTag).toEqual([
      { tag: "ham-so", correct: 1, total: 1 },
      { tag: "vd", correct: 1, total: 1 },
      { tag: "can-kiem-tra", correct: 0, total: 1 },
    ]);
  });
});

describe("history", () => {
  it("lists submitted attempts, newest first", async () => {
    const { assignmentId, cookie } = await setup();
    const id1 = await start(assignmentId, cookie);
    expect((await j(await h.req("GET", "/me/attempts", { cookie }))).length).toBe(0);
    await submit(id1, cookie);
    h.clock.now = new Date(T0.getTime() + 5 * MIN);
    const id2 = await start(assignmentId, cookie);
    await submit(id2, cookie);
    const list = await j(await h.req("GET", "/me/attempts", { cookie }));
    expect(list.map((x: { attemptId: string }) => x.attemptId)).toEqual([id2, id1]);
    expect(list[0]).toMatchObject({ mode: "practice", maxScore: expect.any(Number), score: 0 });
    expect(typeof list[0].examTitle).toBe("string");
    expect(list[0].submittedAt).toBe(new Date(T0.getTime() + 5 * MIN).toISOString());
  });
});

describe("practice closes at dueAt", () => {
  it("deadline = dueAt; lazily finalized past due + 30s", async () => {
    const due = new Date(T0.getTime() + 20 * MIN);
    const { assignmentId, cookie } = await setup({ dueAt: due.toISOString() });
    const id = await start(assignmentId, cookie);
    const v = await view(id, cookie);
    expect(v.attempt.deadlineAt).toBe(due.toISOString());
    h.clock.now = new Date(due.getTime() + 29_000);
    expect((await save(id, cookie, [{ number: 1, response: { choice: "A" } }])).status).toBe(200);
    h.clock.now = new Date(due.getTime() + 31_000);
    const r = await check(id, cookie, 3, { text: "-3" });
    expect(r.status).toBe(409);
    const [row] = await h.db.select().from(attempts).where(and(eq(attempts.id, id)));
    expect(row!.status).toBe("submitted");
    expect(row!.autoSubmitted).toBe(true);
    expect(row!.submittedAt!.toISOString()).toBe(due.toISOString());
  });

  it("without dueAt never closes", async () => {
    const { assignmentId, cookie } = await setup();
    const id = await start(assignmentId, cookie);
    expect((await view(id, cookie)).attempt.deadlineAt).toBeNull();
    h.clock.now = new Date(T0.getTime() + 24 * 60 * MIN);
    const v = await view(id, cookie);
    expect(v.attempt.status).toBe("in_progress");
    expect((await check(id, cookie, 1, { choice: "B" })).status).toBe(200);
  });
});
