import { beforeAll, describe, expect, it } from "vitest";
import { authThrottle } from "../src/db/schema";
import { LIMITS, throttleKey } from "../src/auth/throttle";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedGuestLink, seedStudent, seedUser } from "./helpers";

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});

const ip = (a: string) => ({ "cf-connecting-ip": a });
const login = (username: string, password: string, headers = ip("1.1.1.1")) =>
  h.req("POST", "/auth/login", { body: { username, password }, headers });

describe("I-1: reserve-first throttle (parallel bursts cannot bypass the limit)", () => {
  it("12 parallel wrong logins with max 5 -> exactly 5 get 401, the other 7 get 429", async () => {
    await seedUser(h.db, { username: "burst-user", password: "right-password" });
    const res = await Promise.all(Array.from({ length: 12 }, () => login("burst-user", "wrong", ip("2.2.2.2"))));
    const codes = res.map((r) => r.status).sort();
    expect(codes.filter((s) => s === 401)).toHaveLength(LIMITS.loginId.max);
    expect(codes.filter((s) => s === 429)).toHaveLength(12 - LIMITS.loginId.max);
  });

  it("parallel burst from many IPs at one identity is capped by the per-identity global limit's reservation too", async () => {
    await seedUser(h.db, { username: "burst-global", password: "right-password" });
    const key = await throttleKey(LIMITS.loginIdGlobal, "burst-global");
    await h.db.insert(authThrottle).values({ key, count: LIMITS.loginIdGlobal.max - 2, windowStart: h.clock.now });
    const res = await Promise.all(Array.from({ length: 6 }, (_, i) => login("burst-global", "wrong", ip(`3.3.3.${i}`))));
    expect(res.filter((r) => r.status === 401)).toHaveLength(2);
    expect(res.filter((r) => r.status === 429)).toHaveLength(4);
  });

  it("parallel wrong current-password attempts on change-password stop at the limit", async () => {
    const u = await h.login({ role: "student" });
    const res = await Promise.all(
      Array.from({ length: 9 }, () =>
        h.req("POST", "/auth/change-password", { cookie: u.cookie, body: { currentPassword: "nope", newPassword: "new-password-1" } }),
      ),
    );
    expect(res.filter((r) => r.status === 401)).toHaveLength(LIMITS.changePassword.max);
    expect(res.filter((r) => r.status === 429)).toHaveLength(9 - LIMITS.changePassword.max);
  });

  it("parallel unknown guest link codes: at most `max` get 404, the rest 429", async () => {
    const res = await Promise.all(
      Array.from({ length: LIMITS.guestMiss.max + 10 }, (_, i) => h.req("GET", `/public/k/nolink-${i}`, { headers: ip("4.4.4.4") })),
    );
    expect(res.filter((r) => r.status === 404)).toHaveLength(LIMITS.guestMiss.max);
    expect(res.filter((r) => r.status === 429)).toHaveLength(10);
  });

  it("successful logins give back their reservation (a class behind one IP can log in freely)", async () => {
    const u = await seedUser(h.db, { username: "many-ok", password: "right-password" });
    for (let i = 0; i < LIMITS.loginIp.max + 5; i++) {
      expect((await login(u.username, "right-password", ip("5.5.5.5"))).status).toBe(200);
    }
    // và các lần sai vẫn được đếm
    expect((await login(u.username, "wrong", ip("5.5.5.5"))).status).toBe(401);
  });
});

describe("M3: identity lock is per (identity, IP); a global per-identity cap stays high", () => {
  it("5 wrong passwords from a stranger's IP do not lock the owner out from another IP", async () => {
    const t = await seedUser(h.db, { username: "thaylock", password: "right-password" });
    for (let i = 0; i < LIMITS.loginId.max; i++) expect((await login(t.username, "wrong", ip("6.6.6.6"))).status).toBe(401);
    expect((await login(t.username, "wrong", ip("6.6.6.6"))).status).toBe(429);
    expect((await login(t.username, "right-password", ip("6.6.6.6"))).status).toBe(429);
    expect((await login(t.username, "right-password", ip("7.7.7.7"))).status).toBe(200);
  });

  it("the global per-identity cap is 100 per 15 minutes and still blocks distributed guessing", async () => {
    expect(LIMITS.loginIdGlobal.max).toBe(100);
    expect(LIMITS.loginIdGlobal.windowMs).toBe(15 * 60_000);
    await seedUser(h.db, { username: "distributed", password: "right-password" });
    const key = await throttleKey(LIMITS.loginIdGlobal, "distributed");
    await h.db.insert(authThrottle).values({ key, count: LIMITS.loginIdGlobal.max, windowStart: h.clock.now });
    const r = await login("distributed", "right-password", ip("8.8.8.8"));
    expect(r.status).toBe(429);
    expect((await j(r)).error).toBe("too_many_attempts");
  });
});

describe("M5: class code lookup is rate limited per IP", () => {
  it("61st lookup within 15 minutes -> 429; other IPs are unaffected; valid and unknown codes both count", async () => {
    const t = await seedUser(h.db, { username: "t-cls" });
    await seedClass(h.db, t.id, { code: "LOOK-1" });
    const get = (code: string, a: string) => h.req("GET", `/public/classes/${code}`, { headers: ip(a) });
    expect(LIMITS.classLookup.max).toBe(60);
    for (let i = 0; i < 60; i++) expect((await get(i % 2 ? "LOOK-1" : `NOPE-${i}`, "9.9.9.9")).status).not.toBe(429);
    const blocked = await get("LOOK-1", "9.9.9.9");
    expect([blocked.status, (await j(blocked)).error]).toEqual([429, "too_many_attempts"]);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect((await get("LOOK-1", "9.9.9.10")).status).toBe(200);
  });
});

describe("M1: guest start - no submittedAt oracle, per (link, phone) start limit", () => {
  let T: { id: string; cookie: string };
  let examId: string;
  beforeAll(async () => {
    T = await h.login();
    examId = (await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("thr-1") }))).examId;
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
  });
  let n = 0;
  const start = (code: string, phone: string) =>
    h.req("POST", `/public/k/${code}/start`, { body: { name: "Trần Gia Bảo", phone }, headers: ip(`11.0.0.${++n}`) });

  it("6th start for the same (link, phone) within an hour -> 429, other phone / other link unaffected, resets after an hour", async () => {
    const l = await seedGuestLink(h.db, T.id, { examId, durationMinutes: 90 });
    const l2 = await seedGuestLink(h.db, T.id, { examId, durationMinutes: 90 });
    for (let i = 0; i < LIMITS.guestStartPhone.max; i++) expect((await start(l.code, "0987654321")).status).toBeLessThan(300);
    const blocked = await start(l.code, "+84 987 654 321");
    expect([blocked.status, (await j(blocked)).error]).toEqual([429, "too_many_attempts"]);
    expect((await start(l.code, "0912345678")).status).toBe(201);
    expect((await start(l2.code, "0987654321")).status).toBe(201);
    h.clock.now = new Date(h.clock.now.getTime() + 61 * 60_000);
    expect((await start(l.code, "0987654321")).status).toBe(200);
  });

  it("409 already_submitted carries only the masked phone", async () => {
    const l = await seedGuestLink(h.db, T.id, { examId, durationMinutes: 90 });
    const r = await start(l.code, "0955000111");
    const cookie = /ttc_guest=([^;]+)/.exec(r.headers.get("set-cookie")!)![0];
    const sub = await h.req("POST", `/public/k/${l.code}/submit`, { cookie, headers: ip("11.1.1.1") });
    expect(sub.status).toBe(200);
    const again = await start(l.code, "0955000111");
    expect([again.status, await j(again)]).toEqual([409, { error: "already_submitted", maskedPhone: "0955 xxx 111" }]);
  });
});

void seedStudent;
