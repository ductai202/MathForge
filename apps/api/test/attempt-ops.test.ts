import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { finalizeExpired } from "../src/attempts/finalize";
import { createAttempt, saveAnswers, submitAttempt } from "../src/attempts/ops";
import { buildResult } from "../src/attempts/result";
import { buildAttemptView } from "../src/attempts/view";
import { assignments, attempts, guests } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedGuestLink, seedStudent } from "./helpers";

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

const rand = () => 0.5;

async function publish(cookie = T.cookie) {
  const { examId } = await j(await h.req("POST", "/exams/import", { cookie, body: makeBundle(`ops-${++n}`) }));
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie });
  return examId as string;
}

async function seedGuest(linkId: string, teacherId = T.id, name = "Khách Một") {
  const [g] = await h.db
    .insert(guests)
    .values({
      linkId,
      teacherId,
      name,
      phone: `09${String(10_000_000 + ++n).slice(-8)}`,
      consentAt: T0,
      consentText: "Thông tin chỉ dùng để thầy liên hệ tư vấn.",
      resumeTokenHash: `hash-${n}-${Math.random()}`,
    })
    .returning({ id: guests.id });
  return g!.id;
}

/** Link khách + khách + attempt đang làm. */
async function guestAttempt(opts: { durationMinutes?: number; showAnswers?: boolean; teacherId?: string; examId?: string } = {}) {
  const examId = opts.examId ?? (await publish());
  const link = await seedGuestLink(h.db, opts.teacherId ?? T.id, {
    examId,
    durationMinutes: opts.durationMinutes ?? 75,
    showAnswers: opts.showAnswers,
  });
  const guestId = await seedGuest(link.id, opts.teacherId ?? T.id);
  const [asg] = await h.db.select().from(assignments).where(eq(assignments.id, link.assignmentId));
  const id = await createAttempt(h.db, asg!, { guestId }, 1, h.clock.now, rand);
  const row = async () => (await h.db.select().from(attempts).where(eq(attempts.id, id)))[0]!;
  return { examId, link, guestId, asg: asg!, id, row };
}

const ANSWERS = {
  answers: [
    { number: 1, response: { choice: "B" } },
    { number: 2, response: { tf: [true, false, true, true] } },
    { number: 3, response: { text: "5" } },
  ],
};

describe("attempt ops for guests", () => {
  it("createAttempt with a guest owner: studentId null, deadline = now + duration, maxScore = exam total", async () => {
    const { id, guestId, row } = await guestAttempt({ durationMinutes: 75 });
    const a = await row();
    expect(a.id).toBe(id);
    expect(a.studentId).toBeNull();
    expect(a.guestId).toBe(guestId);
    expect(a.status).toBe("in_progress");
    expect(a.attemptNo).toBe(1);
    expect(a.deadlineAt!.getTime()).toBe(T0.getTime() + 75 * MIN);
    expect(a.maxScore).toBe(3);
    expect([...a.questionOrder].sort()).toEqual([1, 2, 3]);
  });

  it("saveAnswers then submitAttempt grades like a student (1 + 0.5 + 0 = 1.5 / 3)", async () => {
    const { row } = await guestAttempt();
    const a = await row();
    const s = await saveAnswers(h.db, a, ANSWERS, h.clock.now);
    expect(s).toEqual({ ok: true, savedAt: T0.toISOString() });
    const r = await submitAttempt(h.db, await row(), h.clock.now);
    expect(r).toEqual({ attemptId: a.id, status: "submitted", score: 1.5, maxScore: 3, autoSubmitted: false });
    // Nộp lại: idempotent.
    expect(await submitAttempt(h.db, await row(), h.clock.now)).toEqual(r);
  });

  it("saveAnswers rejects unknown question numbers and closes expired attempts", async () => {
    const { row } = await guestAttempt({ durationMinutes: 10 });
    expect(await saveAnswers(h.db, await row(), { answers: [{ number: 999 }] }, h.clock.now)).toEqual({ error: "invalid_body" });
    expect(await saveAnswers(h.db, await row(), { nope: 1 }, h.clock.now)).toEqual({ error: "invalid_body" });
    const late = new Date(T0.getTime() + 10 * MIN + 31_000);
    expect(await saveAnswers(h.db, await row(), ANSWERS, late)).toEqual({ error: "attempt_closed" });
    const a = await row();
    expect(a.status).toBe("submitted");
    expect(a.autoSubmitted).toBe(true);
    expect(a.submittedAt!.getTime()).toBe(T0.getTime() + 10 * MIN);
    // Đã đóng: lưu tiếp vẫn attempt_closed.
    expect(await saveAnswers(h.db, a, ANSWERS, T0)).toEqual({ error: "attempt_closed" });
  });

  it("finalizeExpired filters by guestId", async () => {
    const x = await guestAttempt({ durationMinutes: 10 });
    const y = await guestAttempt({ durationMinutes: 10 });
    const late = new Date(T0.getTime() + 11 * MIN);
    expect(await finalizeExpired(h.db, { guestId: x.guestId }, late)).toBe(1);
    expect((await x.row()).status).toBe("submitted");
    expect((await y.row()).status).toBe("in_progress");
  });

  it("buildAttemptView works for a guest attempt (no class)", async () => {
    const { row, link } = await guestAttempt();
    const v = await buildAttemptView(h.db, await row(), h.clock.now);
    expect(v.attempt.className).toBeNull();
    expect(v.attempt.assignmentId).toBe(link.assignmentId);
    expect(v.items).toHaveLength(3);
  });
});

describe("buildResult for guest attempts", () => {
  it("guest sees own result with their name; another guest gets null; reveal never → score_only", async () => {
    const { row, guestId, link } = await guestAttempt({ showAnswers: false });
    await saveAnswers(h.db, await row(), ANSWERS, h.clock.now);
    await submitAttempt(h.db, await row(), h.clock.now);
    const a = await row();
    const r = await buildResult(h.db, a.id, { role: "guest", guestId }, h.clock.now);
    expect(r).not.toBeNull();
    expect(r!.attempt.studentName).toBe("Khách Một");
    expect(r!.attempt.score).toBe(1.5);
    expect(r!.reveal).toBe("score_only");
    expect(r!.questions).toEqual([]);
    expect(r!.byTag.length).toBeGreaterThan(0);
    expect(r!.byTag.find((t) => t.tag === "dai-so")).toEqual({ tag: "dai-so", correct: 1, total: 1 });

    const other = await seedGuest(link.id, T.id, "Khách Hai");
    expect(await buildResult(h.db, a.id, { role: "guest", guestId: other }, h.clock.now)).toBeNull();
    // Học sinh bất kỳ không thấy attempt của khách.
    const s = await seedStudent(h.db);
    expect(await buildResult(h.db, a.id, { role: "student", id: s.id }, h.clock.now)).toBeNull();
  });

  it("reveal after_submit → full for the guest", async () => {
    const { row, guestId } = await guestAttempt({ showAnswers: true });
    await submitAttempt(h.db, await row(), h.clock.now);
    const r = await buildResult(h.db, (await row()).id, { role: "guest", guestId }, h.clock.now);
    expect(r!.reveal).toBe("full");
    expect(r!.questions).toHaveLength(3);
    expect(r!.questions[0]!.answer).toBeDefined();
  });

  it("owning teacher gets full; other teacher null; GET /attempts/:id/result works for the teacher", async () => {
    const { row } = await guestAttempt({ showAnswers: false });
    await submitAttempt(h.db, await row(), h.clock.now);
    const id = (await row()).id;
    const r = await buildResult(h.db, id, { role: "teacher", id: T.id }, h.clock.now);
    expect(r!.reveal).toBe("full");
    expect(r!.attempt.studentName).toBe("Khách Một");
    const other = await h.login();
    expect(await buildResult(h.db, id, { role: "teacher", id: other.id }, h.clock.now)).toBeNull();
    const res = await h.req("GET", `/attempts/${id}/result`, { cookie: T.cookie });
    expect(res.status).toBe(200);
    expect((await j(res)).attempt.studentName).toBe("Khách Một");
  });

  it("guest viewer on an unsubmitted attempt throws not_submitted", async () => {
    const { row, guestId } = await guestAttempt();
    await expect(buildResult(h.db, (await row()).id, { role: "guest", guestId }, h.clock.now)).rejects.toThrow("not_submitted");
  });
});

describe("guest assignments are hidden from P2 teacher views", () => {
  it("GET /assignments lists only student assignments; scores/PATCH/DELETE of a guest assignment are 404", async () => {
    const t = await h.login();
    const s = await seedStudent(h.db);
    const cls = await seedClass(h.db, t.id, { code: `OPS-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const examId = await publish(t.cookie);
    const r = await h.req("POST", "/assignments", {
      cookie: t.cookie,
      body: { examId, mode: "test", durationMinutes: 30, targets: { classIds: [cls.id], studentIds: [] } },
    });
    expect(r.status).toBe(201);
    const normal = (await j(r)).id as string;
    const link = await seedGuestLink(h.db, t.id, { examId });

    const list = await j(await h.req("GET", "/assignments", { cookie: t.cookie }));
    expect(list.map((a: any) => a.id)).toEqual([normal]);
    const byClass = await j(await h.req("GET", `/classes/${cls.id}/assignments`, { cookie: t.cookie }));
    expect(byClass.map((a: any) => a.id)).toEqual([normal]);

    const hid = link.assignmentId;
    expect((await h.req("GET", `/assignments/${hid}/scores`, { cookie: t.cookie })).status).toBe(404);
    expect((await h.req("PATCH", `/assignments/${hid}`, { cookie: t.cookie, body: { reveal: "never" } })).status).toBe(404);
    const del = await h.req("DELETE", `/assignments/${hid}`, { cookie: t.cookie });
    expect(del.status).toBe(404);
    expect((await j(del)).error).toBe("not_found");
    expect((await h.db.select().from(assignments).where(eq(assignments.id, hid))).length).toBe(1);
  });

  it("GET /teacher/overview ignores guest submissions and guest assignments", async () => {
    const t = await h.login();
    const s = await seedStudent(h.db);
    const sCookie = await h.loginWith(s.username, s.password);
    const cls = await seedClass(h.db, t.id, { code: `OPS-${++n}`, members: [{ userId: s.id, status: "active" }] });
    const examId = await publish(t.cookie);
    const aid = (await j(
      await h.req("POST", "/assignments", {
        cookie: t.cookie,
        body: { examId, mode: "test", durationMinutes: 30, targets: { classIds: [cls.id], studentIds: [] } },
      }),
    )).id as string;
    const { attemptId } = await j(await h.req("POST", `/me/assignments/${aid}/attempts`, { cookie: sCookie }));
    await h.req("POST", `/attempts/${attemptId}/submit`, { cookie: sCookie });

    // Hai bài khách nộp trong 7 ngày, một bài khách đang dở đã quá hạn (sẽ bị chốt khi xem tổng quan).
    for (let i = 0; i < 2; i++) {
      const g = await guestAttempt({ teacherId: t.id, examId });
      await submitAttempt(h.db, await g.row(), h.clock.now);
    }
    const stale = await guestAttempt({ teacherId: t.id, examId, durationMinutes: 5 });

    h.clock.now = new Date(T0.getTime() + 1 * DAY);
    const o = await j(await h.req("GET", "/teacher/overview", { cookie: t.cookie }));
    expect(o.submissions7d).toBe(1);
    expect(o.submissionsPrev7d).toBe(0);
    expect(o.openAssignments.map((a: any) => a.id)).toEqual([aid]);
    // finalizeExpired theo giáo viên vẫn chốt cả lượt của khách.
    expect((await stale.row()).status).toBe("submitted");
  });

  it("unpublish / delete an exam used by a guest link → 409 exam_assigned", async () => {
    const t = await h.login();
    const examId = await publish(t.cookie);
    await seedGuestLink(h.db, t.id, { examId });
    const u = await h.req("POST", `/exams/${examId}/unpublish`, { cookie: t.cookie });
    expect(u.status).toBe(409);
    expect((await j(u)).error).toBe("exam_assigned");
    const d = await h.req("DELETE", `/exams/${examId}`, { cookie: t.cookie });
    expect(d.status).toBe(409);
    expect((await j(d)).error).toBe("exam_assigned");
  });
});
