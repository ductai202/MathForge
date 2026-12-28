import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attemptAnswers, attempts, users } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

const T0 = new Date("2026-12-16T10:00:00Z");
const MIN = 60_000;
const DAY = 86_400_000;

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
  const { examId } = await j(await h.req("POST", "/exams/import", { cookie, body: makeBundle(`sc-${++n}`) }));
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
/** Làm bài và nộp; trả attemptId. */
async function take(assignmentId: string, s: Stu, answers: Record<number, unknown>) {
  const { attemptId } = await j(await h.req("POST", `/me/assignments/${assignmentId}/attempts`, { cookie: s.cookie }));
  const list = Object.entries(answers).map(([number, response]) => ({ number: Number(number), response }));
  if (list.length) await h.req("PUT", `/attempts/${attemptId}/answers`, { cookie: s.cookie, body: { answers: list } });
  const r = await h.req("POST", `/attempts/${attemptId}/submit`, { cookie: s.cookie });
  expect(r.status).toBe(200);
  return attemptId as string;
}
const scores = (id: string, cookie = T.cookie) => h.req("GET", `/assignments/${id}/scores`, { cookie });

describe("scores", () => {
  it("one row per targeted student, best attempt, sorted, unsubmitted last", async () => {
    const s1 = await student();
    const s2 = await student();
    const s3 = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `SC-${++n}`,
      members: [s1, s2, s3].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const aid = await assign(await publish(), [cls.id]);
    await take(aid, s1, { 1: { choice: "B" }, 3: { text: "-3" } });
    await take(aid, s2, { 1: { choice: "B" } });
    const b = await j(await scores(aid));
    expect(b.stats).toMatchObject({ submitted: 2, targeted: 3, avgScore: 1.5, topScore: 2 });
    expect(b.rows).toHaveLength(3);
    expect(b.rows.map((r: any) => r.score)).toEqual([2, 1, null]);
    expect(b.rows[2]).toMatchObject({ studentId: s3.id, attemptId: null, durationMinutes: null, submittedAt: null });
    expect(b.assignment.id).toBe(aid);
  });

  it("student with two attempts shows the best one; duration is rounded minutes", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `SC-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const aid = await assign(await publish(), [cls.id]);
    await take(aid, s, { 1: { choice: "B" } }); // 1 điểm
    h.clock.now = new Date(T0.getTime() + 5 * MIN);
    await take(aid, s, { 1: { choice: "B" }, 3: { text: "-3" }, 2: { tf: [true, false, true, false] } });
    const b = await j(await scores(aid));
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0].score).toBe(3);
    expect(b.rows[0].durationMinutes).toBe(0);
  });

  it("auto-submitted attempts are flagged and expired ones are finalized first", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `SC-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const aid = await assign(await publish(), [cls.id], { durationMinutes: 10 });
    const { attemptId } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s.cookie }));
    await h.req("PUT", `/attempts/${attemptId}/answers`, { cookie: s.cookie, body: { answers: [{ number: 1, response: { choice: "B" } }] } });
    h.clock.now = new Date(T0.getTime() + 20 * MIN);
    const b = await j(await scores(aid));
    expect(b.rows[0]).toMatchObject({ attemptId, score: 1, autoSubmitted: true, durationMinutes: 10 });
  });

  it("404 for another teacher's assignment", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `SC-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const aid = await assign(await publish(), [cls.id]);
    const other = await h.login();
    const r = await scores(aid, other.cookie);
    expect(r.status).toBe(404);
    expect((await j(r)).error).toBe("not_found");
  });
});

describe("class and member averages", () => {
  it("fills avg10 and submittedCount from all submitted attempts", async () => {
    const t = await h.login();
    const s1 = await student();
    const s2 = await student();
    const cls = await seedClass(h.db, t.id, {
      code: `AV-${++n}`,
      members: [s1, s2].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const aid = await assign(await publish(t.cookie), [cls.id], {}, t.cookie);
    await take(aid, s1, { 1: { choice: "B" } });
    const before = await j(await h.req("GET", `/classes/${cls.id}`, { cookie: t.cookie }));
    expect(before.members.find((m: any) => m.userId === s2.id)).toMatchObject({ submittedCount: 0, avg10: null });
    const m1 = before.members.find((m: any) => m.userId === s1.id);
    expect(m1.submittedCount).toBe(1);
    // điểm thô 1 trên điểm tối đa: avg10 = 1 / max * 10, làm tròn 1 chữ số
    const [row] = await h.db.select().from(attempts).where(eq(attempts.studentId, s1.id));
    const expected = Math.round((row!.score! / row!.maxScore) * 100) / 10;
    expect(m1.avg10).toBe(expected);
    expect(before.class.avg10).toBe(expected);
    const list = await j(await h.req("GET", "/classes", { cookie: t.cookie }));
    expect(list.find((c: any) => c.id === cls.id).avg10).toBe(expected);
  });
});

describe("overview", () => {
  it("counts students, classes, todos, submissions per week and top class", async () => {
    const t = await h.login();
    const a = await student();
    const b = await student();
    const pend = await student();
    const reset = await student();
    const c1 = await seedClass(h.db, t.id, {
      code: `OV-${++n}`,
      name: "Lớp lớn",
      members: [
        { userId: a.id, status: "active" },
        { userId: b.id, status: "active" },
        { userId: pend.id, status: "pending" },
        { userId: reset.id, status: "active" },
      ],
    });
    const arch = await seedClass(h.db, t.id, { code: `OV-${++n}`, members: [{ userId: a.id, status: "active" }] });
    await h.db.execute(`update classes set archived_at = now() where id = '${arch.id}'`);
    await h.db.update(users).set({ resetRequestedAt: T0 }).where(eq(users.id, reset.id));
    const exam = await publish(t.cookie);
    const aid = await assign(exam, [c1.id], {}, t.cookie);
    const a1 = await take(aid, a, { 1: { choice: "B" } });
    const a2 = await take(aid, b, { 1: { choice: "B" } });
    await h.db.update(attempts).set({ submittedAt: new Date(T0.getTime() - 3 * DAY) }).where(eq(attempts.id, a1));
    await h.db.update(attempts).set({ submittedAt: new Date(T0.getTime() - 10 * DAY) }).where(eq(attempts.id, a2));
    // đề nháp có câu cần kiểm tra
    await h.req("POST", "/exams/import", { cookie: t.cookie, body: makeBundle(`ov-draft-${++n}`) });

    const r = await h.req("GET", "/teacher/overview", { cookie: t.cookie });
    expect(r.status).toBe(200);
    const o = await j(r);
    expect(o).toMatchObject({ students: 3, openClasses: 1, submissions7d: 1, submissionsPrev7d: 1 });
    expect(o.todos).toMatchObject({ pendingMembers: 1, pendingClassId: c1.id, resetRequests: 1, flaggedExams: 1, flaggedQuestions: 1 });
    expect(o.topClass.name).toBe("Lớp lớn");
    expect(o.topClass.avg10).toBeGreaterThan(0);
    expect(o.openAssignments).toHaveLength(1);
    expect(o.openAssignments[0].id).toBe(aid);
  });

  it("is teacher-only and topClass is null without submissions", async () => {
    const t = await h.login();
    expect((await h.req("GET", "/teacher/overview")).status).toBe(401);
    const s = await student();
    expect((await h.req("GET", "/teacher/overview", { cookie: s.cookie })).status).toBe(403);
    await seedClass(h.db, t.id, { code: `OV-${++n}` });
    const o = await j(await h.req("GET", "/teacher/overview", { cookie: t.cookie }));
    expect(o.topClass).toBeNull();
    expect(o.openClasses).toBe(1);
    expect(o.openAssignments).toEqual([]);
  });
});

describe("regrade on answer edit", () => {
  it("re-scores submitted attempts, reports regraded and result reflects it", async () => {
    const sB = await student();
    const sC = await student();
    const cls = await seedClass(h.db, T.id, {
      code: `RG-${++n}`,
      members: [sB, sC].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);
    // đáp án đang là B; sau đó sửa thành C rồi lại về B để đúng kịch bản "sai -> đúng"
    const idB = await take(aid, sB, { 1: { choice: "B" } });
    const idC = await take(aid, sC, { 1: { choice: "C" } });
    const scoreOf = async (id: string) => (await h.db.select().from(attempts).where(eq(attempts.id, id)))[0]!.score;
    expect(await scoreOf(idB)).toBe(1);
    expect(await scoreOf(idC)).toBe(0);

    // Sửa B -> C: em chọn B giảm 1, em chọn C tăng 1.
    const r = await h.req("PATCH", `/exams/${examId}/questions/1`, { cookie: T.cookie, body: { answer: "C", regrade: true } });
    expect(r.status).toBe(200);
    const body = await j(r);
    expect(body.regraded).toBe(2);
    expect(body.question.answer).toBe("C");
    expect(await scoreOf(idB)).toBe(0);
    expect(await scoreOf(idC)).toBe(1);
    const res = await j(await h.req("GET", `/attempts/${idC}/result`, { cookie: sC.cookie }));
    expect(res.attempt.score).toBe(1);
    expect(res.questions.find((q: any) => q.number === 1)).toMatchObject({ correct: true, points: 1 });
    const rows = await h.db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, idB));
    expect(rows.find((x) => x.questionNumber === 1)).toMatchObject({ correct: false, points: 0 });

    // Sửa lại: không đổi gì thì regraded = 0; sửa tag không chấm lại.
    const same = await j(await h.req("PATCH", `/exams/${examId}/questions/1`, { cookie: T.cookie, body: { answer: "C" } }));
    expect(same.regraded).toBe(0);
    const tag = await j(await h.req("PATCH", `/exams/${examId}/questions/1`, { cookie: T.cookie, body: { tags: ["x"] } }));
    expect(tag.regraded).toBe(0);
    const back = await j(await h.req("PATCH", `/exams/${examId}/questions/1`, { cookie: T.cookie, body: { answer: "B", regrade: true } }));
    expect(back.regraded).toBe(2);
    expect(await scoreOf(idB)).toBe(1);
  });
});

describe("content edit on an exam with attempts", () => {
  it("keeps scores and old content for students with finished and running attempts", async () => {
    const sB = await student();
    const sC = await student();
    const cls = await seedClass(h.db, T.id, { code: `CE-${++n}`, members: [sB, sC].map((s) => ({ userId: s.id, status: "active" as const })) });
    const examId = await publish();
    const aid = await assign(examId, [cls.id]);
    const done = await take(aid, sB, { 1: { choice: "B" } });
    const { attemptId: running } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: sC.cookie }));

    const oldContent = [{ type: "text", text: "Tính $1+1$" }];
    const content = [{ type: "text", text: "Đề bài đã sửa lỗi chính tả" }];
    const solution = [{ type: "text", text: "Lời giải mới" }];
    const r = await h.req("PATCH", `/exams/${examId}/questions/1`, { cookie: T.cookie, body: { content, solution } });
    expect(r.status).toBe(200);
    expect((await j(r)).regraded).toBe(0);

    const res = await j(await h.req("GET", `/attempts/${done}/result`, { cookie: sB.cookie }));
    expect(res.attempt.score).toBe(1);
    expect(res.questions.find((q: any) => q.number === 1)).toMatchObject({ content: oldContent, correct: true, points: 1 });
    const view = await j(await h.req("GET", `/attempts/${running}`, { cookie: sC.cookie }));
    expect(view.items.find((i: any) => i.number === 1).content).toEqual(oldContent);
    expect(JSON.stringify(view)).not.toContain("Lời giải mới");
  });
});

describe("assignment lists finalize expired attempts first", () => {
  it("GET /assignments and /classes/:id/assignments count an expired in-progress attempt as submitted", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `FL-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const aid = await assign(await publish(), [cls.id], { durationMinutes: 10 });
    const { attemptId } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s.cookie }));
    await h.req("PUT", `/attempts/${attemptId}/answers`, { cookie: s.cookie, body: { answers: [{ number: 1, response: { choice: "B" } }] } });
    h.clock.now = new Date(T0.getTime() + 20 * MIN);
    const all = await j(await h.req("GET", "/assignments", { cookie: T.cookie }));
    expect(all.find((a: any) => a.id === aid)).toMatchObject({ submitted: 1, avgScore: 1 });
    const { attemptId: a2 } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: s.cookie }));
    h.clock.now = new Date(T0.getTime() + 60 * MIN);
    const byClass = await j(await h.req("GET", `/classes/${cls.id}/assignments`, { cookie: T.cookie }));
    expect(byClass.find((a: any) => a.id === aid).submitted).toBe(1);
    expect((await h.db.select().from(attempts).where(eq(attempts.id, a2)))[0]!.status).toBe("submitted");
  });
});

describe("regrade true_false with custom tfScale", () => {
  it("recomputes partial credit with exam tfScale and points=2; score equals sum of rows", async () => {
    const bundle = makeBundle(`rt-${++n}`, undefined, { tfScale: [0.1, 0.25, 0.5, 1] });
    (bundle.questions[1] as any).points = 2;
    const { examId } = await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: bundle }));
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `RT-${n}`, members: [{ userId: s.id, status: "active" }] });
    const aid = await assign(examId, [cls.id]);
    const id = await take(aid, s, { 1: { choice: "B" }, 2: { tf: [true, false, true, false] }, 3: { text: "-3" } });
    const sc = async () => Number((await h.db.select().from(attempts).where(eq(attempts.id, id)))[0]!.score);
    const rows = async () => (await h.db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, id))).reduce((a, r) => a + Number(r.points), 0);
    expect(await sc()).toBeCloseTo(1 + 2 + 1, 6);
    // Đổi đáp án thành [true,false,true,true]: HS đúng 3/4 -> 0.5 * 2 = 1
    const r = await h.req("PATCH", `/exams/${examId}/questions/2`, { cookie: T.cookie, body: { answer: [true, false, true, true], regrade: true } });
    expect((await j(r)).regraded).toBe(1);
    expect(await sc()).toBeCloseTo(1 + 1 + 1, 6);
    expect(await rows()).toBeCloseTo(await sc(), 6);
    const q2 = (await h.db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, id))).find((x) => x.questionNumber === 2)!;
    expect(Number(q2.points)).toBeCloseTo(1, 6);
    expect(q2.correct).toBe(false);
  });
});

describe("result byTag order", () => {
  it("is ordered by question number, not shuffled order", async () => {
    const s = await student();
    const cls = await seedClass(h.db, T.id, { code: `BT-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const aid = await assign(await publish(), [cls.id], { shuffleQuestions: true });
    const id = await take(aid, s, {});
    await h.db.update(attempts).set({ questionOrder: [3, 2, 1] }).where(eq(attempts.id, id));
    const res = await j(await h.req("GET", `/attempts/${id}/result`, { cookie: s.cookie }));
    expect(res.byTag.map((t: any) => t.tag)).toEqual(["dai-so", "can-kiem-tra"]);
  });
});
