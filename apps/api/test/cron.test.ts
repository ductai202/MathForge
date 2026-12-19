import { describe, expect, it, vi } from "vitest";
import { EVENING_UTC_HOURS, readWakeSchedule, saveWakeSchedule, shouldWake, WAKE_KEY, warmDb } from "../src/cron";
import { assignments, exams } from "../src/db/schema";
import { memoryStore } from "../src/storage";
import { createWorker } from "../src/worker";
import { createHarness, makeBundle } from "./harness";
import { createTestDb, j, seedClass, seedStudent, seedUser } from "./helpers";

const EVENING = Date.parse("2026-12-18T12:00:00Z");
const ctx = () => {
  const pending: Promise<unknown>[] = [];
  return { waitUntil: (p: Promise<unknown>) => void pending.push(p), settle: () => Promise.all(pending) };
};

describe("warmDb", () => {
  it("runs select 1 without throwing", async () => {
    await expect(warmDb(await createTestDb())).resolves.toBeUndefined();
  });
});

describe("worker", () => {
  async function setup(over: { warm?: () => Promise<void> } = {}) {
    const db = await createTestDb();
    const close = vi.fn(async () => {});
    const connect = vi.fn(() => ({ db, close }));
    const worker = createWorker<{}>({ connect, store: () => memoryStore(), warm: over.warm as never });
    return { worker, connect, close };
  }

  it("scheduled warms the db exactly once and closes the connection", async () => {
    const warm = vi.fn(async () => {});
    const { worker, connect, close } = await setup({ warm });
    const c = ctx();
    await worker.scheduled({ scheduledTime: EVENING }, {}, c);
    await c.settle();
    expect(warm).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("scheduled swallows a failing warm-up but still closes", async () => {
    const warm = vi.fn(async () => {
      throw new Error("neon asleep");
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { worker, close } = await setup({ warm });
    const c = ctx();
    await worker.scheduled({ scheduledTime: EVENING }, {}, c);
    await expect(c.settle()).resolves.toBeDefined();
    expect(close).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("routes /api/* through the app and closes the connection after", async () => {
    const { worker, close } = await setup();
    const c = ctx();
    const res = await worker.fetch(new Request("https://x.test/api/v1/format/schema"), {}, c);
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain("ttc-exam/v1");
    await c.settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("returns json 404 for non-api paths without opening a connection", async () => {
    const { worker, connect } = await setup();
    const res = await worker.fetch(new Request("https://x.test/teacher/exams"), {}, ctx());
    expect(res.status).toBe(404);
    expect(connect).not.toHaveBeenCalled();
  });

  it("closes the connection even when the app throws", async () => {
    const { worker, close } = await setup();
    const c = ctx();
    const res = await worker.fetch(new Request("https://x.test/api/v1/exams/not-a-uuid"), {}, c);
    expect([401, 404]).toContain(res.status);
    await c.settle();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

const Z = (iso: string) => new Date(iso);
const OPENS = Z("2026-12-19T00:00:00Z");

describe("shouldWake", () => {
  it("exam window includes both edges", () => {
    expect(shouldWake(Z("2026-12-18T23:50:00Z"), [OPENS])).toBe("exam");
    expect(shouldWake(Z("2026-12-18T23:49:59Z"), [OPENS])).toBeNull();
    expect(shouldWake(Z("2026-12-19T00:00:00Z"), [OPENS])).toBe("exam");
    expect(shouldWake(Z("2026-12-19T00:02:00Z"), [OPENS])).toBe("exam");
    expect(shouldWake(Z("2026-12-19T00:02:01Z"), [OPENS])).toBeNull();
  });
  it("evening window 11:00-15:59 UTC regardless of schedule", () => {
    expect([...EVENING_UTC_HOURS]).toEqual([11, 12, 13, 14, 15]);
    expect(shouldWake(Z("2026-12-18T10:59:59Z"), [])).toBeNull();
    expect(shouldWake(Z("2026-12-18T11:00:00Z"), [])).toBe("evening");
    expect(shouldWake(Z("2026-12-18T12:00:00Z"), [])).toBe("evening");
    expect(shouldWake(Z("2026-12-18T15:59:59Z"), [])).toBe("evening");
    expect(shouldWake(Z("2026-12-18T16:00:00Z"), [])).toBeNull();
  });
  it("evening wins over exam; summer date has the same UTC rule (no DST)", () => {
    expect(shouldWake(Z("2026-07-01T12:00:00Z"), [Z("2026-07-01T12:05:00Z")])).toBe("evening");
    expect(shouldWake(Z("2026-07-01T03:00:00Z"), [])).toBeNull();
  });
  it("ignores past entries, matches any of several, empty is null", () => {
    expect(shouldWake(Z("2026-12-18T03:00:00Z"), [Z("2026-12-17T03:00:00Z")])).toBeNull();
    expect(shouldWake(Z("2026-12-18T03:00:00Z"), [])).toBeNull();
    expect(shouldWake(Z("2026-12-18T03:00:00Z"), [Z("2026-12-17T03:00:00Z"), Z("2026-12-18T03:05:00Z")])).toBe("exam");
  });
  it("invalid date yields null", () => {
    expect(shouldWake(new Date("nope"), [OPENS])).toBeNull();
  });
});

describe("wake schedule in R2", () => {
  const putSchedule = (blobs: ReturnType<typeof memoryStore>, text: string) =>
    blobs.put(WAKE_KEY, new TextEncoder().encode(text).buffer as ArrayBuffer, "application/json");

  async function setup(blobs = memoryStore()) {
    const db = await createTestDb();
    const close = vi.fn(async () => {});
    const connect = vi.fn(() => ({ db, close }));
    const warm = vi.fn(async () => {});
    const worker = createWorker<{}>({ connect, store: () => blobs, warm: warm as never });
    return { worker, connect, close, warm, blobs, db };
  }
  const run = async (w: ReturnType<typeof createWorker<{}>>, at: string) => {
    const c = ctx();
    await w.scheduled({ scheduledTime: Date.parse(at) }, {}, c);
    await c.settle();
  };

  it("no schedule at 03:00Z: no connection at all", async () => {
    const s = await setup();
    await run(s.worker, "2026-12-19T03:00:00Z");
    expect(s.connect).not.toHaveBeenCalled();
    expect(s.warm).not.toHaveBeenCalled();
  });

  it("malformed JSON or wrong shape: no throw, no connect", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const text of ["{not json", "null", '{"opensAt":"x"}', '{"opensAt":[1,"bad"]}']) {
      const s = await setup();
      await putSchedule(s.blobs, text);
      await run(s.worker, "2026-12-19T03:00:00Z");
      expect(s.connect).not.toHaveBeenCalled();
      expect(await readWakeSchedule(s.blobs)).toEqual([]);
    }
    err.mockRestore();
  }, 90_000); // dựng 4 DB PGlite liên tiếp, quá hạn mặc định khi máy đang tải nặng

  it("opensAt 03:08Z, run at 03:00Z: warm once, close once", async () => {
    const s = await setup();
    await putSchedule(s.blobs, JSON.stringify({ v: 1, updatedAt: "x", opensAt: ["2026-12-19T03:08:00Z"] }));
    await run(s.worker, "2026-12-19T03:00:00Z");
    expect(s.warm).toHaveBeenCalledTimes(1);
    expect(s.connect).toHaveBeenCalledTimes(1);
    expect(s.close).toHaveBeenCalledTimes(1);
  });

  it("evening run warms and rewrites the schedule", async () => {
    const s = await setup();
    await seedUserAssignment(s.db, "2026-12-20T01:00:00Z");
    await run(s.worker, "2026-12-19T12:00:00Z");
    expect(s.warm).toHaveBeenCalledTimes(1);
    expect(await s.blobs.has(WAKE_KEY)).toBe(true);
    expect((await readWakeSchedule(s.blobs)).map((d) => d.toISOString())).toEqual(["2026-12-20T01:00:00.000Z"]);
  });

  it("R2 read failure is logged, never thrown, no connect", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await setup();
    s.blobs.get = async () => {
      throw new Error("r2 down");
    };
    await run(s.worker, "2026-12-19T03:00:00Z");
    expect(s.connect).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("R2 write failure in evening is logged and the connection still closes", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await setup();
    s.blobs.put = async () => {
      throw new Error("r2 down");
    };
    await run(s.worker, "2026-12-19T12:00:00Z");
    expect(s.warm).toHaveBeenCalledTimes(1);
    expect(s.close).toHaveBeenCalledTimes(1);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("uses deps.now when the event carries no scheduledTime", async () => {
    const blobs = memoryStore();
    const db = await createTestDb();
    const connect = vi.fn(() => ({ db, close: async () => {} }));
    const warm = vi.fn(async () => {});
    const worker = createWorker<{}>({ connect, store: () => blobs, warm: warm as never, now: () => Z("2026-12-18T13:00:00Z") });
    await worker.scheduled({}, {}, ctx());
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it("saveWakeSchedule: future only, within 14 days, ascending, capped at 50, ids/timestamps only", async () => {
    const s = await setup();
    const now = Z("2026-12-18T10:00:00Z");
    const day = 86_400_000;
    const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
    await seedUserAssignment(s.db, at(-day)); // quá khứ
    await seedUserAssignment(s.db, at(0)); // đúng now: loại (nửa mở)
    await seedUserAssignment(s.db, at(15 * day)); // xa quá
    await seedUserAssignment(s.db, at(14 * day)); // mút trên: giữ
    await seedUserAssignment(s.db, at(3_600_000));
    await seedUserAssignment(s.db, at(3_600_000)); // trùng: gộp
    await saveWakeSchedule(s.db, s.blobs, now);
    const raw = JSON.parse(await new Response((await s.blobs.get(WAKE_KEY))!.body).text());
    expect(Object.keys(raw).sort()).toEqual(["opensAt", "updatedAt", "v"]);
    expect(raw.v).toBe(1);
    expect(raw.opensAt).toEqual([at(3_600_000), at(14 * day)]);

    for (let i = 0; i < 60; i++) await seedUserAssignment(s.db, at(2 * 3_600_000 + i * 60_000));
    await saveWakeSchedule(s.db, s.blobs, now);
    expect((await readWakeSchedule(s.blobs)).length).toBe(50);
  });
});

const seeded = new WeakMap<object, { examId: string; teacherId: string }>();
async function seedUserAssignment(db: Awaited<ReturnType<typeof createTestDb>>, opensAt: string) {
  let base = seeded.get(db);
  if (!base) {
    const t = await seedUser(db, { role: "teacher" });
    const [e] = await db
      .insert(exams)
      .values({ code: "wake-x", title: "w", status: "published", source: "web", createdBy: t.id })
      .returning({ id: exams.id });
    base = { examId: e!.id, teacherId: t.id };
    seeded.set(db, base);
  }
  await db.insert(assignments).values({ examId: base.examId, teacherId: base.teacherId, mode: "practice", opensAt: new Date(opensAt) });
}

describe("assignment routes refresh the wake schedule", () => {
  async function ctxH() {
    const h = await createHarness();
    const T = await h.login();
    const code = "wk-1";
    const { examId } = await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle(code) }));
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
    const s = await seedStudent(h.db);
    const cls = await seedClass(h.db, T.id, { code: "WK-C", members: [{ userId: s.id, status: "active" }] });
    const give = (opensAt?: string) =>
      h.req("POST", "/assignments", {
        cookie: T.cookie,
        body: { examId, mode: "practice", targets: { classIds: [cls.id] }, ...(opensAt ? { opensAt } : {}) },
      });
    const sched = async () => (await readWakeSchedule(h.blobs)).map((d) => d.toISOString());
    return { h, T, give, sched };
  }
  // harness clock: 2026-12-16T10:00Z
  const SOON = "2026-12-16T13:00:00.000Z";

  it("create adds, patch moves, delete removes; past opensAt excluded", async () => {
    const { h, T, give, sched } = await ctxH();
    const res = await give(SOON);
    expect(res.status).toBe(201);
    const a = await j(res);
    expect(await sched()).toEqual([SOON]);

    const later = "2026-12-17T01:00:00.000Z";
    const p = await h.req("PATCH", `/assignments/${a.id}`, { cookie: T.cookie, body: { opensAt: later } });
    expect(p.status).toBe(200);
    expect(await sched()).toEqual([later]);

    expect((await h.req("DELETE", `/assignments/${a.id}`, { cookie: T.cookie })).status).toBe(204);
    expect(await sched()).toEqual([]);

    expect((await give("2026-12-15T10:00:00.000Z")).status).toBe(201);
    expect(await sched()).toEqual([]);
  });

  it("R2 write failure does not fail create, patch or delete", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { h, T, give } = await ctxH();
    h.blobs.put = async () => {
      throw new Error("r2 down");
    };
    const res = await give(SOON);
    expect(res.status).toBe(201);
    const a = await j(res);
    expect((await h.req("PATCH", `/assignments/${a.id}`, { cookie: T.cookie, body: { opensAt: SOON } })).status).toBe(200);
    expect((await h.req("DELETE", `/assignments/${a.id}`, { cookie: T.cookie })).status).toBe(204);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("failed requests leave the schedule untouched", async () => {
    const { h, T, give, sched } = await ctxH();
    await give(SOON);
    const before = await sched();
    expect((await h.req("PATCH", `/assignments/${crypto.randomUUID()}`, { cookie: T.cookie, body: { opensAt: "2026-12-17T01:00:00Z" } })).status).toBe(404);
    expect((await h.req("POST", "/assignments", { cookie: T.cookie, body: { mode: "x" } })).status).toBe(400);
    expect(await sched()).toEqual(before);
  });
});
