import { describe, expect, it } from "vitest";
import { AI_GRADE_JSON_SCHEMA } from "@ttc/core";
import { PROVIDERS } from "../src/grading/providers";
import { redact } from "../src/grading/providers/types";
import { fakeFetch, json } from "./fake-fetch";

const KEY = "sk-FAKE-not-a-real-key-000000007Q2F";
const input = { system: "Bạn là trợ lý chấm bài.", text: "ĐỀ BÀI: ...", questionImageUrls: ["https://ttc.example.com/api/v1/assets/q1"], answerImageUrls: ["https://ttc.example.com/api/v1/essay-images/i1/signed?exp=1&sig=s"], maxes: [0.75, 0.75, 0.5] };
const grade = { steps: [{ points: 0.75, reason: "Đúng.", uncertain: false }, { points: 0.75, reason: "Đúng.", uncertain: false }, { points: 0.25, reason: "Thiếu dấu vectơ.", uncertain: true }], note: "Ổn." };
const cfg = (fetch: typeof globalThis.fetch, model: string) => ({ apiKey: KEY, model, fetch, maxRetries: 0, timeoutMs: 5000 });
const claudeMsg = (over: Record<string, unknown> = {}) => ({ id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: JSON.stringify(grade) }], stop_reason: "end_turn", stop_sequence: null, stop_details: null, usage: { input_tokens: 1, output_tokens: 1 }, ...over });

describe("claude", () => {
  it("sends URL images, structured output and default fallbacks with the beta header", async () => {
    const f = fakeFetch(() => json(200, claudeMsg()));
    const r = await PROVIDERS.claude.grade(input, cfg(f, "claude-opus-5-5"));
    expect(r).toEqual({ ok: true, output: grade, model: "claude-opus-5-5" });
    const call = f.calls[0]!;
    expect(call.url).toMatch(/\/v1\/messages(\?beta=true)?$/);
    // SDK 1.x sends the API key as a bearer token.
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(call.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    const body = JSON.parse(call.body);
    expect(body).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", output_config: { format: { type: "json_schema", schema: AI_GRADE_JSON_SCHEMA } } });
    expect(body.thinking).toBeUndefined();
    expect(body.messages[0].content[0]).toEqual({ type: "image", source: { type: "url", url: input.questionImageUrls[0] } });
    expect(body.messages[0].content.at(-1)).toEqual({ type: "image", source: { type: "url", url: input.answerImageUrls[0] } });
  });
  it("does not send fallbacks for models outside the supported list", async () => {
    const f = fakeFetch(() => json(200, claudeMsg({ model: "claude-haiku-5-5" })));
    await PROVIDERS.claude.grade(input, cfg(f, "claude-haiku-5-5"));
    expect(JSON.parse(f.calls[0]!.body).fallbacks).toBeUndefined();
  });
  it("surfaces refusals, truncation, invalid output, auth and rate limits; never echoes the key", async () => {
    const run = async (res: Response) => PROVIDERS.claude.grade(input, cfg(fakeFetch(() => res), "claude-opus-5-5"));
    expect(await run(json(200, claudeMsg({ content: [], stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber", explanation: null } })))).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await run(json(200, claudeMsg({ stop_reason: "max_tokens" })))).toMatchObject({ ok: false, error: { code: "bad_output" } });
    expect(await run(json(200, claudeMsg({ content: [{ type: "text", text: "{not json" }] })))).toMatchObject({ ok: false, error: { code: "bad_output" } });
    expect(await run(json(200, claudeMsg({ content: [{ type: "text", text: JSON.stringify({ ...grade, steps: grade.steps.slice(0, 2) }) }] })))).toMatchObject({ ok: false, error: { code: "bad_output" } });
    const auth = await run(json(401, { type: "error", error: { type: "authentication_error", message: `invalid x-api-key ${KEY}` } }));
    expect(auth).toMatchObject({ ok: false, error: { code: "auth_failed" } });
    expect(JSON.stringify(auth)).not.toContain(KEY);
    expect(await run(json(429, { type: "error", error: { type: "rate_limit_error", message: "slow down" } }))).toMatchObject({ ok: false, error: { code: "rate_limited" } });
    expect(await run(json(529, { type: "error", error: { type: "overloaded_error", message: "overloaded" } }))).toMatchObject({ ok: false, error: { code: "provider_error" } });
  });
  it("network failure is reported, not thrown", async () => {
    const f = fakeFetch(() => { throw new TypeError("fetch failed"); });
    expect(await PROVIDERS.claude.grade(input, cfg(f, "claude-opus-5-5"))).toMatchObject({ ok: false, error: { code: "network" } });
  });
  it("ping retrieves the model", async () => {
    const f = fakeFetch(() => json(200, { id: "claude-opus-5-5", type: "model", display_name: "Claude Opus 5.5", created_at: "2026-01-01T00:00:00Z" }));
    expect(await PROVIDERS.claude.ping(cfg(f, "claude-opus-5-5"))).toEqual({ ok: true });
    expect(f.calls[0]!.url).toMatch(/\/v1\/models\/claude-opus-5-5$/);
  });
});

describe("openai", () => {
  const ok = (text: string) => json(200, { id: "resp_1", status: "completed", model: "gpt-test", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] });
  it("posts a Responses request with json_schema and input_image URLs", async () => {
    const f = fakeFetch(() => ok(JSON.stringify(grade)));
    expect(await PROVIDERS.openai.grade(input, cfg(f, "gpt-test"))).toEqual({ ok: true, output: grade, model: "gpt-test" });
    const call = f.calls[0]!;
    expect([call.method, call.url, call.headers.authorization]).toEqual(["POST", "https://api.openai.com/v1/responses", `Bearer ${KEY}`]);
    const body = JSON.parse(call.body);
    expect(body.text.format).toEqual({ type: "json_schema", name: "essay_grade", schema: AI_GRADE_JSON_SCHEMA, strict: true });
    expect(body.input[0].content).toContainEqual({ type: "input_image", image_url: input.answerImageUrls[0], detail: "high" });
    expect(body.store).toBe(false);
  });
  it("maps refusal, incomplete and HTTP errors", async () => {
    const run = async (res: Response) => PROVIDERS.openai.grade(input, cfg(fakeFetch(() => res), "gpt-test"));
    expect(await run(json(200, { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't help" }] }] }))).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await run(json(200, { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] }))).toMatchObject({ ok: false, error: { code: "bad_output" } });
    expect(await run(json(401, { error: { message: "Incorrect API key provided" } }))).toMatchObject({ ok: false, error: { code: "auth_failed" } });
    expect(await run(json(400, { error: { message: "Error while downloading https://…" } }))).toMatchObject({ ok: false, error: { code: "bad_request" } });
  });
});

describe("gemini", () => {
  it("uses the question image mime when known, else guesses from the URL extension", async () => {
    const f = fakeFetch(() => json(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(grade) }] } }] }));
    await PROVIDERS.gemini.grade({ ...input, questionImageUrls: ["https://x.example.com/a", "https://x.example.com/b.jpg?v=1"], questionImageMimes: ["image/webp", ""] }, cfg(f, "gemini-test"));
    const parts = JSON.parse(f.calls[0]!.body).contents[0].parts;
    expect(parts[0].fileData.mimeType).toBe("image/webp");
    expect(parts[1].fileData.mimeType).toBe("image/jpeg");
  });
  const ok = (text: string) => json(200, { candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }], modelVersion: "gemini-test" });
  it("posts generateContent with the key in a header and file_data URLs", async () => {
    const f = fakeFetch(() => ok(JSON.stringify(grade)));
    expect(await PROVIDERS.gemini.grade(input, cfg(f, "models/gemini-test"))).toMatchObject({ ok: true, output: grade });
    const call = f.calls[0]!;
    expect(call.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
    expect(call.url).not.toContain(KEY);
    expect(call.headers["x-goog-api-key"]).toBe(KEY);
    const body = JSON.parse(call.body);
    expect(body.generationConfig.responseFormat.text).toEqual({ mimeType: "APPLICATION_JSON", schema: AI_GRADE_JSON_SCHEMA });
    expect(body.contents[0].parts).toContainEqual({ fileData: { mimeType: "image/jpeg", fileUri: input.answerImageUrls[0] } });
    expect(JSON.stringify(body)).not.toContain("file_data");
  });
  it("maps blocked prompts, safety stops, max tokens and errors", async () => {
    const run = async (res: Response) => PROVIDERS.gemini.grade(input, cfg(fakeFetch(() => res), "gemini-test"));
    expect(await run(json(200, { promptFeedback: { blockReason: "SAFETY" } }))).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await run(json(200, { candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] }))).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await run(json(200, { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{" }] } }] }))).toMatchObject({ ok: false, error: { code: "bad_output" } });
    expect(await run(json(403, { error: { code: 403, message: "API key not valid", status: "PERMISSION_DENIED" } }))).toMatchObject({ ok: false, error: { code: "auth_failed" } });
  });
});

describe("redact", () => {
  it("masks key echoes, partial keys and signed image URLs", () => {
    const key = "sk-FAKE-not-a-real-key-000000007Q2F";
    const text = `bad ${key}; prefix sk-FAKE-no; tail …7Q2F; other sk-ant-api03-ABCDEFGH; AIzaSyA1B2C3D4E5F6G7H8; Bearer abcdef123456; https://ttc.example.com/api/v1/essay-images/x/signed?exp=1&sig=zz done`;
    const out = redact(text, key);
    for (const leak of [key, "sk-FAKE", "7Q2F", "sk-ant", "AIzaSy", "abcdef123456", "sig=zz"]) expect(out, leak).not.toContain(leak);
    expect(out).toContain("done");
    expect(redact("plain text", key)).toBe("plain text");
  });
});
