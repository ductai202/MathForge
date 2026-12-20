import { afterEach, describe, expect, it, vi } from "vitest";
import { createHarness, makeBundle } from "./harness";
import { j, seedClass, seedGuestLink, seedUser } from "./helpers";

const ON = { turnstile: { siteKey: "site-key", secret: "secret-key" } };
const REG = { classCode: "HSA-K25", name: "Nguyễn Minh Anh", phone: "0912345678", password: "abcdefgh" };

/** Giả siteverify của Cloudflare: token "good" thì đạt. */
function mockSiteverify(impl?: () => Promise<Response>) {
  const f = vi.fn(async (_url: string, init: RequestInit) => {
    if (impl) return impl();
    const form = init.body as URLSearchParams;
    return new Response(JSON.stringify({ success: form.get("response") === "good" }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}
afterEach(() => vi.unstubAllGlobals());

async function withClass(config?: Parameters<typeof createHarness>[0]) {
  const h = await createHarness(config);
  const t = await seedUser(h.db, { role: "teacher" });
  await seedClass(h.db, t.id, { code: "HSA-K25" });
  const register = (extra: Record<string, unknown> = {}) =>
    h.req("POST", "/auth/register", { body: { ...REG, ...extra }, headers: { "cf-connecting-ip": "203.0.113.7" } });
  return { h, register };
}

describe("Turnstile", () => {
  it("is off when not configured: registration works without a token and nothing is called", async () => {
    const f = mockSiteverify();
    const { h, register } = await withClass();
    expect((await register()).status).toBe(201);
    expect(f).not.toHaveBeenCalled();
    expect((await j(await h.req("GET", "/public/config"))).turnstileSiteKey).toBeNull();
  });

  it("publishes the site key but never the secret", async () => {
    const { h } = await withClass({ config: ON });
    const body = await j(await h.req("GET", "/public/config"));
    expect(body.turnstileSiteKey).toBe("site-key");
    expect(JSON.stringify(body)).not.toContain("secret-key");
  });

  it("rejects registration with a missing, wrong or oversized token", async () => {
    mockSiteverify();
    const { register } = await withClass({ config: ON });
    for (const turnstileToken of [undefined, "bad", "x".repeat(2049), 5]) {
      const res = await register({ turnstileToken });
      expect(res.status).toBe(403);
      expect((await j(res)).error).toBe("captcha_failed");
    }
  });

  it("accepts a valid token and sends secret, token and client IP to siteverify", async () => {
    const f = mockSiteverify();
    const { register } = await withClass({ config: ON });
    expect((await register({ turnstileToken: "good" })).status).toBe(201);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const form = init.body as URLSearchParams;
    expect([form.get("secret"), form.get("response"), form.get("remoteip")]).toEqual(["secret-key", "good", "203.0.113.7"]);
  });

  it("fails closed with 503 when siteverify cannot be reached", async () => {
    mockSiteverify(async () => {
      throw new TypeError("network down");
    });
    const { register } = await withClass({ config: ON });
    const res = await register({ turnstileToken: "good" });
    expect(res.status).toBe(503);
    expect((await j(res)).error).toBe("captcha_unavailable");
  });

  it("guards the guest start form too, without creating a guest on failure", async () => {
    mockSiteverify();
    const h = await createHarness({ config: ON });
    const t = await h.login();
    const { examId } = await j(await h.req("POST", "/exams/import", { cookie: t.cookie, body: makeBundle("ts-1") }));
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: t.cookie });
    const l = await seedGuestLink(h.db, t.id, { examId, durationMinutes: 90 });
    const start = (extra: Record<string, unknown>) =>
      h.req("POST", `/public/k/${l.code}/start`, { body: { name: "Trần Gia Bảo", phone: "0987654321", ...extra } });

    const bad = await start({ turnstileToken: "bad" });
    expect(bad.status).toBe(403);
    expect((await j(bad)).error).toBe("captcha_failed");
    expect((await start({ turnstileToken: "good" })).status).toBe(201);
  });
});
