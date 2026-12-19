import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { FINALIZE_BATCH, finalizeExpired } from "../src/attempts/finalize";
import { sha256Hex } from "../src/auth/tokens";
import { attempts, guests } from "../src/db/schema";
import { createWorker } from "../src/worker";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedGuestLink, seedStudent } from "./helpers";

let h: Harness;
let T: { id: string; cookie: string };
let examId: string;
const NOW = new Date("2026-12-16T10:00:00Z");

beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
  examId = (await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("fin-cap") }))).examId;
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
});

/** `n` lượt đang làm đã quá hạn (deadline cách nhau 1 phút, càng nhỏ chỉ số càng cũ) trên một assignment mới. */
async function expiredAttempts(n: number) {
  const a = await seedAssignment(h.db, { examId, teacherId: T.id, mode: "test" });
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = await seedStudent(h.db);
    const [row] = await h.db
      .insert(attempts)
      .values({
        assignmentId: a.id,
        studentId: s.id,
        attemptNo: 1,
        status: "in_progress",
        startedAt: new Date(NOW.getTime() - 3 * 3_600_000),
        deadlineAt: new Date(NOW.getTime() - 2 * 3_600_000 + i * 60_000),
        questionOrder: [1, 2, 3],
        maxScore: 3,
      })
      .returning({ id: attempts.id });
    ids.push(row!.id);
  }
  return { assignmentId: a.id, ids };
}
const open = async (assignmentId: string) =>
  (await h.db.select({ id: attempts.id }).from(attempts).where(and(eq(attempts.assignmentId, assignmentId), eq(attempts.status, "in_progress")))).length;

describe("I-3: finalizeExpired is capped per call", () => {
  it("default cap is 25 for teacher-wide / assignment-wide sweeps; the rest go on the next call, oldest deadline first", async () => {
    expect(FINALIZE_BATCH).toBe(25);
    const { assignmentId, ids } = await expiredAttempts(30);
    expect(await finalizeExpired(h.db, { teacherId: T.id }, NOW)).toBe(25);
    expect(await open(assignmentId)).toBe(5);
    const stillOpen = await h.db.select({ id: attempts.id }).from(attempts).where(and(eq(attempts.assignmentId, assignmentId), eq(attempts.status, "in_progress")));
    expect(stillOpen.map((r) => r.id).sort()).toEqual(ids.slice(25).sort()); // 5 lượt có deadline mới nhất
    expect(await finalizeExpired(h.db, { assignmentId }, NOW)).toBe(5);
    expect(await open(assignmentId)).toBe(0);
    expect(await finalizeExpired(h.db, { teacherId: T.id }, NOW)).toBe(0);
  });

  it("an explicit limit overrides the default; a single student's own attempts are never capped", async () => {
    const { assignmentId } = await expiredAttempts(12);
    expect(await finalizeExpired(h.db, { assignmentId }, NOW, 4)).toBe(4);
    expect(await open(assignmentId)).toBe(8);
    expect(await finalizeExpired(h.db, { assignmentId }, NOW, 100)).toBe(8);
  });

  it("teacher-facing GET finalizes at most 25 per request", async () => {
    const { assignmentId } = await expiredAttempts(27);
    h.clock.now = new Date(NOW.getTime());
    const res = await h.req("GET", "/teacher/overview", { cookie: T.cookie });
    expect(res.status).toBe(200);
    expect(await open(assignmentId)).toBe(2);
    h.clock.now = new Date("2026-12-16T10:00:00Z");
  });

  it("M2: single-assignment reports (scores, export, question-stats) finalize ALL expired attempts, not just 25", async () => {
    for (const path of ["scores", "question-stats", "export?format=csv"]) {
      const { assignmentId } = await expiredAttempts(30);
      h.clock.now = new Date(NOW.getTime());
      const res = await h.req("GET", `/assignments/${assignmentId}/${path}`, { cookie: T.cookie });
      expect([path, res.status < 400]).toEqual([path, true]);
      expect([path, await open(assignmentId)]).toEqual([path, 0]);
    }
    h.clock.now = new Date("2026-12-16T10:00:00Z");
  });

  it("guest session still finalizes the guest's own expired attempt even when 25+ others are pending", async () => {
    const l = await seedGuestLink(h.db, T.id, { examId, durationMinutes: 30 });
    let ownToken = "";
    let ownAttempt = "";
    for (let i = 0; i < FINALIZE_BATCH + 1; i++) {
      const token = `tok-${i}-${"x".repeat(40)}`;
      const [g] = await h.db
        .insert(guests)
        .values({
          linkId: l.id,
          teacherId: T.id,
          name: `Khách ${i}`,
          phone: `09000${String(10000 + i)}`,
          consentAt: NOW,
          consentText: "đồng ý",
          resumeTokenHash: await sha256Hex(token),
        })
        .returning({ id: guests.id });
      const [a] = await h.db
        .insert(attempts)
        .values({
          assignmentId: l.assignmentId,
          guestId: g!.id,
          attemptNo: 1,
          status: "in_progress",
          startedAt: new Date(NOW.getTime() - 3 * 3_600_000),
          deadlineAt: new Date(NOW.getTime() - 2 * 3_600_000 + i * 60_000), // chỉ số lớn = mới hết hạn nhất
          questionOrder: [1, 2, 3],
          maxScore: 3,
        })
        .returning({ id: attempts.id });
      ownToken = token;
      ownAttempt = a!.id;
    }
    const res = await h.req("GET", `/public/k/${l.code}/attempt`, { cookie: `ttc_guest=${ownToken}`, headers: { "cf-connecting-ip": "13.0.0.1" } });
    expect(res.status).toBe(200);
    const [own] = await h.db.select().from(attempts).where(eq(attempts.id, ownAttempt));
    expect(own!.status).toBe("submitted");
    expect(await open(l.assignmentId)).toBe(0); // 25 lượt cũ nhất do resolveLink, lượt của chính khách do guestSession
  });
});

describe("I-3: cron sweep only when the DB is already awake", () => {
  const EVENING = Date.parse("2026-12-16T12:00:00Z"); // 19h VN, trong khung tối: cron mở DB
  const NIGHT = Date.parse("2026-12-16T20:00:00Z"); // ngoài khung: cron không mở DB

  it("scheduled (evening) finalizes up to 100 expired attempts", async () => {
    await finalizeExpired(h.db, {}, NOW, 100_000); // dọn phần còn lại của các test trước
    const { assignmentId } = await expiredAttempts(120);
    const close = vi.fn(async () => {});
    const connect = vi.fn(() => ({ db: h.db, close }));
    const worker = createWorker<{}>({ connect, store: () => h.blobs, warm: async () => {}, now: () => new Date(EVENING) });
    await worker.scheduled({ scheduledTime: EVENING }, {}, { waitUntil() {} });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(await open(assignmentId)).toBe(20);
    await worker.scheduled({ scheduledTime: EVENING }, {}, { waitUntil() {} });
    expect(await open(assignmentId)).toBe(0);
  });

  it("scheduled outside the wake window never connects, so nothing is swept", async () => {
    const { assignmentId } = await expiredAttempts(3);
    const connect = vi.fn(() => ({ db: h.db, close: async () => {} }));
    const worker = createWorker<{}>({ connect, store: () => h.blobs, warm: async () => {} });
    await worker.scheduled({ scheduledTime: NIGHT }, {}, { waitUntil() {} });
    expect(connect).not.toHaveBeenCalled();
    expect(await open(assignmentId)).toBe(3);
  });

  it("a failing sweep is swallowed and the connection still closes", async () => {
    const close = vi.fn(async () => {});
    const broken = { execute: async () => { throw new Error("db down"); }, select: () => { throw new Error("db down"); } };
    const worker = createWorker<{}>({ connect: () => ({ db: broken as never, close }), store: () => h.blobs, warm: async () => {} });
    await expect(worker.scheduled({ scheduledTime: EVENING }, {}, { waitUntil() {} })).resolves.toBeUndefined();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

void sql;
