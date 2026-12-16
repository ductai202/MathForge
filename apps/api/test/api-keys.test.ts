import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { requireUser, type AppEnv } from "../src/auth/middleware";
import { sha256Hex } from "../src/auth/tokens";
import type { Db } from "../src/db/client";
import { apiKeys, users } from "../src/db/schema";
import { memoryStore } from "../src/storage";
import { createTestDb, j, seedUser } from "./helpers";

let db: Db;
let app: ReturnType<typeof createApp>;
let probe: Hono<AppEnv>;
let now = new Date("2026-12-16T10:00:00Z");

beforeAll(async () => {
  db = await createTestDb();
  app = createApp({ db, blobs: memoryStore(), now: () => now });
  probe = new Hono<AppEnv>();
  probe.use("*", async (c, next) => {
    c.set("db", db);
    c.set("now", () => now);
    await next();
  });
  probe.get("/key-ok", requireUser({ allowApiKey: true, roles: ["teacher"] }), (c) => c.json({ via: c.get("user").via, id: c.get("user").id }));
  probe.get("/session-only", requireUser(), (c) => c.json({ ok: true }));
});

async function loginAs(opts: Parameters<typeof seedUser>[1] = {}) {
  const u = await seedUser(db, opts);
  const res = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: u.username, password: u.password }),
  });
  const token = /ttc_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")![1]!;
  return { ...u, cookie: `ttc_session=${token}` };
}
const call = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
  app.request(`/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const createKey = async (cookie: string, name = "máy của thầy") => {
  const res = await call("POST", "/api-keys", { cookie }, { name });
  return { res, body: await j(res) };
};
const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

describe("api keys", () => {
  it("creates a key: 201 with ttc_ prefix, 32 random bytes, prefix = first 12 chars", async () => {
    const t = await loginAs();
    const { res, body } = await createKey(t.cookie);
    expect(res.status).toBe(201);
    expect(body.key).toMatch(/^ttc_[A-Za-z0-9_-]{43}$/);
    expect(body.prefix).toBe(body.key.slice(0, 12));
    expect(body.name).toBe("máy của thầy");
    expect(body.id).toBeTruthy();
  });

  it("stores only the sha256 of the key", async () => {
    const t = await loginAs();
    const { body } = await createKey(t.cookie);
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, body.id));
    expect(row!.keyHash).toBe(await sha256Hex(body.key));
    expect(JSON.stringify(row)).not.toContain(body.key);
  });

  it("list never leaks key or hash, and is scoped to the owner", async () => {
    const a = await loginAs();
    const b = await loginAs();
    const ka = (await createKey(a.cookie, "a")).body;
    await createKey(b.cookie, "b");
    const res = await call("GET", "/api-keys", { cookie: a.cookie });
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body.items).toHaveLength(1);
    expect(Object.keys(body.items[0]).sort()).toEqual(["createdAt", "id", "lastUsedAt", "name", "prefix", "revokedAt"]);
    expect(body.items[0]).toMatchObject({ id: ka.id, name: "a", prefix: ka.prefix, lastUsedAt: null, revokedAt: null });
    expect(text).not.toContain(ka.key);
    expect(text).not.toContain("keyHash");
    expect(text).not.toContain(await sha256Hex(ka.key));
  });

  it("validates the name", async () => {
    const t = await loginAs();
    for (const body of [{}, { name: "" }, { name: "   " }, { name: 5 }, { name: "x".repeat(101) }]) {
      expect((await call("POST", "/api-keys", { cookie: t.cookie }, body)).status).toBe(400);
    }
  });

  it("requires a session: 401 anonymous, 403 student", async () => {
    expect((await call("POST", "/api-keys", {}, { name: "x" })).status).toBe(401);
    expect((await call("GET", "/api-keys", {})).status).toBe(401);
    const s = await loginAs({ role: "student" });
    const res = await call("POST", "/api-keys", { cookie: s.cookie }, { name: "x" });
    expect(res.status).toBe(403);
    expect(await j(res)).toEqual({ error: "forbidden" });
    expect((await call("GET", "/api-keys", { cookie: s.cookie })).status).toBe(403);
  });

  it("an API key cannot create, list or revoke keys (401)", async () => {
    const t = await loginAs();
    const { body } = await createKey(t.cookie);
    expect((await call("POST", "/api-keys", bearer(body.key), { name: "child" })).status).toBe(401);
    expect((await call("GET", "/api-keys", bearer(body.key))).status).toBe(401);
    expect((await call("DELETE", `/api-keys/${body.id}`, bearer(body.key))).status).toBe(401);
    expect(await db.select().from(apiKeys).where(eq(apiKeys.userId, t.id))).toHaveLength(1);
  });

  it("revoke: 204, sets revoked_at, idempotent, then the key stops working", async () => {
    const t = await loginAs();
    const { body } = await createKey(t.cookie);
    expect((await probe.request("/key-ok", { headers: bearer(body.key) })).status).toBe(200);
    const del = await call("DELETE", `/api-keys/${body.id}`, { cookie: t.cookie });
    expect(del.status).toBe(204);
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, body.id));
    expect(row!.revokedAt).toEqual(now);
    expect((await probe.request("/key-ok", { headers: bearer(body.key) })).status).toBe(401);
    const firstRevoked = row!.revokedAt;
    now = new Date(now.getTime() + 1000);
    expect((await call("DELETE", `/api-keys/${body.id}`, { cookie: t.cookie })).status).toBe(204);
    const [again] = await db.select().from(apiKeys).where(eq(apiKeys.id, body.id));
    expect(again!.revokedAt).toEqual(firstRevoked);
    const list = await j(await call("GET", "/api-keys", { cookie: t.cookie }));
    expect(list.items[0].revokedAt).toBeTruthy();
  });

  it("cannot revoke someone else's key, unknown ids or garbage ids (404)", async () => {
    const a = await loginAs();
    const b = await loginAs();
    const { body } = await createKey(a.cookie);
    expect((await call("DELETE", `/api-keys/${body.id}`, { cookie: b.cookie })).status).toBe(404);
    expect((await probe.request("/key-ok", { headers: bearer(body.key) })).status).toBe(200);
    expect((await call("DELETE", "/api-keys/00000000-0000-4000-8000-000000000000", { cookie: a.cookie })).status).toBe(404);
    expect((await call("DELETE", "/api-keys/not-a-uuid", { cookie: a.cookie })).status).toBe(404);
  });
});

describe("api key authentication middleware", () => {
  it("accepts a valid key, sets via=api_key and updates last_used_at", async () => {
    const t = await loginAs();
    const { body } = await createKey(t.cookie);
    const [before] = await db.select().from(apiKeys).where(eq(apiKeys.id, body.id));
    expect(before!.lastUsedAt).toBeNull();
    now = new Date("2026-12-17T08:30:00Z");
    const res = await probe.request("/key-ok", { headers: bearer(body.key) });
    expect(res.status).toBe(200);
    expect(await j(res)).toEqual({ via: "api_key", id: t.id });
    const [after] = await db.select().from(apiKeys).where(eq(apiKeys.id, body.id));
    expect(after!.lastUsedAt).toEqual(now);
  });

  it("rejects wrong keys, wrong prefix, malformed headers", async () => {
    const t = await loginAs();
    const { body } = await createKey(t.cookie);
    const bad = [
      `Bearer ttc_${"A".repeat(43)}`,
      `Bearer ${body.key.replace(/^ttc_/, "xyz_")}`,
      `Bearer ${body.key.slice(4)}`,
      "Bearer",
      "Bearer ",
      `Basic ${body.key}`,
      body.key,
      `Bearer ${body.key} extra`,
    ];
    for (const h of bad) {
      const res = await probe.request("/key-ok", { headers: { authorization: h } });
      expect(res.status, h).toBe(401);
    }
  });

  it("session-only routes ignore Bearer keys", async () => {
    const t = await loginAs();
    const { body } = await createKey(t.cookie);
    expect((await probe.request("/session-only", { headers: bearer(body.key) })).status).toBe(401);
    expect((await probe.request("/session-only", { headers: { cookie: t.cookie } })).status).toBe(200);
  });

  it("a key stops working when its owner is disabled", async () => {
    const t = await loginAs();
    const { body } = await createKey(t.cookie);
    await db.update(users).set({ disabled: true }).where(eq(users.id, t.id));
    expect((await probe.request("/key-ok", { headers: bearer(body.key) })).status).toBe(401);
  });

  it("a key of a student is forbidden (403) on a teacher-only route", async () => {
    const s = await seedUser(db, { role: "student" });
    const key = "ttc_" + "S".repeat(43);
    await db.insert(apiKeys).values({ userId: s.id, name: "s", prefix: key.slice(0, 12), keyHash: await sha256Hex(key) });
    expect((await probe.request("/key-ok", { headers: bearer(key) })).status).toBe(403);
  });

  it("an invalid bearer is not rescued by a valid cookie", async () => {
    const t = await loginAs();
    const res = await probe.request("/key-ok", { headers: { cookie: t.cookie, authorization: "Bearer ttc_bad" } });
    expect(res.status).toBe(401);
  });
});
