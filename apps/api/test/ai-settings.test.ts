import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { teacherAiKeys } from "../src/db/schema";
import { aiSecrets } from "../src/grading/secrets";
import { createHarness, type Harness } from "./harness";
import { fakeFetch, json } from "./fake-fetch";
import { j } from "./helpers";

const KEY = "sk-FAKE-not-a-real-key-000000007Q2F";
const SECRET = "test-secret-test-secret-test-secret-0123456789";
let h: Harness;
let t: Awaited<ReturnType<Harness["login"]>>;
let handler: (url: string) => Response;
let f: ReturnType<typeof fakeFetch>;

beforeEach(async () => {
  handler = () => json(200, { id: "claude-opus-5-5", type: "model", display_name: "x", created_at: "2026-01-01T00:00:00Z" });
  f = fakeFetch((r) => handler(r.url));
  h = await createHarness({ ai: { keysSecret: SECRET, publicOrigin: "https://ttc.example.com", fetch: f, maxRetries: 0 } });
  t = await h.login({ role: "teacher" });
});

describe("AI settings", () => {
  it("stores the key encrypted and only ever returns the last 4 characters", async () => {
    const res = await h.req("PUT", "/teacher/ai/providers/claude", { cookie: t.cookie, body: { apiKey: KEY } });
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text).providers[0]).toEqual({ provider: "claude", hasKey: true, last4: "7Q2F", model: "claude-opus-5-5" });
    const [row] = await h.db.select().from(teacherAiKeys);
    expect(row!.keyEnc).not.toContain(KEY);
    expect(row!.keyEnc).not.toContain("7Q2F");
    expect(await (await h.req("GET", "/teacher/ai", { cookie: t.cookie })).text()).not.toContain(KEY);
  });

  it("needs a key and a model before enabling; disabling or deleting the active key turns AI off", async () => {
    expect(await j(await h.req("PUT", "/teacher/ai", { cookie: t.cookie, body: { enabled: true, provider: "claude" } }))).toEqual({ error: "no_key" });
    await h.req("PUT", "/teacher/ai/providers/openai", { cookie: t.cookie, body: { apiKey: KEY } });
    expect(await j(await h.req("PUT", "/teacher/ai", { cookie: t.cookie, body: { enabled: true, provider: "openai" } }))).toEqual({ error: "model_required" });
    await h.req("PUT", "/teacher/ai/providers/openai", { cookie: t.cookie, body: { model: "gpt-test" } });
    expect((await j(await h.req("PUT", "/teacher/ai", { cookie: t.cookie, body: { enabled: true, provider: "openai" } }))).enabled).toBe(true);
    expect((await j(await h.req("DELETE", "/teacher/ai/providers/openai/key", { cookie: t.cookie }))).enabled).toBe(false);
    const after = await j(await h.req("GET", "/teacher/ai", { cookie: t.cookie }));
    expect(after.providers.find((p: { provider: string }) => p.provider === "openai")).toMatchObject({ hasKey: false, last4: null, model: "gpt-test" });
  });

  it("validates input and isolates teachers", async () => {
    const put = (body: unknown, p = "claude") => h.req("PUT", `/teacher/ai/providers/${p}`, { cookie: t.cookie, body });
    expect((await put({ apiKey: "short" })).status).toBe(400);
    expect((await put({ apiKey: "has a space in the key 0123456789" })).status).toBe(400);
    expect((await put({ apiKey: "x".repeat(301) })).status).toBe(400);
    expect((await put({ model: "bad model" })).status).toBe(400);
    expect((await put({ model: 5 })).status).toBe(400);
    expect((await put({ apiKey: KEY }, "mistral")).status).toBe(404);
    expect((await h.req("DELETE", "/teacher/ai/providers/mistral/key", { cookie: t.cookie })).status).toBe(404);
    expect((await h.req("PUT", "/teacher/ai", { cookie: t.cookie, body: { enabled: true, provider: "mistral" } })).status).toBe(400);
    const s = await h.login({ role: "student" });
    expect((await h.req("GET", "/teacher/ai", { cookie: s.cookie })).status).toBe(403);
    expect((await h.req("GET", "/teacher/ai")).status).toBe(401);
    await put({ apiKey: KEY });
    const t2 = await h.login({ role: "teacher" });
    const v = await j(await h.req("GET", "/teacher/ai", { cookie: t2.cookie }));
    expect(v.providers.every((p: { hasKey: boolean }) => p.hasKey === false)).toBe(true);
  });

  it("without AI_KEYS_SECRET: settings say not configured and keys cannot be saved", async () => {
    const bare = await createHarness();
    const tt = await bare.login({ role: "teacher" });
    expect((await j(await bare.req("GET", "/teacher/ai", { cookie: tt.cookie }))).configured).toBe(false);
    const res = await bare.req("PUT", "/teacher/ai/providers/claude", { cookie: tt.cookie, body: { apiKey: KEY } });
    expect(res.status).toBe(503);
    expect(await j(res)).toEqual({ error: "ai_not_configured" });
  });

  it("test connection uses the stored key and reports provider errors", async () => {
    const post = () => h.req("POST", "/teacher/ai/providers/claude/test", { cookie: t.cookie });
    expect((await post()).status).toBe(409);
    await h.req("PUT", "/teacher/ai/providers/claude", { cookie: t.cookie, body: { apiKey: KEY } });
    expect(await j(await post())).toEqual({ ok: true });
    expect(f.calls.at(-1)!.url).toMatch(/\/v1\/models\/claude-opus-5-5$/);
    expect(f.calls.at(-1)!.headers.authorization).toBe(`Bearer ${KEY}`);
    handler = () => json(401, { type: "error", error: { type: "authentication_error", message: `invalid ${KEY}` } });
    const bad = await j(await post());
    expect(bad).toMatchObject({ ok: false, error: { code: "auth_failed", message: expect.stringContaining("Key không hợp lệ") } });
    expect(JSON.stringify(bad)).not.toContain(KEY);
    const other = aiSecrets("another-secret-another-secret-another-secret-99")!;
    await h.db.update(teacherAiKeys).set({ keyEnc: await other.encryptKey(KEY, `${t.id}:claude`) }).where(eq(teacherAiKeys.teacherId, t.id));
    expect(await j(await post())).toMatchObject({ ok: false, error: { code: "key_unreadable" } });
  });
});
