import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { assignments, attempts, guestLinks, guests, teacherSettings } from "../src/db/schema";
import { inviteCode, publicCode } from "../src/guests/codes";
import { linkStatus } from "../src/guests/links";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedGuestLink } from "./helpers";

let h: Harness;
let A: { id: string; cookie: string };
let B: { id: string; cookie: string };
let n = 0;
const FUTURE = "2026-12-30T00:00:00Z";

beforeAll(async () => {
  h = await createHarness();
  A = await h.login();
  B = await h.login();
});

async function exam(opts: { publish?: boolean; cookie?: string; extra?: Record<string, unknown> } = {}) {
  const cookie = opts.cookie ?? A.cookie;
  const res = await h.req("POST", "/exams/import", { cookie, body: makeBundle(`gl-${++n}`, undefined, opts.extra) });
  const { examId } = await j(res);
  if (opts.publish !== false) await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie });
  return examId as string;
}
const create = (body: Record<string, unknown>, cookie = A.cookie) =>
  h.req("POST", "/guest-links", { cookie, body: { name: "Test HSA", kind: "public", expiresAt: FUTURE, showAnswers: true, ...body } });

describe("codes", () => {
  const seq = () => {
    let i = 0;
    return () => ((i++ * 0.137 + 0.05) % 1);
  };
  it("inviteCode shape", () => {
    for (let i = 0; i < 50; i++) expect(inviteCode(Math.random)).toMatch(/^m-[A-Za-z0-9]{8}$/);
  });
  it("publicCode slug", () => {
    expect(publicCode("Test HSA tháng 12", seq())).toMatch(/^test-hsa-thang-12-[a-z0-9]{4}$/);
    expect(publicCode("!!!", seq())).toMatch(/^de-[a-z0-9]{4}$/);
    expect(publicCode("Đề Đại số rất là dài dài dài dài dài", seq())).toMatch(/^de-dai-so-rat-la-dai-dai-[a-z0-9]{4}$/);
    expect(publicCode("x".repeat(60), seq()).length).toBeLessThanOrEqual(29);
  });
});

describe("linkStatus", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const future = new Date("2026-12-30T00:00:00Z");
  const past = new Date("2026-12-01T00:00:00Z");
  it("orders locked > used > expired > open", () => {
    expect(linkStatus({ kind: "invite", lockedAt: null, expiresAt: future }, 1, now)).toBe("used");
    expect(linkStatus({ kind: "public", lockedAt: null, expiresAt: future }, 1, now)).toBe("open");
    expect(linkStatus({ kind: "public", lockedAt: null, expiresAt: past }, 0, now)).toBe("expired");
    expect(linkStatus({ kind: "public", lockedAt: now, expiresAt: past }, 0, now)).toBe("locked");
    expect(linkStatus({ kind: "invite", lockedAt: now, expiresAt: future }, 3, now)).toBe("locked");
  });
});

describe("create / list / lock", () => {
  it("creates a public link with a hidden assignment", async () => {
    const examId = await exam();
    const r = await create({ examId });
    expect(r.status).toBe(201);
    const s = await j(r);
    expect(s).toMatchObject({ status: "open", openCount: 0, attemptCount: 0, callbackCount: 0, kind: "public", examId, showAnswers: true });
    expect(s.code).toMatch(/^test-hsa-[a-z0-9]{4}$/);
    const [l] = await h.db.select().from(guestLinks).where(eq(guestLinks.id, s.id));
    const [a] = await h.db.select().from(assignments).where(eq(assignments.id, l!.assignmentId));
    expect(a).toMatchObject({ audience: "guests", mode: "test", reveal: "after_submit", durationMinutes: 90, dueAt: null, maxAttempts: null, shuffleQuestions: true, shuffleChoices: true });
  });

  it("showAnswers false -> reveal never; invite code shape", async () => {
    const examId = await exam();
    const s = await j(await create({ examId, showAnswers: false, kind: "invite" }));
    expect(s.code).toMatch(/^m-[A-Za-z0-9]{8}$/);
    const [l] = await h.db.select().from(guestLinks).where(eq(guestLinks.id, s.id));
    const [a] = await h.db.select().from(assignments).where(eq(assignments.id, l!.assignmentId));
    expect(a!.reveal).toBe("never");
  });

  it("uses teacher_settings.defaultShuffle and defaultShuffleChoices", async () => {
    const T = await h.login();
    await h.db.insert(teacherSettings).values({ teacherId: T.id, defaultShuffle: true, defaultShuffleChoices: false });
    const examId = await exam({ cookie: T.cookie });
    const s = await j(await create({ examId }, T.cookie));
    const [l] = await h.db.select().from(guestLinks).where(eq(guestLinks.id, s.id));
    const [a] = await h.db.select().from(assignments).where(eq(assignments.id, l!.assignmentId));
    expect(a).toMatchObject({ shuffleQuestions: true, shuffleChoices: false });
  });

  it("validation and exam rules", async () => {
    const draft = await exam({ publish: false });
    let r = await create({ examId: draft });
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("exam_not_published");

    const noDur = await exam({ extra: { durationMinutes: undefined } });
    r = await create({ examId: noDur });
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("exam_no_duration");

    const ex = await exam();
    for (const bad of [
      { expiresAt: "2026-12-01T00:00:00Z" },
      { expiresAt: "2026-12-16T10:00:00Z" },
      { expiresAt: "2028-01-01T00:00:00Z" },
      { expiresAt: "not a date" },
      { name: "x".repeat(81) },
      { name: "   " },
      { kind: "weird" },
      { showAnswers: "yes" },
    ]) {
      r = await create({ examId: ex, ...bad });
      expect(r.status, JSON.stringify(bad)).toBe(400);
      expect((await j(r)).error).toBe("invalid_body");
    }
    expect((await create({ examId: "nope" })).status).toBe(400);
    expect((await create({ examId: "00000000-0000-4000-8000-000000000000" })).status).toBe(404);
    expect((await h.req("POST", "/guest-links", { body: {} })).status).toBe(401);
  });

  it("teacher isolation", async () => {
    const examId = await exam();
    const s = await j(await create({ examId, name: "Của A" }));
    expect((await h.req("POST", `/guest-links/${s.id}/lock`, { cookie: B.cookie })).status).toBe(404);
    expect(await j(await h.req("GET", "/guest-links", { cookie: B.cookie }))).toEqual([]);
    const r = await create({ examId }, B.cookie);
    expect(r.status).toBe(404);
    const mine = await j(await h.req("GET", "/guest-links", { cookie: A.cookie }));
    expect(mine.map((x: any) => x.id)).toContain(s.id);
    expect((await h.req("POST", `/guest-links/${s.id}/lock`, { cookie: A.cookie })).status).toBe(204);
  });

  it("lock is idempotent and keeps first lockedAt", async () => {
    const examId = await exam();
    const s = await j(await create({ examId }));
    expect((await h.req("POST", `/guest-links/${s.id}/lock`, { cookie: A.cookie })).status).toBe(204);
    const [first] = await h.db.select().from(guestLinks).where(eq(guestLinks.id, s.id));
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    expect((await h.req("POST", `/guest-links/${s.id}/lock`, { cookie: A.cookie })).status).toBe(204);
    h.clock.now = new Date(h.clock.now.getTime() - 60_000);
    const [second] = await h.db.select().from(guestLinks).where(eq(guestLinks.id, s.id));
    expect(second!.lockedAt!.getTime()).toBe(first!.lockedAt!.getTime());
    const list = await j(await h.req("GET", "/guest-links", { cookie: A.cookie }));
    expect(list.find((x: any) => x.id === s.id).status).toBe("locked");
    expect((await h.req("POST", "/guest-links/bad-id/lock", { cookie: A.cookie })).status).toBe(404);
  });

  it("exam with a guest link cannot be unpublished", async () => {
    const examId = await exam();
    await create({ examId });
    const r = await h.req("POST", `/exams/${examId}/unpublish`, { cookie: A.cookie });
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("exam_assigned");
  });

  it("lists newest first", async () => {
    const T = await h.login();
    const examId = await exam({ cookie: T.cookie });
    const a = await j(await create({ examId, name: "Một" }, T.cookie));
    h.clock.now = new Date(h.clock.now.getTime() + 1000);
    const b = await j(await create({ examId, name: "Hai" }, T.cookie));
    h.clock.now = new Date(h.clock.now.getTime() - 1000);
    const list = await j(await h.req("GET", "/guest-links", { cookie: T.cookie }));
    expect(list.map((x: any) => x.id)).toEqual([b.id, a.id]);
  });
});

let gseq = 0;
async function seedGuest(linkId: string, teacherId: string, extra: Partial<typeof guests.$inferInsert> = {}) {
  gseq++;
  const [g] = await h.db
    .insert(guests)
    .values({
      linkId,
      teacherId,
      name: `Khách ${gseq}`,
      phone: `09000000${String(gseq).padStart(2, "0")}`,
      consentAt: h.clock.now,
      consentText: "ok",
      resumeTokenHash: `hash-${gseq}-${Math.random()}`,
      ...extra,
    })
    .returning({ id: guests.id });
  return g!.id;
}
async function seedAttempt(assignmentId: string, guestId: string, o: { status: "submitted" | "in_progress"; deadlineAt?: Date }) {
  await h.db.insert(attempts).values({
    assignmentId,
    guestId,
    attemptNo: 1,
    status: o.status,
    startedAt: new Date(h.clock.now.getTime() - 3600_000),
    deadlineAt: o.deadlineAt ?? null,
    submittedAt: o.status === "submitted" ? h.clock.now : null,
    questionOrder: [1],
    maxScore: 10,
    score: o.status === "submitted" ? 5 : null,
  });
}
const listOf = async (cookie: string) => (await j(await h.req("GET", "/guest-links", { cookie }))) as any[];

describe("summaries from seeded data", () => {
  it("counts attempts, callbacks, openCount and derives status", async () => {
    const T = await h.login();
    const examId = await exam({ cookie: T.cookie });
    const pub = await seedGuestLink(h.db, T.id, { examId, kind: "public" });
    await h.db.update(guestLinks).set({ openCount: 7 }).where(eq(guestLinks.id, pub.id));
    const g1 = await seedGuest(pub.id, T.id, { callbackRequestedAt: h.clock.now, status: "wants_callback" });
    const g2 = await seedGuest(pub.id, T.id);
    await seedGuest(pub.id, T.id);
    await seedAttempt(pub.assignmentId, g1, { status: "submitted" });
    await seedAttempt(pub.assignmentId, g2, { status: "in_progress", deadlineAt: new Date(h.clock.now.getTime() + 3600_000) });

    const inv = await seedGuestLink(h.db, T.id, { examId, kind: "invite" });
    const ig = await seedGuest(inv.id, T.id);
    await seedAttempt(inv.assignmentId, ig, { status: "submitted" });

    const exp = await seedGuestLink(h.db, T.id, { examId, kind: "public", expiresAt: new Date("2026-12-01T00:00:00Z") });
    const lck = await seedGuestLink(h.db, T.id, { examId, kind: "public" });
    await h.db.update(guestLinks).set({ lockedAt: h.clock.now }).where(eq(guestLinks.id, lck.id));

    const list = await listOf(T.cookie);
    const by = (id: string) => list.find((x) => x.id === id);
    expect(by(pub.id)).toMatchObject({ attemptCount: 1, callbackCount: 1, openCount: 7, status: "open" });
    expect(by(inv.id)).toMatchObject({ attemptCount: 1, callbackCount: 0, status: "used" });
    expect(by(exp.id)).toMatchObject({ attemptCount: 0, status: "expired" });
    expect(by(lck.id)).toMatchObject({ status: "locked" });
  });

  it("GET runs finalizeExpired: overdue in-progress attempt flips an invite link to used", async () => {
    const T = await h.login();
    const examId = await exam({ cookie: T.cookie });
    const inv = await seedGuestLink(h.db, T.id, { examId, kind: "invite" });
    const g = await seedGuest(inv.id, T.id);
    await seedAttempt(inv.assignmentId, g, { status: "in_progress", deadlineAt: new Date(h.clock.now.getTime() + 60_000) });
    expect((await listOf(T.cookie))[0]).toMatchObject({ status: "open", attemptCount: 0 });
    const saved = h.clock.now;
    try {
      h.clock.now = new Date(saved.getTime() + 60_000 + 31_000);
      expect((await listOf(T.cookie))[0]).toMatchObject({ status: "used", attemptCount: 1 });
      const [a] = await h.db.select().from(attempts).where(eq(attempts.guestId, g));
      expect(a).toMatchObject({ status: "submitted", autoSubmitted: true });
    } finally {
      h.clock.now = saved;
    }
  });
});

describe("input hardening", () => {
  it("strict ISO for expiresAt, control chars stripped from name", async () => {
    const examId = await exam();
    for (const expiresAt of ["12/30/2026", "2026-12-30"]) {
      const r = await create({ examId, expiresAt });
      expect(r.status, expiresAt).toBe(400);
      expect((await j(r)).error).toBe("invalid_body");
    }
    const s = await j(await create({ examId, name: "A\u0001B\u0007\nC" }));
    expect(s.name).toBe("ABC");
    expect((await create({ examId, name: "A\u0000B" })).status).toBe(400); // NUL bị từ chối ở readJson
    expect((await create({ examId, name: "\u0001\u0002" })).status).toBe(400);
  });
});

describe("code collision", () => {
  it("retries on a conflicting code, then gives up with 500 code_collision", async () => {
    const q: number[] = [];
    let fallback = 0;
    const hh = await createHarness({ rand: () => (q.length ? q.shift()! : fallback) });
    const T = await hh.login();
    const r0 = await hh.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("col-1") });
    const examId = (await j(r0)).examId;
    await hh.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
    const mk = () =>
      hh.req("POST", "/guest-links", { cookie: T.cookie, body: { examId, name: "Col", kind: "public", expiresAt: FUTURE, showAnswers: true } });

    // 4 chars of 0 -> "aaaa"
    fallback = 0;
    const first = await j(await mk());
    expect(first.code).toBe("col-aaaa");

    // next attempt collides (aaaa), then 4 chars of 1/36 -> "bbbb"
    const b = 1.5 / 256; // byte 1 -> "b"
    q.push(0, 0, 0, 0, b, b, b, b);
    // each rand consumes one byte; byte = floor(x*256)
    const r = await mk();
    expect(r.status).toBe(201);
    expect((await j(r)).code).toBe("col-bbbb");

    // three collisions in a row -> 500
    fallback = 0;
    const bad = await mk();
    expect(bad.status).toBe(500);
    expect((await j(bad)).error).toBe("code_collision");
  });
});
