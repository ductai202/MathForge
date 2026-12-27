import { variationText, type VariationBlock } from "@ttc/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { attempts, essayReviews, teacherAiKeys, users } from "../src/db/schema";
import { blocksToText } from "../src/grading/prompt";
import { aiSecrets } from "../src/grading/secrets";
import { seedEssayExam, type EssayFx } from "./essay-fixture";
import { fakeFetch, json, type FakeCall } from "./fake-fetch";
import { createHarness, type Harness } from "./harness";
import { j } from "./helpers";

const FAKE_KEY = "sk-FAKE-not-a-real-key-000000007Q2F";
const SECRET = "test-secret-test-secret-test-secret-0123456789";
const grade = { steps: [{ points: 0.75, reason: "Đúng.", uncertain: false }, { points: 0.75, reason: "Đúng.", uncertain: false }, { points: 0.25, reason: "Thiếu dấu vectơ.", uncertain: true }], note: "Ổn." };
const claudeMsg = (over: Record<string, unknown> = {}) => ({ id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: JSON.stringify(grade) }], stop_reason: "end_turn", stop_sequence: null, stop_details: null, usage: { input_tokens: 1, output_tokens: 1 }, ...over });

/** Trả kết quả hợp lệ đúng hình dạng của nhà cung cấp theo URL. */
function validFor(url: string): Response {
  const text = JSON.stringify(grade);
  if (url.includes("api.openai.com")) return json(200, { status: "completed", model: "gpt-test", output: [{ type: "message", content: [{ type: "output_text", text }] }] });
  if (url.includes("generativelanguage")) return json(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }], modelVersion: "gemini-test" });
  return json(200, claudeMsg());
}

let h: Harness;
let fx: EssayFx;
let handler: (req: FakeCall) => Response | Promise<Response>;
let fetchLog: ReturnType<typeof fakeFetch>;

async function setup(publicOrigin: string | null = "https://ttc.example.com", keysSecret: string | null = SECRET) {
  fetchLog = fakeFetch((r) => handler(r));
  h = await createHarness({ ai: { keysSecret, publicOrigin, fetch: fetchLog, maxRetries: 0 } });
  fx = await seedEssayExam(h);
}
const put = (path: string, body: unknown, cookie = fx.t.cookie) => h.req("PUT", path, { cookie, body });
async function enable(provider: "claude" | "openai" | "gemini", model: string | null = null) {
  await put(`/teacher/ai/providers/${provider}`, { apiKey: FAKE_KEY, ...(model ? { model } : {}) });
  const r = await put("/teacher/ai", { enabled: true, provider });
  expect(r.status, await r.clone().text()).toBe(200);
}
async function submitWithEssay() {
  const cookie = fx.s.cookie;
  const a = await fx.startAttempt(cookie);
  await h.req("PUT", `/attempts/${a}/answers`, { cookie, body: { answers: [{ number: 1, response: { choice: "A" } }, { number: 2, response: { essay: "MA + MC = 2MO" } }] } });
  for (let i = 0; i < 2; i++) {
    const img = fx.jpeg(10 + i, 10);
    await h.req("PUT", `/attempts/${a}/essay-images?number=2`, { cookie, raw: img as BodyInit, type: "image/jpeg", headers: { "content-length": String(img.byteLength) } });
  }
  await h.req("POST", `/attempts/${a}/submit`, { cookie });
  return { a };
}
const run = (a: string, n = 2, cookie = fx.t.cookie) => h.req("POST", `/teacher/essays/${a}/${n}/ai`, { cookie });

beforeEach(async () => {
  handler = (r) => validFor(r.url);
  await setup();
  await enable("claude");
});

describe("AI grading run", () => {
  it("sends no student identity to any provider", async () => {
    for (const [provider, model] of [["claude", null], ["openai", "gpt-test"], ["gemini", "gemini-test"]] as const) {
      await enable(provider, model);
      fetchLog.calls.length = 0;
      const { a } = await submitWithEssay();
      const res = await run(a);
      expect(res.status, await res.clone().text()).toBe(200);
      expect(fetchLog.calls.length).toBe(1);
      const sent = JSON.stringify(fetchLog.calls);
      const [teacher] = await h.db.select().from(users).where(eq(users.id, fx.t.id));
      expect(teacher!.displayName.length).toBeGreaterThan(2);
      for (const secret of [fx.s.displayName, fx.s.username, "0912345678", "Lớp 10A9 Bí Mật", fx.s.id, fx.classId, a, fx.assignmentId, teacher!.displayName, fx.t.username, fx.t.id, fx.s2.displayName]) {
        expect(sent, `${provider}: ${secret}`).not.toContain(secret);
      }
      expect(sent).toContain("Chứng minh MA + MB + MC + MD = 4MO");
      expect(sent).toContain("MA + MC = 2MO");
      expect(sent).toContain("tối đa 0,75 điểm");
      expect(sent).toContain("Lời giải tham khảo");
      expect(sent).toMatch(/essay-images\/[0-9a-f-]{36}\/signed\?exp=\d+&sig=/);
      expect(sent).toContain(`https://ttc.example.com/api/v1/assets/${fx.imageAssetId}`);
    }
  });

  it("signed image URLs in the payload resolve without a session and expire after 15 minutes", async () => {
    const { a } = await submitWithEssay();
    await run(a);
    const m = /https:\/\/ttc\.example\.com(\/api\/v1\/essay-images\/[^"\\]+)/.exec(JSON.stringify(fetchLog.calls))!;
    const url = new URL(m[0]!);
    const path = url.pathname.replace("/api/v1", "") + url.search;
    expect((await h.req("GET", path)).status).toBe(200);
    h.clock.now = new Date(h.clock.now.getTime() + 15 * 60_000 + 61_000);
    expect((await h.req("GET", path)).status).toBe(404);
  });

  it("stores a validated suggestion but never confirms the score", async () => {
    const { a } = await submitWithEssay();
    const view = await j(await run(a));
    expect(view.ai).toMatchObject({ status: "suggested", provider: "claude", steps: [{ points: 0.75 }, { points: 0.75 }, { points: 0.25, uncertain: true }], error: null });
    expect(view.review.status).toBe("pending");
    expect((await h.db.select().from(attempts).where(eq(attempts.id, a)))[0]).toMatchObject({ status: "awaiting_review", score: null });
  });

  it("provider errors and refusals are stored and shown to the teacher", async () => {
    const { a } = await submitWithEssay();
    handler = () => json(401, { type: "error", error: { type: "authentication_error", message: `bad key ${FAKE_KEY}` } });
    const v1 = await j(await run(a));
    expect(v1.ai).toMatchObject({ status: "error", error: { code: "auth_failed" } });
    expect(JSON.stringify(v1)).not.toContain(FAKE_KEY);
    handler = () => json(200, claudeMsg({ content: [], stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: null } }));
    expect((await j(await run(a))).ai).toMatchObject({ status: "refused", error: { code: "refused", message: expect.stringContaining("AI từ chối") } });
    handler = () => json(200, claudeMsg({ content: [{ type: "text", text: JSON.stringify({ steps: [{ points: 5, reason: "x", uncertain: false }], note: "" }) }] }));
    expect((await j(await run(a))).ai).toMatchObject({ status: "error", steps: null, error: { code: "bad_output" } });
    const detail = await j(await h.req("GET", `/teacher/essays/${a}/2`, { cookie: fx.t.cookie }));
    expect(detail.ai.error.code).toBe("bad_output");
    const queue = await j(await h.req("GET", "/teacher/essays?status=pending", { cookie: fx.t.cookie }));
    expect(queue.rows[0].ai).toBe("error");
  });

  it("a thrown fetch never leaves the review stuck in running", async () => {
    const { a } = await submitWithEssay();
    handler = () => { throw new TypeError("fetch failed"); };
    expect((await j(await run(a))).ai).toMatchObject({ status: "error", error: { code: "network" } });
    handler = () => validFor("https://api.anthropic.com");
    expect((await j(await run(a))).ai.status).toBe("suggested");
  });

  it("runs only on request, with AI enabled and a key; manual grading still works without it", async () => {
    const { a } = await submitWithEssay();
    expect(fetchLog.calls).toHaveLength(0);
    await put("/teacher/ai", { enabled: false, provider: "claude" });
    expect(await j(await run(a))).toEqual({ error: "ai_disabled" });
    expect((await j(await h.req("GET", `/teacher/essays/${a}/2`, { cookie: fx.t.cookie }))).aiAvailable).toBe(false);
    expect((await put(`/teacher/essays/${a}/2`, { steps: [0.75, 0.75, 0.5] })).status).toBe(200);
    await put("/teacher/ai", { enabled: true, provider: "claude" });
    expect((await j(await h.req("GET", `/teacher/essays/${a}/2`, { cookie: fx.t.cookie }))).aiAvailable).toBe(true);
    expect(await j(await run(a))).toEqual({ error: "already_confirmed" });
    expect(fetchLog.calls).toHaveLength(0);
  });

  it("refuses other teachers, a running job, and missing public https origin", async () => {
    const { a } = await submitWithEssay();
    expect((await run(a, 2, fx.t2.cookie)).status).toBe(404);
    expect((await run("00000000-0000-4000-8000-000000000000")).status).toBe(404);
    await h.db.update(essayReviews).set({ aiStatus: "running", aiRequestedAt: h.clock.now }).where(eq(essayReviews.attemptId, a));
    const res = await run(a);
    expect([res.status, await j(res)]).toEqual([409, { error: "ai_running" }]);
    expect(fetchLog.calls).toHaveLength(0);
    h.clock.now = new Date(h.clock.now.getTime() + 3 * 60_000);
    expect((await run(a)).status).toBe(200);
    expect(fetchLog.calls).toHaveLength(1);

    await setup(null);
    await enable("claude");
    const s = await submitWithEssay();
    expect((await j(await run(s.a))).ai).toMatchObject({ status: "error", error: { code: "image_url_not_public" } });
    expect(fetchLog.calls).toHaveLength(0);

    await setup("https://ttc.example.com", null);
    const s2 = await submitWithEssay();
    expect(await j(await run(s2.a))).toEqual({ error: "ai_not_configured" });
  });

  it("a key that no longer decrypts is reported as key_unreadable", async () => {
    const { a } = await submitWithEssay();
    const other = aiSecrets("another-secret-another-secret-another-secret-99")!;
    await h.db.update(teacherAiKeys).set({ keyEnc: await other.encryptKey(FAKE_KEY, `${fx.t.id}:claude`) }).where(eq(teacherAiKeys.teacherId, fx.t.id));
    expect((await j(await run(a))).ai).toMatchObject({ status: "error", error: { code: "key_unreadable" } });
    expect(fetchLog.calls).toHaveLength(0);
  });

  it("a late result cannot overwrite a review the teacher confirmed meanwhile", async () => {
    const { a } = await submitWithEssay();
    handler = async (r) => {
      expect((await put(`/teacher/essays/${a}/2`, { steps: [0.5, 0.5, 0.5], comment: "chấm tay" })).status).toBe(200);
      return validFor(r.url);
    };
    const view = await j(await run(a));
    expect(view.review).toMatchObject({ status: "confirmed", points: 1.5, comment: "chấm tay" });
    expect(view.ai.steps).toBeNull();
    expect(view.ai.status).not.toBe("suggested");
    const [row] = await h.db.select().from(essayReviews).where(eq(essayReviews.attemptId, a));
    expect([row!.aiSteps, row!.points]).toEqual([null, 1.5]);
  });

  it("treats a run as still running for longer than the provider timeout, then takes over", async () => {
    const { a } = await submitWithEssay();
    await h.db.update(essayReviews).set({ aiStatus: "running", aiRequestedAt: h.clock.now }).where(eq(essayReviews.attemptId, a));
    h.clock.now = new Date(h.clock.now.getTime() + 100_000); // > 90 s timeout, still inside timeout + margin
    expect((await run(a)).status).toBe(409);
    h.clock.now = new Date(h.clock.now.getTime() + 30_000);
    expect((await run(a)).status).toBe(200);
  });

  it("stored error messages carry no key echo and no signed image URL", async () => {
    const { a } = await submitWithEssay();
    handler = () => json(400, { type: "error", error: { type: "invalid_request_error", message: `Cannot fetch https://ttc.example.com/api/v1/essay-images/0b1d2c3e-0000-4000-8000-000000000000/signed?exp=1&sig=SECRETSIG for key sk-ant-api03-ZZZZZZZZZZZZ ending ...7Q2F` } });
    const v = await j(await run(a));
    expect(v.ai).toMatchObject({ status: "error", error: { code: "bad_request" } });
    const text = JSON.stringify(v);
    for (const leak of ["SECRETSIG", "essay-images/0b1d", "sk-ant-api03", "7Q2F", FAKE_KEY]) expect(text).not.toContain(leak);
    const [row] = await h.db.select().from(essayReviews).where(eq(essayReviews.attemptId, a));
    expect(`${row!.aiErrorMessage}`).not.toContain("SECRETSIG");
  });

  it("formats variation blocks as text in blocksToText", () => {
    const cubic: VariationBlock = {
      type: "variation",
      points: [
        { x: "$-\\infty$", f: { text: "$-\\infty$", at: "low" } },
        { x: "$0$", d: "0", f: { text: "$0$", at: "high" } },
        { x: "$2$", d: "0", f: { text: "$-4$", at: "low" } },
        { x: "$+\\infty$", f: { text: "$+\\infty$", at: "high" } },
      ],
      signs: ["+", "-", "+"],
    };
    expect(blocksToText([cubic], null).text).toBe(variationText(cubic));
  });
});
