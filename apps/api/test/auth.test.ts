import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { requireUser } from "../src/auth/middleware";
import { hashPassword, verifyPassword } from "../src/auth/password";
import { randomToken, sha256Hex } from "../src/auth/tokens";
import type { Db } from "../src/db/client";
import { sessions } from "../src/db/schema";
import { memoryStore } from "../src/storage";
import { createTestDb, j, seedUser } from "./helpers";

let db: Db;
let now = new Date("2026-12-16T10:00:00Z");
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await createTestDb();
  app = createApp({ db, blobs: memoryStore(), now: () => now });
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(`/api/v1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const cookieOf = (res: Response) => /ttc_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];

async function login(username: string, password: string) {
  const res = await post("/auth/login", { username, password });
  return { res, token: cookieOf(res) };
}
const me = (token?: string) =>
  app.request("/api/v1/auth/me", { headers: token ? { cookie: `ttc_session=${token}` } : {} });

describe("password", () => {
  it("hashes to the documented format and verifies", async () => {
    const h = await hashPassword("s3cret");
    expect(h).toMatch(/^pbkdf2\$100000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(await verifyPassword("s3cret", h)).toBe(true);
    expect(await verifyPassword("s3creT", h)).toBe(false);
  });
  it("uses a fresh salt each time", async () => {
    expect(await hashPassword("x")).not.toBe(await hashPassword("x"));
  });
  it("rejects malformed stored hashes without throwing", async () => {
    for (const bad of ["", "plain", "pbkdf2$abc$x$y", "pbkdf2$100000$!!$!!", "bcrypt$1$a$b", "pbkdf2$0$AA$AA"]) {
      expect(await verifyPassword("x", bad)).toBe(false);
    }
  });
  it("handles unicode passwords", async () => {
    const h = await hashPassword("mật khẩu ✓");
    expect(await verifyPassword("mật khẩu ✓", h)).toBe(true);
  });
});

describe("tokens", () => {
  it("randomToken is url-safe, correct length and unique", () => {
    const t = randomToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(t);
  });
  it("sha256Hex matches a known vector", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("login/logout/me", () => {
  it("logs in with correct credentials and sets a hardened cookie", async () => {
    const u = await seedUser(db, { username: "long" });
    const { res } = await login("long", u.password);
    expect(res.status).toBe(200);
    const body = await j(res);
    expect(body.user).toMatchObject({ id: u.id, role: "teacher", username: "long" });
    expect(JSON.stringify(body)).not.toContain("pbkdf2");
    const sc = res.headers.get("set-cookie")!;
    expect(sc).toContain("ttc_session=");
    expect(sc).toContain("HttpOnly");
    expect(sc).toContain("Secure");
    expect(sc).toContain("Max-Age=2592000");
    expect(sc).toContain("Path=/");
    expect(sc).toMatch(/SameSite=Lax/i);
  });

  it("stores only the SHA-256 of the token", async () => {
    const u = await seedUser(db);
    const { token } = await login(u.username, u.password);
    const rows = await db.select().from(sessions).where(eq(sessions.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toBe(await sha256Hex(token!));
    expect(rows[0]!.tokenHash).not.toBe(token);
    expect(rows[0]!.expiresAt.getTime()).toBe(now.getTime() + 2592000 * 1000);
  });

  it("wrong password, unknown user and disabled user all get the identical 401 body", async () => {
    const u = await seedUser(db);
    const d = await seedUser(db, { disabled: true });
    const wrong = await login(u.username, "nope-nope");
    const unknown = await login("does-not-exist", "nope-nope");
    const disabled = await login(d.username, d.password);
    for (const r of [wrong, unknown, disabled]) {
      expect(r.res.status).toBe(401);
      expect(r.res.headers.get("set-cookie")).toBeNull();
    }
    const bodies = await Promise.all([wrong, unknown, disabled].map((r) => r.res.text()));
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0]!)).toEqual({ error: "invalid_credentials" });
  });

  it("rejects malformed login bodies with 400", async () => {
    expect((await post("/auth/login", {})).status).toBe(400);
    expect((await post("/auth/login", { username: 1, password: 2 })).status).toBe(400);
    const res = await app.request("/api/v1/auth/login", { method: "POST", body: "not json", headers: { "content-type": "application/json" } });
    expect(res.status).toBe(400);
  });

  it("GET /auth/me returns the user with a cookie and 401 without", async () => {
    const u = await seedUser(db);
    const { token } = await login(u.username, u.password);
    const ok = await me(token);
    expect(ok.status).toBe(200);
    expect((await j(ok)).user.role).toBe("teacher");
    const no = await me();
    expect(no.status).toBe(401);
    expect(await no.json()).toEqual({ error: "unauthorized" });
  });

  it("rejects a tampered or random cookie", async () => {
    const u = await seedUser(db);
    const { token } = await login(u.username, u.password);
    expect((await me(token!.slice(0, -1) + (token!.endsWith("A") ? "B" : "A"))).status).toBe(401);
    expect((await me(randomToken())).status).toBe(401);
    expect((await me("")).status).toBe(401);
  });

  it("logout returns 204, deletes the server-side session and the cookie stops working", async () => {
    const u = await seedUser(db);
    const { token } = await login(u.username, u.password);
    const res = await app.request("/api/v1/auth/logout", { method: "POST", headers: { cookie: `ttc_session=${token}` } });
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/ttc_session=;/);
    expect(await db.select().from(sessions).where(eq(sessions.userId, u.id))).toHaveLength(0);
    expect((await me(token)).status).toBe(401);
  });

  it("logout without a cookie is still 204", async () => {
    expect((await app.request("/api/v1/auth/logout", { method: "POST" })).status).toBe(204);
  });

  it("logging out one session leaves other sessions alive", async () => {
    const u = await seedUser(db);
    const a = (await login(u.username, u.password)).token!;
    const b = (await login(u.username, u.password)).token!;
    await app.request("/api/v1/auth/logout", { method: "POST", headers: { cookie: `ttc_session=${a}` } });
    expect((await me(a)).status).toBe(401);
    expect((await me(b)).status).toBe(200);
  });

  it("expires sessions after 30 days", async () => {
    const u = await seedUser(db);
    const { token } = await login(u.username, u.password);
    const saved = now;
    try {
      now = new Date(saved.getTime() + 29 * 86400_000);
      expect((await me(token)).status).toBe(200);
      now = new Date(saved.getTime() + 31 * 86400_000);
      expect((await me(token)).status).toBe(401);
    } finally {
      now = saved;
    }
  });

  it("a user disabled after login loses access immediately", async () => {
    const u = await seedUser(db);
    const { token } = await login(u.username, u.password);
    const { users } = await import("../src/db/schema");
    await db.update(users).set({ disabled: true }).where(eq(users.id, u.id));
    expect((await me(token)).status).toBe(401);
  });

  it("unknown routes return a JSON 404", async () => {
    const res = await app.request("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("requireUser roles", () => {
  it("returns 401 without auth and 403 for the wrong role", async () => {
    const t = await seedUser(db, { role: "teacher" });
    const s = await seedUser(db, { role: "student" });
    const tt = (await login(t.username, t.password)).token!;
    const st = (await login(s.username, s.password)).token!;
    const { Hono } = await import("hono");
    const probe = new Hono<import("../src/auth/middleware").AppEnv>();
    probe.use("*", async (c, next) => {
      c.set("db", db);
      c.set("now", () => now);
      await next();
    });
    probe.get("/t", requireUser({ roles: ["teacher"] }), (c) => c.json({ ok: c.get("user").via }));
    const get = (token?: string) => probe.request("/t", { headers: token ? { cookie: `ttc_session=${token}` } : {} });
    expect((await get()).status).toBe(401);
    const forbidden = await get(st);
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: "forbidden" });
    const ok = await get(tt);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: "session" });
  });
});
