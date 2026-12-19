import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { authThrottle } from "../src/db/schema";
import { LIMITS, purgeStale } from "../src/auth/throttle";
import { createHarness, type Harness } from "./harness";
import { j, seedClass, seedStudent, seedUser } from "./helpers";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});

const ip = (a: string) => ({ "cf-connecting-ip": a });
const login = (username: string, password: string, headers: Record<string, string> = ip("1.1.1.1")) =>
  h.req("POST", "/auth/login", { body: { username, password }, headers });
const minutes = (n: number) => n * 60_000;
const advance = (ms: number) => (h.clock.now = new Date(h.clock.now.getTime() + ms));

describe("migration", () => {
  it("has a drizzle migration creating auth_throttle", () => {
    const dir = fileURLToPath(new URL("../drizzle", import.meta.url));
    const files = readdirSync(dir).filter((f) => f.startsWith("0003_") && f.endsWith(".sql"));
    expect(files).toHaveLength(1);
  });
});

describe("I1: global login key does not collide with the (identifier, IP) key", () => {
  it("usernames with control characters are rejected before any throttle/DB work", async () => {
    const before = await h.db.select().from(authThrottle);
    const r = await login("teacher\n1.2.3.4", "x", ip("7.7.7.7"));
    expect(r.status).toBe(400);
    expect(await h.db.select().from(authThrottle)).toHaveLength(before.length);
  });
  it("6 attempts on 'name\\n<ip>' from another IP do not lock the real user at that IP", async () => {
    const u = await seedUser(h.db, { role: "teacher", username: "thayKhoa", password: "right-password" });
    for (let i = 0; i < 6; i++) await login(`${u.username}\n5.5.5.5`, "x", ip(`7.7.${i}.1`));
    expect(LIMITS.loginIdGlobal.prefix).not.toBe(LIMITS.loginId.prefix);
    expect((await login(u.username, "right-password", ip("5.5.5.5"))).status).toBe(200);
  });
});

describe("login throttle", () => {
  it("blocks the 6th attempt for one (identifier, IP) with 429 + Retry-After, even with the right password", async () => {
    const u = await seedUser(h.db, { role: "teacher", username: "thayLong", password: "right-password" });
    for (let i = 0; i < LIMITS.loginId.max; i++) {
      expect((await login(u.username, "wrong", ip("9.9.9.9"))).status).toBe(401);
    }
    // Mật khẩu đúng vẫn bị chặn: chứng tỏ chặn xảy ra trước khi kiểm mật khẩu.
    const res = await login(u.username, "right-password", ip("9.9.9.9"));
    expect(res.status).toBe(429);
    const body = await j(res);
    expect(body.error).toBe("too_many_attempts");
    expect(body.retryAfterSec).toBeGreaterThan(0);
    expect(body.retryAfterSec).toBeLessThanOrEqual(15 * 60);
    expect(res.headers.get("retry-after")).toBe(String(body.retryAfterSec));
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("answers identically for unknown and known identifiers (no existence leak)", async () => {
    await seedUser(h.db, { role: "teacher", username: "real", password: "pw-real-1234" });
    for (const name of ["real", "ghost"]) {
      for (let i = 0; i < LIMITS.loginId.max; i++) await login(name, "wrong", ip("8.8.8.8"));
    }
    const a = await login("real", "x", ip("8.8.8.8"));
    const b = await login("ghost", "x", ip("8.8.8.8"));
    expect(a.status).toBe(429);
    expect(b.status).toBe(429);
    expect(await j(a)).toEqual(await j(b));
  });

  it("resets after the window passes", async () => {
    const u = await seedUser(h.db, { username: "thayA", password: "right-password" });
    for (let i = 0; i < LIMITS.loginId.max; i++) await login(u.username, "wrong", ip("6.6.6.6"));
    expect((await login(u.username, "right-password", ip("6.6.6.6"))).status).toBe(429);
    advance(minutes(15) - 1000);
    expect((await login(u.username, "right-password", ip("6.6.6.6"))).status).toBe(429);
    advance(2000);
    expect((await login(u.username, "right-password", ip("6.6.6.6"))).status).toBe(200);
  });

  it("successful login clears the identifier counter but not the IP counter", async () => {
    const u = await seedUser(h.db, { username: "thayB", password: "right-password" });
    for (let i = 0; i < LIMITS.loginId.max - 1; i++) await login(u.username, "wrong");
    expect((await login(u.username, "right-password")).status).toBe(200);
    // đếm lại từ 0: 4 lần sai nữa vẫn chưa bị chặn
    for (let i = 0; i < LIMITS.loginId.max - 1; i++) expect((await login(u.username, "wrong")).status).toBe(401);
    expect((await login(u.username, "right-password")).status).toBe(200);
    const rows = await h.db.select().from(authThrottle);
    const ipRow = rows.find((r) => r.key.startsWith("login:ip:"));
    expect(ipRow?.count).toBe(LIMITS.loginId.max * 2 - 2);
  });

  it("successful logins never count", async () => {
    const u = await seedUser(h.db, { username: "thayC", password: "right-password" });
    for (let i = 0; i < LIMITS.loginId.max + 3; i++) expect((await login(u.username, "right-password")).status).toBe(200);
  });

  it("limits per IP across different identifiers, and other IPs are unaffected", async () => {
    for (let i = 0; i < LIMITS.loginIp.max; i++) {
      expect((await login(`nobody${i}`, "wrong", ip("5.5.5.5"))).status).toBe(401);
    }
    const blocked = await login("nobody-new", "wrong", ip("5.5.5.5"));
    expect(blocked.status).toBe(429);
    expect((await login("nobody-new", "wrong", ip("5.5.5.6"))).status).toBe(401);
  });

  it("identifier is normalised (case and phone format)", async () => {
    const s = await seedStudent(h.db, { phone: "0912345678", password: "right-password" });
    for (let i = 0; i < LIMITS.loginId.max; i++) {
      const variants = ["0912 345 678", "0912345678", "+84912345678", "091-2345-678", "0912345678"];
      await login(variants[i]!, "wrong", ip("4.4.4.4"));
    }
    expect((await login("0912.345.678", "right-password", ip("4.4.4.4"))).status).toBe(429);
    const t = await seedUser(h.db, { username: "ThayD", password: "right-password" });
    for (let i = 0; i < LIMITS.loginId.max; i++) await login(i % 2 ? "THAYD" : "thayd", "wrong", ip("3.3.3.3"));
    expect((await login(t.username, "right-password", ip("3.3.3.3"))).status).toBe(429);
    void s;
  });

  it("falls back to x-forwarded-for first value, then 'unknown'", async () => {
    for (let i = 0; i < LIMITS.loginIp.max; i++) {
      await login(`n${i}`, "wrong", { "x-forwarded-for": "2.2.2.2, 10.0.0.1" });
    }
    expect((await login("zz", "wrong", { "x-forwarded-for": "2.2.2.2" })).status).toBe(429);
    for (let i = 0; i < LIMITS.loginIp.max; i++) await login(`m${i}`, "wrong", {});
    expect((await login("zz", "wrong", {})).status).toBe(429);
  });

  it("pending_approval (correct password) does not count as a failure", async () => {
    const t = await seedUser(h.db, { username: "teacherP", password: "right-password" });
    const s = await seedStudent(h.db, { phone: "0911111111", password: "right-password" });
    const cls = await seedClass(h.db, t.id, { code: "K1", members: [{ userId: s.id, status: "pending" }] });
    void cls;
    for (let i = 0; i < LIMITS.loginId.max + 2; i++) {
      expect((await login("0911111111", "right-password")).status).toBe(403);
    }
  });

  it("stores no raw phone, username or IP in auth_throttle", async () => {
    await login("0912345678", "wrong", ip("203.0.113.9"));
    await login("someUser", "wrong", ip("203.0.113.9"));
    await h.req("POST", "/auth/forgot", { body: { phone: "0912345678" }, headers: ip("203.0.113.9") });
    const rows = await h.db.select().from(authThrottle);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const r of rows) {
      expect(r.key).toMatch(/^(login|forgot|register|chpw):(idg|id|ip|user):[0-9a-f]{64}$/);
      expect(r.key).not.toContain("0912345678");
      expect(r.key).not.toContain("203.0.113.9");
      expect(r.key.toLowerCase()).not.toContain("someuser");
    }
  });
});

describe("register throttle", () => {
  it("allows 10 per hour per IP then 429; resets after an hour", async () => {
    const t = await seedUser(h.db, { username: "t1" });
    await seedClass(h.db, t.id, { code: "LOP1" });
    const reg = (n: number, headers = ip("1.2.3.4")) =>
      h.req("POST", "/auth/register", {
        body: { name: "Em", phone: `09000000${String(n).padStart(2, "0")}`, classCode: "LOP1", password: "password123" },
        headers,
      });
    for (let i = 0; i < LIMITS.register.max; i++) expect((await reg(i)).status).toBe(201);
    const res = await reg(50);
    expect(res.status).toBe(429);
    expect((await j(res)).error).toBe("too_many_attempts");
    expect(res.headers.get("retry-after")).not.toBeNull();
    expect((await reg(51, ip("1.2.3.5"))).status).toBe(201);
    advance(minutes(60) + 1000);
    expect((await reg(52)).status).toBe(201);
  });
});

describe("forgot throttle", () => {
  const forgot = (phone: string, headers: Record<string, string>) =>
    h.req("POST", "/auth/forgot", { body: { phone }, headers });

  it("allows 3 per hour per identifier (any IP), 5 per hour per IP", async () => {
    for (let i = 0; i < LIMITS.forgotId.max; i++) {
      expect((await forgot("0933333333", ip(`1.0.0.${i}`))).status).toBe(204);
    }
    const res = await forgot("0933333333", ip("1.0.0.99"));
    expect(res.status).toBe(429);
    expect((await j(res)).error).toBe("too_many_attempts");
    // cùng IP, số khác
    for (let i = 0; i < LIMITS.forgotIp.max; i++) {
      expect((await forgot(`09440000${i}0`.slice(0, 10), ip("2.0.0.1"))).status).toBe(204);
    }
    expect((await forgot("0955555555", ip("2.0.0.1"))).status).toBe(429);
    advance(minutes(60) + 1000);
    expect((await forgot("0933333333", ip("1.0.0.99"))).status).toBe(204);
  });
});

describe("change-password throttle", () => {
  it("blocks after 5 wrong current passwords per user, before hashing; success clears", async () => {
    const me = await h.login({ role: "student", username: "TTC-7001", password: "old-password-1" });
    const change = (cur: string) =>
      h.req("POST", "/auth/change-password", {
        cookie: me.cookie,
        body: { currentPassword: cur, newPassword: "brand-new-pass" },
        headers: ip("1.1.1.1"),
      });
    for (let i = 0; i < LIMITS.changePassword.max - 1; i++) expect((await change("nope")).status).toBe(401);
    expect((await change("old-password-1")).status).toBe(204); // clears
    for (let i = 0; i < LIMITS.changePassword.max; i++) expect((await change("nope")).status).toBe(401);
    const res = await change("brand-new-pass");
    expect(res.status).toBe(429);
    expect((await j(res)).error).toBe("too_many_attempts");
    advance(minutes(15) + 1000);
    expect((await change("brand-new-pass")).status).toBe(204);
  });
});

describe("housekeeping", () => {
  it("purgeStale deletes rows older than a day only", async () => {
    const now = h.clock.now;
    await h.db.insert(authThrottle).values([
      { key: "old", count: 1, windowStart: new Date(now.getTime() - 25 * 3600_000) },
      { key: "fresh", count: 1, windowStart: new Date(now.getTime() - 3600_000) },
    ]);
    await purgeStale(h.db, now);
    expect((await h.db.select().from(authThrottle)).map((r) => r.key)).toEqual(["fresh"]);
  });
});
