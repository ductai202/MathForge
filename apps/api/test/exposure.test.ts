import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { guestLinks } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedGuestLink } from "./helpers";

let h: Harness;
let T: { id: string; cookie: string };
let classId: string;
let n = 0;

beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
  classId = (await seedClass(h.db, T.id, { code: "EXP-1" })).id;
});

async function newExam(): Promise<string> {
  const code = `exposure-${++n}`;
  const id = (await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle(code) }))).examId as string;
  await h.req("POST", `/exams/${id}/publish?force=true`, { cookie: T.cookie });
  return id;
}
const assign = (examId: string, extra: Record<string, unknown> = {}) =>
  h.req("POST", "/assignments", { cookie: T.cookie, body: { examId, mode: "test", targets: { classIds: [classId] }, ...extra } });
const makeLink = (examId: string, extra: Record<string, unknown> = {}) =>
  h.req("POST", "/guest-links", {
    cookie: T.cookie,
    body: { examId, name: "Link thử", kind: "public", showAnswers: true, expiresAt: "2026-12-30T00:00:00Z", ...extra },
  });
const iso = (ms: number) => new Date(h.clock.now.getTime() + ms).toISOString();
const DAY = 86_400_000;

describe("I1: exam_answers_exposed guard (answers must not leak between channels)", () => {
  it("test on an exam with an OPEN guest link -> 409; force:true goes through; other exams unaffected", async () => {
    const e = await newExam();
    await seedGuestLink(h.db, T.id, { examId: e, showAnswers: true });
    for (const reveal of ["after_due", "never", "after_submit"]) {
      const r = await assign(e, { reveal, dueAt: iso(DAY) });
      expect([reveal, r.status, await j(r)]).toEqual([reveal, 409, { error: "exam_answers_exposed", reason: "guest_link" }]);
    }
    expect((await assign(e, { reveal: "never", force: true })).status).toBe(201);
    expect((await assign(await newExam(), { reveal: "never" })).status).toBe(201);
  });

  it("a locked or expired guest link does not count", async () => {
    const locked = await newExam();
    const l = await seedGuestLink(h.db, T.id, { examId: locked });
    await h.db.update(guestLinks).set({ lockedAt: h.clock.now }).where(eq(guestLinks.id, l.id));
    expect((await assign(locked, { reveal: "never" })).status).toBe(201);
    const expired = await newExam();
    await seedGuestLink(h.db, T.id, { examId: expired, expiresAt: new Date(h.clock.now.getTime() - 1000) });
    expect((await assign(expired, { reveal: "never" })).status).toBe(201);
  });

  it("test on an exam with a running practice assignment -> 409 reason practice; a finished practice does not count", async () => {
    const e = await newExam();
    await seedAssignment(h.db, { examId: e, teacherId: T.id, mode: "practice", classId });
    const r = await assign(e, { reveal: "after_due", dueAt: iso(DAY) });
    expect([r.status, await j(r)]).toEqual([409, { error: "exam_answers_exposed", reason: "practice" }]);
    expect((await assign(e, { reveal: "never", force: true })).status).toBe(201);

    const done = await newExam();
    await seedAssignment(h.db, { examId: done, teacherId: T.id, mode: "practice", classId, dueAt: new Date(h.clock.now.getTime() - DAY) });
    expect((await assign(done, { reveal: "never" })).status).toBe(201);
  });

  it("guest link on an exam with an upcoming or ongoing test -> 409 reason test; force:true goes through", async () => {
    const upcoming = await newExam();
    expect((await assign(upcoming, { reveal: "never", opensAt: iso(2 * DAY), dueAt: iso(3 * DAY) })).status).toBe(201);
    const r = await makeLink(upcoming);
    expect([r.status, await j(r)]).toEqual([409, { error: "exam_answers_exposed", reason: "test" }]);
    expect((await makeLink(upcoming, { force: true })).status).toBe(201);

    const ongoing = await newExam();
    await seedAssignment(h.db, { examId: ongoing, teacherId: T.id, mode: "test", classId, dueAt: new Date(h.clock.now.getTime() + DAY) });
    expect((await makeLink(ongoing, { showAnswers: false })).status).toBe(409);

    const finished = await newExam();
    await seedAssignment(h.db, { examId: finished, teacherId: T.id, mode: "test", classId, dueAt: new Date(h.clock.now.getTime() - DAY) });
    expect((await makeLink(finished)).status).toBe(201);
  });

  it("practice assignment on an exam with an upcoming or ongoing test -> 409 reason test; force:true goes through", async () => {
    const e = await newExam();
    expect((await assign(e, { reveal: "after_due", dueAt: iso(DAY) })).status).toBe(201);
    const r = await assign(e, { mode: "practice" });
    expect([r.status, await j(r)]).toEqual([409, { error: "exam_answers_exposed", reason: "test" }]);
    expect((await assign(e, { mode: "practice", force: true })).status).toBe(201);
  });

  it("two tests, or practice next to practice, are not guarded", async () => {
    const e = await newExam();
    expect((await assign(e, { dueAt: iso(DAY) })).status).toBe(201);
    expect((await assign(e, { dueAt: iso(2 * DAY) })).status).toBe(201);
    const p = await newExam();
    expect((await assign(p, { mode: "practice" })).status).toBe(201);
    expect((await assign(p, { mode: "practice" })).status).toBe(201);
  });

  it("only force === true overrides; the guard runs after validation", async () => {
    const e = await newExam();
    await seedGuestLink(h.db, T.id, { examId: e });
    expect((await assign(e, { force: "true" })).status).toBe(409);
    expect((await assign(e, { force: 1 })).status).toBe(409);
    expect((await assign(e, { dueAt: "garbage" })).status).toBe(400);
  });
});
