import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { regradeQuestion } from "../src/attempts/regrade";
import { attempts, classes, exams, questionRevisions, questions } from "../src/db/schema";
import { createHarness, fakePng, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

const T0 = new Date("2026-12-16T10:00:00Z");

let h: Harness;
let T: { id: string; cookie: string };
let imageId: string;
let tinyImageId: string;
let n = 0;

beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
  const bigPng = new Uint8Array(256);
  bigPng.set(fakePng(1));
  imageId = (await h.upload({ cookie: T.cookie }, bigPng)).body.id;
  tinyImageId = (await h.upload({ cookie: T.cookie }, fakePng(2))).body.id;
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

describe("versioned PATCH /exams/:id/questions/:number, dryRun, regrade choice, revisions & replace import", () => {
  const patch = (examId: string, body: unknown, qs = "", num = 1, cookie = T.cookie) =>
    h.req("PATCH", `/exams/${examId}/questions/${num}${qs}`, { cookie, body });

  const scoreOf = async (attemptId: string) =>
    (await h.db.select().from(attempts).where(eq(attempts.id, attemptId)))[0]!.score;

  async function setupAttemptedExam(tweak?: (b: any) => void) {
    const s1 = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `RV4-${++n}`,
      members: [{ userId: s1.id, status: "active" }],
    });
    const code = `rev4-${++n}`;
    const bundle: any = makeBundle(code);
    tweak?.(bundle);
    const { examId } = await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: bundle }));
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
    const aid = await assign(examId, [cls.id]);
    const done = await take(aid, s1, { 1: { choice: "B" } });
    return { s1, cls, code, examId: examId as string, aid, done };
  }

  it("replacing a table by an image creates a version; the finished attempt still shows the table", async () => {
    const { s1, examId, done } = await setupAttemptedExam((b) => {
      b.questions[0].content = [{ type: "table", rows: [[{ text: "$x$" }, { text: "$1$" }]] }];
    });

    const r = await j(await patch(examId, { content: [{ type: "image", src: `asset:${imageId}`, alt: "BBT" }] }));
    expect(r).toMatchObject({ regraded: 0, skipped: 0, warnings: [], impact: { attempts: 1, inProgress: 0, newRevision: true } });

    const res = await j(await h.req("GET", `/attempts/${done}/result`, { cookie: s1.cookie }));
    expect(res.questions.find((q: any) => q.number === 1).content[0].type).toBe("table");

    const revs = await j(await h.req("GET", `/exams/${examId}/questions/1/revisions`, { cookie: T.cookie }));
    expect(revs.items).toHaveLength(1);
    expect(revs.items[0]).toMatchObject({
      lastRevision: 1,
      replacedBy: T.id,
      attempts: 1,
      question: { answer: "B", content: [{ type: "table" }] },
    });
  });

  it("warns when an image asset is smaller than 200 bytes", async () => {
    const { examId } = await setupAttemptedExam();
    const r = await j(await patch(examId, { content: [{ type: "image", src: `asset:${tinyImageId}`, alt: "Hình nhỏ" }] }, "?dryRun=true"));
    expect(r.warnings).toEqual([{ path: "content[0]", message: "Ảnh gần như trống (dưới 200 byte)." }]);
  });

  it("dryRun validates, reports impact and writes nothing", async () => {
    const { examId } = await setupAttemptedExam();
    const before = await j(await h.req("GET", `/exams/${examId}`, { cookie: T.cookie }));
    expect(await j(await patch(examId, { answer: "C" }, "?dryRun=true"))).toMatchObject({
      question: { answer: "C" },
      regraded: 0,
      skipped: 0,
      impact: { attempts: 1, inProgress: 0, newRevision: true },
    });
    expect((await patch(examId, { content: [] }, "?dryRun=true")).status).toBe(400);
    expect(await j(await h.req("GET", `/exams/${examId}`, { cookie: T.cookie }))).toEqual(before);
    const revs = await j(await h.req("GET", `/exams/${examId}/questions/1/revisions`, { cookie: T.cookie }));
    expect(revs.items).toEqual([]);
  });

  it("a key change needs an explicit choice", async () => {
    const { examId, done } = await setupAttemptedExam();
    const r = await patch(examId, { answer: "C" });
    expect(r.status).toBe(409);
    expect(await j(r)).toEqual({ error: "regrade_choice_required", attempts: 1 });
    expect((await patch(examId, { answer: "C", regrade: "yes" })).status).toBe(400);
    expect(await j(await patch(examId, { answer: "C", regrade: false }))).toMatchObject({
      regraded: 0,
      skipped: 0,
      impact: { attempts: 1, inProgress: 0, newRevision: true },
    });
    expect(await scoreOf(done)).toBe(1); // chọn B, giữ đáp án cũ
  });

  it("regrade: true corrects old versions with the same options and skips those with other options", async () => {
    const s1 = await student();
    const s2 = await student();
    const s3 = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `RV4-${++n}`,
      members: [s1, s2, s3].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);

    // a1 nộp B ở v1
    const a1 = await take(aid, s1, { 1: { choice: "B" } });
    // đổi content (v2)
    expect((await patch(examId, { content: [{ type: "text", text: "Đề bản 2" }] })).status).toBe(200);
    // a2 nộp B ở v2
    const a2 = await take(aid, s2, { 1: { choice: "B" } });
    // đổi choices (v3)
    expect(
      (
        await patch(examId, {
          choices: ["$10$", "$20$", "$30$", "$40$"].map((v) => [{ type: "text", text: v }]),
        })
      ).status,
    ).toBe(200);
    // a3 nộp B ở v3
    const a3 = await take(aid, s3, { 1: { choice: "B" } });

    expect(await j(await patch(examId, { answer: "C", regrade: true }))).toMatchObject({ regraded: 1, skipped: 2 });
    expect([await scoreOf(a1), await scoreOf(a2), await scoreOf(a3)]).toEqual([1, 1, 0]);
  });

  it("regrade: true propagates new key to compatible old revisions after choices changed then content changed", async () => {
    const s1 = await student();
    const s2 = await student();
    const s3 = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `RV4-PROP-${++n}`,
      members: [s1, s2, s3].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);

    // a1 nộp B ở v1 (choices cũ)
    const a1 = await take(aid, s1, { 1: { choice: "B" } });
    // v1 -> v2: đổi choices
    expect(
      (
        await patch(examId, {
          choices: ["$10$", "$20$", "$30$", "$40$"].map((v) => [{ type: "text", text: v }]),
        })
      ).status,
    ).toBe(200);
    // a2 nộp B ở v2 (choices mới)
    const a2 = await take(aid, s2, { 1: { choice: "B" } });
    // v2 -> v3: đổi content (giữ nguyên choices của v2)
    expect((await patch(examId, { content: [{ type: "text", text: "Đề bản 3" }] })).status).toBe(200);
    // a3 nộp B ở v3 (choices mới)
    const a3 = await take(aid, s3, { 1: { choice: "B" } });

    expect(await j(await patch(examId, { answer: "C", regrade: true }))).toMatchObject({ regraded: 2, skipped: 1 });
    expect([await scoreOf(a1), await scoreOf(a2), await scoreOf(a3)]).toEqual([1, 0, 0]);

    const [qRow] = await h.db.select().from(questions).where(and(eq(questions.examId, examId), eq(questions.number, 1)));
    const revRows = await h.db.select().from(questionRevisions).where(eq(questionRevisions.questionId, qRow!.id));
    const rev1 = revRows.find((r) => r.lastRevision === 1);
    const rev2 = revRows.find((r) => r.lastRevision === 2);
    expect(rev1!.answer).toBe("B");
    expect(rev2!.answer).toBe("C");
  });

  it("metadata-only edit on a row with extra untouched keys in choices creates no revision and does not 409", async () => {
    const { examId } = await setupAttemptedExam();
    const [qRow] = await h.db.select().from(questions).where(and(eq(questions.examId, examId), eq(questions.number, 1)));
    const rawChoices = (qRow!.choices as any[]).map((c, i) => (i === 0 ? [{ ...c[0], legacyExtra: 1 }] : c));
    await h.db.update(questions).set({ choices: rawChoices }).where(eq(questions.id, qRow!.id));

    const res = await patch(examId, { tags: ["dai-so", "ontap"] });
    expect(res.status).toBe(200);
    expect(await j(res)).toMatchObject({ regraded: 0, skipped: 0, impact: { attempts: 1, inProgress: 0, newRevision: false } });
    const revs = await j(await h.req("GET", `/exams/${examId}/questions/1/revisions`, { cookie: T.cookie }));
    expect(revs.items).toEqual([]);
  });

  it("a solution added later reaches students who already finished", async () => {
    const { s1, examId, done } = await setupAttemptedExam();
    const solution = [{ type: "text", text: "Lời giải bổ sung sau" }];
    const r = await j(await patch(examId, { solution }));
    expect(r).toMatchObject({ regraded: 0, skipped: 0, impact: { attempts: 1, inProgress: 0, newRevision: false } });

    const res = await j(await h.req("GET", `/attempts/${done}/result`, { cookie: s1.cookie }));
    expect(res.questions.find((q: any) => q.number === 1).solution).toEqual(solution);
  });

  it("sending unchanged content creates no version", async () => {
    const { examId } = await setupAttemptedExam();
    const r = await j(await patch(examId, { content: old }));
    expect(r).toMatchObject({ regraded: 0, skipped: 0, impact: { attempts: 1, inProgress: 0, newRevision: false } });
    const revs = await j(await h.req("GET", `/exams/${examId}/questions/1/revisions`, { cookie: T.cookie }));
    expect(revs.items).toEqual([]);
  });

  it("two parallel content edits of different questions both get a version", async () => {
    const { s1, examId, done } = await setupAttemptedExam();
    const [r1, r2] = await Promise.all([
      patch(examId, { content: [{ type: "text", text: "Câu 1 mới" }] }, "", 1),
      patch(examId, { content: [{ type: "text", text: "Câu 2 mới" }] }, "", 2),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);

    const [ex] = await h.db.select().from(exams).where(eq(exams.id, examId));
    expect(ex!.revision).toBe(3);

    const res = await j(await h.req("GET", `/attempts/${done}/result`, { cookie: s1.cookie }));
    expect(res.questions.find((q: any) => q.number === 1).content).toEqual(old);
    expect(res.questions.find((q: any) => q.number === 2).content).toEqual([{ type: "text", text: "Xét các mệnh đề" }]);
  });

  it("replace import is refused once a library attempt exists", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `RV4-LIB-${++n}`,
      members: [{ userId: s.id, status: "active" }],
    });
    await h.db.update(classes).set({ grade: "10" }).where(eq(classes.id, cls.id));
    const code = `rev4-lib-${++n}`;
    const bundle = makeBundle(code);
    const { examId } = await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: bundle }));
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });

    const node = await j(
      await h.req("POST", "/catalog/nodes", { cookie: T.cookie, body: { track: "toan10", title: "Chương 1" } }),
    );
    expect(
      (await h.req("PUT", `/catalog/nodes/${node.id}/classes/${cls.id}`, { cookie: T.cookie })).status,
    ).toBe(204);
    const item = await j(
      await h.req("POST", "/catalog/items", {
        cookie: T.cookie,
        body: { nodeId: node.id, kind: "exam", examId, purpose: "practice" },
      }),
    );

    const { attemptId } = await j(await h.req("POST", `/me/library/items/${item.id}/attempts`, { cookie: s.cookie }));
    await h.req("PUT", `/attempts/${attemptId}/answers`, {
      cookie: s.cookie,
      body: { answers: [{ number: 1, response: { choice: "B" } }] },
    });
    expect((await h.req("POST", `/attempts/${attemptId}/submit`, { cookie: s.cookie })).status).toBe(200);

    expect((await h.req("POST", `/exams/${examId}/unpublish`, { cookie: T.cookie })).status).toBe(200);

    const rep = await h.req("POST", "/exams/import?replace=true", { cookie: T.cookie, body: bundle });
    expect(rep.status).toBe(409);
    expect(await j(rep)).toEqual({ error: "exam_has_attempts", examId });

    const oldRes = await h.req("GET", `/attempts/${attemptId}/result`, { cookie: s.cookie });
    expect(oldRes.status).toBe(200);
    expect((await j(oldRes)).attempt.score).toBe(1);
  });

  it("revisions: 403 for a student, 404 for an unknown question", async () => {
    const { s1, examId } = await setupAttemptedExam();
    expect((await h.req("GET", `/exams/${examId}/questions/1/revisions`, { cookie: s1.cookie })).status).toBe(403);
    expect((await h.req("GET", `/exams/${examId}/questions/99/revisions`, { cookie: T.cookie })).status).toBe(404);
    expect(
      (await h.req("GET", "/exams/00000000-0000-4000-8000-000000000000/questions/1/revisions", { cookie: T.cookie })).status,
    ).toBe(404);
  });
});
