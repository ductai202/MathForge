import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { attempts, exams } from "../src/db/schema";
import { createHarness, deepKeys, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedStudent, seedSubmittedAttempt } from "./helpers";

let h: Harness;
let TA: { id: string; cookie: string };
let TB: { id: string; cookie: string };
let examId: string;
let n = 0;
const T0 = () => h.clock.now;
const ago = (min: number) => new Date(T0().getTime() - min * 60_000);

async function importExam(cookie: string) {
  const { examId } = await j(await h.req("POST", "/exams/import", { cookie, body: makeBundle(`sr-${++n}`) }));
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie });
  return examId as string;
}
async function studentWithLogin(classId: string) {
  const s = await seedStudent(h.db, { password: "pw-stats-12345" });
  const { classMembers } = await import("../src/db/schema");
  await h.db.insert(classMembers).values({ classId, userId: s.id, status: "active" });
  return { ...s, cookie: await h.loginWith(s.username, s.password) };
}
const ans = (number: number, response: unknown, correct: boolean) => ({ number, response, correct, points: correct ? 1 : 0 });

beforeAll(async () => {
  h = await createHarness();
  TA = await h.login();
  TB = await h.login();
  examId = await importExam(TA.cookie);
});

describe("GET /assignments/:id/question-stats", () => {
  it("counts submitted students and ranks the question both missed", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR1" });
    const s = [await studentWithLogin(cls.id), await studentWithLogin(cls.id), await studentWithLogin(cls.id)];
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    for (const st of s.slice(0, 2)) {
      await seedSubmittedAttempt(h.db, {
        assignmentId: a.id, studentId: st.id, score: 1, maxScore: 3, submittedAt: ago(5),
        answers: [ans(1, { choice: "B" }, true), ans(2, { tf: [true, true, true, true] }, false), ans(3, { text: "5" }, false)],
      });
    }
    const res = await h.req("GET", `/assignments/${a.id}/question-stats`, { cookie: TA.cookie });
    expect(res.status).toBe(200);
    const body = await j(res);
    expect(body.counted).toBe(2);
    expect(body.mostMissed[0]).toBe(2);
    expect(body.questions).toHaveLength(3);
    expect(body.assignment.id).toBe(a.id);
  });

  it("no submissions: counted 0, mostMissed [], null pct, no NaN in JSON", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR2" });
    await studentWithLogin(cls.id);
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    const res = await h.req("GET", `/assignments/${a.id}/question-stats`, { cookie: TA.cookie });
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body.counted).toBe(0);
    expect(body.mostMissed).toEqual([]);
    for (const q of body.questions) expect(q.pctCorrect).toBeNull();
    expect(text).not.toMatch(/NaN/);
  });

  it("teacher B gets 404, student gets 403, bad id 404, anonymous 401", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR3" });
    const st = await studentWithLogin(cls.id);
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    const r = await h.req("GET", `/assignments/${a.id}/question-stats`, { cookie: TB.cookie });
    expect(r.status).toBe(404);
    expect((await j(r)).error).toBe("not_found");
    expect((await h.req("GET", `/assignments/${a.id}/question-stats`, { cookie: st.cookie })).status).toBe(403);
    expect((await h.req("GET", `/assignments/nope/question-stats`, { cookie: TA.cookie })).status).toBe(404);
    expect((await h.req("GET", `/assignments/${a.id}/question-stats`)).status).toBe(401);
  });

  it("finalizes an expired in-progress attempt before counting", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR4" });
    const st = await studentWithLogin(cls.id);
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    const at = await seedSubmittedAttempt(h.db, {
      assignmentId: a.id, studentId: st.id, score: 0, maxScore: 3, submittedAt: ago(60), status: "in_progress",
      startedAt: ago(60), answers: [ans(1, { choice: "B" }, true)],
    });
    await h.db.update(attempts).set({ deadlineAt: ago(30) }).where(eq(attempts.id, at.id));
    const body = await j(await h.req("GET", `/assignments/${a.id}/question-stats`, { cookie: TA.cookie }));
    expect(body.counted).toBe(1);
    const [row] = await h.db.select().from(attempts).where(eq(attempts.id, at.id));
    expect(row!.status).toBe("submitted");
  });
});

describe("GET /me/stats and /me/attempts", () => {
  it("avg10 and doneCount after two tests; no answer/solution keys", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR5" });
    const st = await studentWithLogin(cls.id);
    for (const score of [8, 6]) {
      const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
      await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: st.id, score, maxScore: 10, submittedAt: ago(score), answers: [ans(1, { choice: "B" }, true)] });
    }
    const res = await h.req("GET", "/me/stats", { cookie: st.cookie });
    expect(res.status).toBe(200);
    const body = await j(res);
    expect(body.avg10).toBe(7);
    expect(body.doneCount).toBe(2);
    const keys = deepKeys(body);
    expect(keys.has("answer")).toBe(false);
    expect(keys.has("solution")).toBe(false);
    expect(keys.has("accept")).toBe(false);
    expect(keys.has("videoUrl")).toBe(false);
    expect((await h.req("GET", "/me/stats", { cookie: TA.cookie })).status).toBe(403);
    expect((await h.req("GET", "/me/stats")).status).toBe(401);
    const mc = await seedStudent(h.db, { password: "pw-stats-mc-1", mustChange: true });
    const mr = await h.req("GET", "/me/stats", { cookie: await h.loginWith(mc.username, mc.password) });
    expect(mr.status).toBe(403);
    expect((await j(mr)).error).toBe("must_change_password");
  });

  it("/me/attempts items carry durationMinutes and scale", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR6" });
    const st = await studentWithLogin(cls.id);
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: st.id, score: 1, maxScore: 3, startedAt: ago(30), submittedAt: ago(10), answers: [] });
    const list = await j(await h.req("GET", "/me/attempts", { cookie: st.cookie }));
    expect(list[0].durationMinutes).toBe(20);
    expect(list[0].scale).toBe(10);
  });
});

describe("GET /students/:id/stats", () => {
  it("returns only this teacher's data with student info and class names", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR7", name: "Lớp SR7" });
    const st = await studentWithLogin(cls.id);
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: st.id, score: 9, maxScore: 10, submittedAt: ago(5), answers: [ans(1, { choice: "B" }, true)] });
    // Another teacher's assignment for the same student must not leak into A's view.
    const examB = await importExam(TB.cookie);
    const clsB = await seedClass(h.db, TB.id, { code: "SR7B" });
    const { classMembers } = await import("../src/db/schema");
    await h.db.insert(classMembers).values({ classId: clsB.id, userId: st.id, status: "active" });
    const ab = await seedAssignment(h.db, { examId: examB, teacherId: TB.id, classId: clsB.id });
    await seedSubmittedAttempt(h.db, { assignmentId: ab.id, studentId: st.id, score: 1, maxScore: 10, submittedAt: ago(4), answers: [] });

    const res = await h.req("GET", `/students/${st.id}/stats`, { cookie: TA.cookie });
    expect(res.status).toBe(200);
    const body = await j(res);
    expect(body.student).toMatchObject({ id: st.id, username: st.username, classNames: ["Lớp SR7"] });
    expect(body.doneCount).toBe(1);
    expect(body.avg10).toBe(9);
    expect(body.history).toHaveLength(1);
    expect(body.history[0].score).toBe(9);
    const keys = deepKeys(body);
    expect(keys.has("answer")).toBe(false);
    expect(keys.has("solution")).toBe(false);
    expect(keys.has("accept")).toBe(false);
    expect(keys.has("videoUrl")).toBe(false);
    expect(body.history[0].scale).toBe(10);
  });

  it("an exam without a scale yields scale: null in student and teacher history", async () => {
    const noScale = await importExam(TA.cookie);
    await h.db.update(exams).set({ scale: null }).where(eq(exams.id, noScale));
    const cls = await seedClass(h.db, TA.id, { code: "SR10" });
    const st = await studentWithLogin(cls.id);
    const a = await seedAssignment(h.db, { examId: noScale, teacherId: TA.id, classId: cls.id });
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: st.id, score: 1, maxScore: 3, submittedAt: ago(5), answers: [] });
    const body = await j(await h.req("GET", `/students/${st.id}/stats`, { cookie: TA.cookie }));
    expect(body.history[0].scale).toBeNull();
    const mine = await j(await h.req("GET", "/me/attempts", { cookie: st.cookie }));
    expect(mine[0].scale).toBeNull();
  });

  it("history is capped at 100 newest items", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR9" });
    const st = await studentWithLogin(cls.id);
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    for (let i = 1; i <= 101; i++) {
      await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: st.id, attemptNo: i, score: 1, maxScore: 3, submittedAt: ago(i), answers: [] });
    }
    const body = await j(await h.req("GET", `/students/${st.id}/stats`, { cookie: TA.cookie }));
    expect(body.history).toHaveLength(100);
    // ago(1) là mới nhất; ago(101) (cũ nhất) bị cắt.
    expect(body.history[0].submittedAt).toBe(ago(1).toISOString());
    expect(body.history[99].submittedAt).toBe(ago(100).toISOString());
  });

  it("must-change-password caller is refused", async () => {
    const mc = await seedStudent(h.db, { password: "pw-stats-mc-2", mustChange: true });
    const r = await h.req("GET", `/students/${mc.id}/stats`, { cookie: await h.loginWith(mc.username, mc.password) });
    expect(r.status).toBe(403);
    expect((await j(r)).error).toBe("must_change_password");
  });

  it("another teacher's student, unknown id and student caller give 404/404/403", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "SR8" });
    const st = await studentWithLogin(cls.id);
    const r = await h.req("GET", `/students/${st.id}/stats`, { cookie: TB.cookie });
    expect(r.status).toBe(404);
    expect((await j(r)).error).toBe("not_found");
    expect((await h.req("GET", `/students/not-a-uuid/stats`, { cookie: TA.cookie })).status).toBe(404);
    expect((await h.req("GET", `/students/${st.id}/stats`, { cookie: st.cookie })).status).toBe(403);
  });
});
