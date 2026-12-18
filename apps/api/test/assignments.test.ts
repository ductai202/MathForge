import { beforeAll, describe, expect, it } from "vitest";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";
import { eq } from "drizzle-orm";
import { attempts } from "../src/db/schema";

let h: Harness;
let T: { id: string; cookie: string };
let n = 0;
beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
});

async function exam(opts: { publish?: boolean; cookie?: string; extra?: Record<string, unknown> } = {}) {
  const cookie = opts.cookie ?? T.cookie;
  const code = `as-${++n}`;
  const res = await h.req("POST", "/exams/import", { cookie, body: makeBundle(code, undefined, opts.extra) });
  const { examId } = await j(res);
  if (opts.publish !== false) await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie });
  return examId as string;
}
const give = (body: Record<string, unknown>, cookie = T.cookie) =>
  h.req("POST", "/assignments", { cookie, body: { mode: "practice", maxAttempts: null, shuffleQuestions: false, shuffleChoices: false, reveal: "after_submit", ...body } });

describe("create assignment", () => {
  it("rejects draft exam, empty/foreign targets, bad config", async () => {
    const draft = await exam({ publish: false });
    const s = await seedStudent(h.db);
    const cls = await seedClass(h.db, T.id, { code: "AS-C1", members: [{ userId: s.id, status: "active" }] });
    let r = await give({ examId: draft, targets: { classIds: [cls.id], studentIds: [] } });
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("exam_not_published");

    const ex = await exam();
    r = await give({ examId: ex, targets: { classIds: [], studentIds: [] } });
    expect(r.status).toBe(400);
    expect((await j(r)).error).toBe("invalid_target");

    const B = await h.login();
    r = await give({ examId: ex, targets: { classIds: [cls.id], studentIds: [] } }, B.cookie);
    expect(r.status).toBe(400);
    expect((await j(r)).error).toBe("invalid_target");
    r = await give({ examId: ex, targets: { classIds: [], studentIds: [s.id] } }, B.cookie);
    expect((await j(r)).error).toBe("invalid_target");

    const t = { classIds: [cls.id], studentIds: [] };
    expect((await j(await give({ examId: ex, targets: t, reveal: "after_due" }))).error).toBe("invalid_body");
    expect((await give({ examId: ex, targets: t, opensAt: "2026-12-20T00:00:00Z", dueAt: "2026-12-19T00:00:00Z" })).status).toBe(400);
    expect((await give({ examId: ex, targets: t, maxAttempts: 0 })).status).toBe(400);
    expect((await give({ examId: ex, targets: t, maxAttempts: 21 })).status).toBe(400);
    expect((await give({ examId: ex, targets: t, maxAttempts: 2.5 })).status).toBe(400);
    const noDur = await exam({ extra: { durationMinutes: undefined } });
    expect((await give({ examId: noDur, targets: t, mode: "test" })).status).toBe(400);
  });

  it("direct targets must be ACTIVE members of the teacher's own classes", async () => {
    const ex = await exam();
    const B = await h.login();
    const s = await seedStudent(h.db);
    const r = await seedStudent(h.db);
    await seedClass(h.db, T.id, { code: `AS-X${++n}`, members: [{ userId: s.id, status: "active" }, { userId: r.id, status: "active" }] });
    await seedClass(h.db, B.id, { code: `AS-Y${++n}`, members: [{ userId: s.id, status: "pending" }, { userId: r.id, status: "rejected" }] });
    for (const id of [s.id, r.id]) {
      const res = await give({ examId: ex, targets: { classIds: [], studentIds: [id] } }, B.cookie);
      expect(res.status).toBe(400);
      expect((await j(res)).error).toBe("invalid_target");
    }
    expect((await give({ examId: ex, targets: { classIds: [], studentIds: [s.id] } })).status).toBe(201);
  });

  it("counts targeted = active members + direct, taking duration from exam", async () => {
    const ex = await exam();
    const a1 = await seedStudent(h.db);
    const a2 = await seedStudent(h.db);
    const p = await seedStudent(h.db);
    const solo = await seedStudent(h.db);
    const cls = await seedClass(h.db, T.id, {
      code: "AS-C2",
      name: "Lớp HSA K25",
      members: [{ userId: a1.id, status: "active" }, { userId: a2.id, status: "active" }, { userId: p.id, status: "pending" }],
    });
    await seedClass(h.db, T.id, { code: "AS-C2B", members: [{ userId: solo.id, status: "active" }] });
    const r = await give({ examId: ex, mode: "test", targets: { classIds: [cls.id], studentIds: [solo.id] } });
    expect(r.status).toBe(201);
    const a = await j(r);
    expect(a.targeted).toBe(3);
    expect(a.submitted).toBe(0);
    expect(a.targetsLabel).toBe("Lớp HSA K25 + 1 học sinh");
    expect(a.maxScore).toBe(3);
    expect(a.opensAt).toBe(h.clock.now.toISOString());
    const stored = (await h.db.query.assignments.findFirst({ where: (t, { eq }) => eq(t.id, a.id) }))!;
    expect(stored.durationMinutes).toBe(90);
  });

  it("student in class and directly targeted is counted once and sees one row", async () => {
    const ex = await exam();
    const s = await seedStudent(h.db);
    const cls = await seedClass(h.db, T.id, { code: "AS-C3", members: [{ userId: s.id, status: "active" }] });
    const a = await j(await give({ examId: ex, targets: { classIds: [cls.id], studentIds: [s.id] } }));
    expect(a.targeted).toBe(1);
    const cookie = await h.loginWith(s.username, s.password);
    const list = await j(await h.req("GET", "/me/assignments", { cookie }));
    expect(list.filter((x: any) => x.id === a.id)).toHaveLength(1);
  });
});

describe("student view", () => {
  it("lists question-level topics: merged by tagKey, no flag tag, capped at 12", async () => {
    const b = makeBundle(`as-topics-${++n}`) as any;
    b.questions[0].tags = ["Hàm số", " hàm  số", "can-kiem-tra"];
    b.questions[1].tags = Array.from({ length: 14 }, (_, i) => `Chuyên đề ${i + 1}`);
    const { examId } = await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: b }));
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
    const s = await seedStudent(h.db);
    const cls = await seedClass(h.db, T.id, { code: `AS-TP${n}`, members: [{ userId: s.id, status: "active" }] });
    const a = await j(await give({ examId, targets: { classIds: [cls.id] } }));
    const cookie = await h.loginWith(s.username, s.password);
    const list = await j(await h.req("GET", "/me/assignments", { cookie }));
    const topics = list.find((x: any) => x.id === a.id).topics as string[];
    expect(topics).toHaveLength(12);
    expect(topics.slice(0, 3)).toEqual(["Hàm số", "Chuyên đề 1", "Chuyên đề 2"]);
    expect(topics).not.toContain("can-kiem-tra");
  });
  it("pending student sees nothing; opensAt in the future hides; due ordering", async () => {
    const ex = await exam();
    const act = await seedStudent(h.db);
    const pend = await seedStudent(h.db);
    const cls = await seedClass(h.db, T.id, {
      code: "AS-C4",
      members: [{ userId: act.id, status: "active" }, { userId: pend.id, status: "pending" }],
    });
    const t = { classIds: [cls.id], studentIds: [] };
    const soon = await j(await give({ examId: ex, targets: t, dueAt: "2026-12-17T10:00:00Z" }));
    const later = await j(await give({ examId: ex, targets: t, dueAt: "2026-12-30T10:00:00Z" }));
    const none = await j(await give({ examId: ex, targets: t }));
    const future = await j(await give({ examId: ex, targets: t, opensAt: "2026-12-18T00:00:00Z" }));

    // pending-only students cannot log in, so give this one an unrelated active class.
    await seedClass(h.db, T.id, { code: "AS-C4X", members: [{ userId: pend.id, status: "active" }] });
    const pc = await h.loginWith(pend.username, pend.password);
    expect(await j(await h.req("GET", "/me/assignments", { cookie: pc }))).toEqual([]);

    const ac = await h.loginWith(act.username, act.password);
    let list = await j(await h.req("GET", "/me/assignments", { cookie: ac }));
    expect(list.map((x: any) => x.id)).toEqual([soon.id, later.id, none.id]);
    expect(list[0]).toMatchObject({ state: "not_started", attemptsUsed: 0, current: null, best: null, className: "Lớp AS-C4", questionCount: 3 });
    expect((await h.req("GET", `/me/assignments/${future.id}`, { cookie: ac })).status).toBe(404);

    h.clock.now = new Date("2026-12-19T00:00:00Z");
    list = await j(await h.req("GET", "/me/assignments", { cookie: ac }));
    expect(list.map((x: any) => x.id)).toContain(future.id);
    // soon is past due, never attempted -> closed
    expect(list.find((x: any) => x.id === soon.id).state).toBe("closed");
    h.clock.now = new Date("2026-12-16T10:00:00Z");

    const d = await j(await h.req("GET", `/me/assignments/${soon.id}`, { cookie: ac }));
    expect(d.topics).toEqual(["dai-so"]); // nhãn cờ can-kiem-tra không bao giờ là chuyên đề
    expect(list[0].topics).toEqual(["dai-so"]);
    expect(d.reveal).toBe("after_submit");
    expect(d.description).toBe("mô tả");
    expect(JSON.stringify(d)).not.toMatch(/"(answer|accept|solution|videoUrl)"/);
  });

  it("404 for assignment not targeted at me; states from attempts", async () => {
    const ex = await exam();
    const me = await seedStudent(h.db);
    const other = await seedStudent(h.db);
    const cls = await seedClass(h.db, T.id, { code: "AS-C5", members: [{ userId: me.id, status: "active" }] });
    const a = await j(await give({ examId: ex, targets: { classIds: [cls.id], studentIds: [] }, maxAttempts: 1, mode: "test" }));
    const oc = await h.loginWith(other.username, other.password);
    expect((await h.req("GET", `/me/assignments/${a.id}`, { cookie: oc })).status).toBe(404);
    expect((await h.req("GET", `/me/assignments/not-a-uuid`, { cookie: oc })).status).toBe(404);

    const mc = await h.loginWith(me.username, me.password);
    const base = { assignmentId: a.id, studentId: me.id, questionOrder: [1, 2, 3], maxScore: 3 };
    await h.db.insert(attempts).values({ ...base, attemptNo: 1, status: "in_progress", startedAt: h.clock.now });
    let d = await j(await h.req("GET", `/me/assignments/${a.id}`, { cookie: mc }));
    expect(d.state).toBe("in_progress");
    expect(d.current.answered).toBe(0);
    expect(d.attemptsUsed).toBe(1);
    await h.db
      .update(attempts)
      .set({ status: "submitted", submittedAt: new Date("2026-12-16T10:30:00Z"), score: 2 })
      .where(eq(attempts.assignmentId, a.id));
    d = await j(await h.req("GET", `/me/assignments/${a.id}`, { cookie: mc }));
    expect(d.state).toBe("done"); // maxAttempts 1 used up
    expect(d.best).toMatchObject({ score: 2, maxScore: 3, durationMinutes: 30 });
    const sum = await j(await h.req("GET", "/assignments", { cookie: T.cookie }));
    const row = sum.find((x: any) => x.id === a.id);
    expect(row.submitted).toBe(1);
    expect(row.avgScore).toBe(2);
    // has attempts -> cannot delete
    const del = await h.req("DELETE", `/assignments/${a.id}`, { cookie: T.cookie });
    expect(del.status).toBe(409);
    expect((await j(del)).error).toBe("has_attempts");
  });
});

describe("manage", () => {
  it("lists newest first, filters by class, patches, deletes, blocks exam unpublish/delete", async () => {
    const T2 = await h.login();
    const ex = await exam({ cookie: T2.cookie });
    const cls = await seedClass(h.db, T2.id, { code: "AS-C6" });
    const cls2 = await seedClass(h.db, T2.id, { code: "AS-C7" });
    const t = { classIds: [cls.id], studentIds: [] };
    const a1 = await j(await give({ examId: ex, targets: t }, T2.cookie));
    h.clock.now = new Date("2026-12-16T11:00:00Z");
    const a2 = await j(await give({ examId: ex, targets: { classIds: [cls2.id], studentIds: [] } }, T2.cookie));
    h.clock.now = new Date("2026-12-16T10:00:00Z");
    expect((await j(await h.req("GET", "/assignments", { cookie: T2.cookie }))).map((x: any) => x.id)).toEqual([a2.id, a1.id]);
    expect((await j(await h.req("GET", `/assignments?classId=${cls.id}`, { cookie: T2.cookie }))).map((x: any) => x.id)).toEqual([a1.id]);
    expect((await j(await h.req("GET", `/classes/${cls.id}/assignments`, { cookie: T2.cookie }))).map((x: any) => x.id)).toEqual([a1.id]);
    expect((await h.req("GET", `/classes/${cls.id}/assignments`, { cookie: T.cookie })).status).toBe(404);

    const unp = await h.req("POST", `/exams/${ex}/unpublish`, { cookie: T2.cookie });
    expect(unp.status).toBe(409);
    expect((await j(unp)).error).toBe("exam_assigned");
    expect((await h.req("DELETE", `/exams/${ex}`, { cookie: T2.cookie })).status).toBe(409);

    expect((await h.req("PATCH", `/assignments/${a1.id}`, { cookie: T.cookie, body: { reveal: "never" } })).status).toBe(404);
    expect((await h.req("PATCH", `/assignments/${a1.id}`, { cookie: T2.cookie, body: { reveal: "after_due" } })).status).toBe(400);
    const p = await h.req("PATCH", `/assignments/${a1.id}`, { cookie: T2.cookie, body: { dueAt: "2026-12-25T00:00:00Z", reveal: "after_due" } });
    expect(p.status).toBe(200);
    expect((await j(p)).dueAt).toBe("2026-12-25T00:00:00.000Z");
    expect((await h.req("PATCH", `/assignments/${a1.id}`, { cookie: T2.cookie, body: { dueAt: "2026-12-10T00:00:00Z" } })).status).toBe(400);

    expect((await h.req("DELETE", `/assignments/${a1.id}`, { cookie: T.cookie })).status).toBe(404);
    expect((await h.req("DELETE", `/assignments/${a1.id}`, { cookie: T2.cookie })).status).toBe(204);
    expect((await h.req("DELETE", `/assignments/${a2.id}`, { cookie: T2.cookie })).status).toBe(204);
    expect((await h.req("POST", `/exams/${ex}/unpublish`, { cookie: T2.cookie })).status).toBe(200);
  });

  it("class openAssignments counts open ones only", async () => {
    const ex = await exam();
    const cls = await seedClass(h.db, T.id, { code: "AS-C8" });
    const t = { classIds: [cls.id], studentIds: [] };
    await give({ examId: ex, targets: t });
    await give({ examId: ex, targets: t, dueAt: "2026-12-20T00:00:00Z" });
    await give({ examId: ex, targets: t, dueAt: "2026-12-10T00:00:00Z", opensAt: "2026-12-01T00:00:00Z" });
    await give({ examId: ex, targets: t, opensAt: "2026-12-18T00:00:00Z" });
    const c = await j(await h.req("GET", `/classes/${cls.id}`, { cookie: T.cookie }));
    expect(c.class.openAssignments).toBe(2);
  });
});
