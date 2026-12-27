import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { regradeQuestion } from "../src/attempts/regrade";
import { attempts, exams, questionRevisions, questions } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

const T0 = new Date("2026-12-16T10:00:00Z");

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

type Stu = Awaited<ReturnType<typeof seedStudent>> & { cookie: string };

async function publish(cookie = T.cookie) {
  const { examId } = await j(await h.req("POST", "/exams/import", { cookie, body: makeBundle(`rev-${++n}`) }));
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie });
  return examId as string;
}

async function student(): Promise<Stu> {
  const s = await seedStudent(h.db);
  return { ...s, cookie: await h.loginWith(s.username, s.password) };
}

async function assign(examId: string, classIds: string[], cfg: Record<string, unknown> = {}, cookie = T.cookie) {
  const r = await h.req("POST", "/assignments", {
    cookie,
    body: { examId, mode: "test", durationMinutes: 30, maxAttempts: 5, targets: { classIds, studentIds: [] }, ...cfg },
  });
  expect(r.status).toBe(201);
  return (await j(r)).id as string;
}

async function take(assignmentId: string, s: Stu, answers: Record<number, unknown>) {
  const { attemptId } = await j(await h.req("POST", `/me/assignments/${assignmentId}/attempts`, { cookie: s.cookie }));
  const list = Object.entries(answers).map(([number, response]) => ({ number: Number(number), response }));
  if (list.length) await h.req("PUT", `/attempts/${attemptId}/answers`, { cookie: s.cookie, body: { answers: list } });
  const r = await h.req("POST", `/attempts/${attemptId}/submit`, { cookie: s.cookie });
  expect(r.status).toBe(200);
  return attemptId as string;
}

/** Chép câu 1 vào `question_revisions` với `lastRevision` = `exams.revision`, sửa `questions`, tăng `exams.revision`. */
async function replaceQ1(examId: string, set: Partial<typeof questions.$inferInsert>) {
  const [ex] = await h.db.select().from(exams).where(eq(exams.id, examId));
  const [q] = await h.db.select().from(questions).where(and(eq(questions.examId, examId), eq(questions.number, 1)));
  await h.db.insert(questionRevisions).values({
    questionId: q!.id,
    lastRevision: ex!.revision,
    content: q!.content,
    choices: q!.choices,
    statements: q!.statements,
    answer: q!.answer,
    accept: q!.accept,
    solution: q!.solution,
    replacedAt: h.clock.now,
    replacedBy: T.id,
  });
  await h.db.update(questions).set(set).where(eq(questions.id, q!.id));
  await h.db.update(exams).set({ revision: ex!.revision + 1 }).where(eq(exams.id, examId));
}

const old = [{ type: "text", text: "Tính $1+1$" }];

describe("question revisions", () => {
  it("finished and running attempts keep the question and key they started with", async () => {
    const s1 = await student();
    const s2 = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `RV-${++n}`,
      members: [s1, s2].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);
    const done = await take(aid, s1, { 1: { choice: "B" } });
    const { attemptId: running } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s2.cookie }));

    await replaceQ1(examId, {
      content: [{ type: "text", text: "Đề mới" }],
      answer: "C",
      choices: ["9", "8", "7", "6"].map((v) => [{ type: "text", text: v }]),
    });

    const res = await j(await h.req("GET", `/attempts/${done}/result`, { cookie: s1.cookie }));
    expect(res.attempt.score).toBe(1);
    expect(res.questions.find((q: any) => q.number === 1)).toMatchObject({ content: old, answer: "B", correct: true });

    const view = await j(await h.req("GET", `/attempts/${running}`, { cookie: s2.cookie }));
    const q1 = view.items.find((i: any) => i.number === 1);
    expect(q1.content).toEqual(old);
    expect(q1.choices.map((c: any) => c.content[0].text)).toEqual(["$1$", "$2$", "$3$", "$4$"]);

    await h.req("PUT", `/attempts/${running}/answers`, {
      cookie: s2.cookie,
      body: { answers: [{ number: 1, response: { choice: "B" } }] },
    });
    expect((await j(await h.req("POST", `/attempts/${running}/submit`, { cookie: s2.cookie }))).score).toBe(1);
  });

  it("a new attempt uses the new version", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `RV-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);

    await replaceQ1(examId, {
      content: [{ type: "text", text: "Đề mới" }],
      answer: "C",
      choices: ["9", "8", "7", "6"].map((v) => [{ type: "text", text: v }]),
    });

    const { attemptId } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s.cookie }));
    const view = await j(await h.req("GET", `/attempts/${attemptId}`, { cookie: s.cookie }));
    const q1 = view.items.find((i: any) => i.number === 1);
    expect(q1.content).toEqual([{ type: "text", text: "Đề mới" }]);
    expect(q1.choices.map((c: any) => c.content[0].text)).toEqual(["9", "8", "7", "6"]);

    await h.req("PUT", `/attempts/${attemptId}/answers`, {
      cookie: s.cookie,
      body: { answers: [{ number: 1, response: { choice: "C" } }] },
    });
    expect((await j(await h.req("POST", `/attempts/${attemptId}/submit`, { cookie: s.cookie }))).score).toBe(1);

    const [att] = await h.db.select().from(attempts).where(eq(attempts.id, attemptId));
    expect(att!.examRevision).toBe(2);
  });

  it("three versions resolve to the right one", async () => {
    const s1 = await student();
    const s2 = await student();
    const s3 = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `RV-${++n}`,
      members: [s1, s2, s3].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);

    const { attemptId: a1 } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s1.cookie }));
    const v2 = [{ type: "text", text: "Đề bản 2" }];
    await replaceQ1(examId, { content: v2 });

    const { attemptId: a2 } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s2.cookie }));
    const v3 = [{ type: "text", text: "Đề bản 3" }];
    await replaceQ1(examId, { content: v3 });

    const { attemptId: a3 } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s3.cookie }));

    const view1 = await j(await h.req("GET", `/attempts/${a1}`, { cookie: s1.cookie }));
    const view2 = await j(await h.req("GET", `/attempts/${a2}`, { cookie: s2.cookie }));
    const view3 = await j(await h.req("GET", `/attempts/${a3}`, { cookie: s3.cookie }));

    expect(view1.items.find((i: any) => i.number === 1).content).toEqual(old);
    expect(view2.items.find((i: any) => i.number === 1).content).toEqual(v2);
    expect(view3.items.find((i: any) => i.number === 1).content).toEqual(v3);
  });

  it("practice /check reveals the pinned key", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `RV-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const examId = await publish();
    const aid = await assign(examId, [cls.id], { mode: "practice", durationMinutes: null });

    const { attemptId } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s.cookie }));
    await replaceQ1(examId, { content: [{ type: "text", text: "Đề mới" }], answer: "C" });

    const res = await h.req("POST", `/attempts/${attemptId}/check`, {
      cookie: s.cookie,
      body: { number: 1, response: { choice: "B" } },
    });
    expect(res.status).toBe(200);
    expect(await j(res)).toMatchObject({ correct: true, answer: "B" });
  });

  it("regradeQuestion grades every attempt with its own pinned key", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `RV-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);
    await take(aid, s, { 1: { choice: "B" } });

    await replaceQ1(examId, { answer: "C" });

    expect(await regradeQuestion(h.db, examId, 1)).toEqual({ regraded: 0, skipped: 1 });
  });
});
