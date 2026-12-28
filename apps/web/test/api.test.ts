import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { api, ApiError } from "../src/lib/api";

function stubFetch(res: Response) {
  const f = vi.fn(async () => res);
  vi.stubGlobal("fetch", f);
  return f;
}

describe("api()", () => {
  it("prefixes /api/v1 and always sends credentials: include", async () => {
    const f = stubFetch(new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    const out = await api<{ ok: number }>("/auth/me");
    expect(out).toEqual({ ok: 1 });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/me");
    expect(init.credentials).toBe("include");
  });

  it("cannot override credentials", async () => {
    const f = stubFetch(new Response("{}", { status: 200 }));
    await api("/x", { credentials: "omit" });
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].credentials).toBe("include");
  });

  it("serialises json bodies with content-type", async () => {
    const f = stubFetch(new Response("{}", { status: 200 }));
    await api("/auth/login", { method: "POST", json: { username: "a", password: "b" } });
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"username":"a","password":"b"}');
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

  it("returns undefined for 204", async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(api("/auth/logout", { method: "POST" })).resolves.toBeUndefined();
  });

  it("throws ApiError with status, code and body", async () => {
    stubFetch(new Response(JSON.stringify({ error: "has_flagged_questions", count: 3 }), { status: 409 }));
    const e = (await api("/exams/1/publish", { method: "POST" }).catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(409);
    expect(e.code).toBe("has_flagged_questions");
    expect(e.body).toEqual({ error: "has_flagged_questions", count: 3 });
  });

  it("handles non-JSON error bodies", async () => {
    stubFetch(new Response("<html>Bad gateway</html>", { status: 502 }));
    const e = (await api("/x").catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(502);
    expect(e.code).toBe("http_error");
  });

  it("handles empty error bodies", async () => {
    stubFetch(new Response("", { status: 500 }));
    const e = (await api("/x").catch((x: unknown) => x)) as ApiError;
    expect(e.status).toBe(500);
    expect(e.code).toBe("http_error");
  });

  it("body-less POST/DELETE send neither body nor content-type", async () => {
    for (const method of ["POST", "DELETE"]) {
      const f = stubFetch(new Response(null, { status: 204 }));
      await api("/x", { method });
      const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
      expect(init.body ?? null).toBeNull();
      expect(new Headers(init.headers).has("content-type")).toBe(false);
    }
  });

  it("every body-carrying mutation is JSON (json:) or an explicit PDF upload", () => {
    const root = join(__dirname, "../src");
    const files: string[] = [];
    const walk = (d: string) =>
      readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) && files.push(join(d, e.name))));
    walk(root);
    for (const f of files) {
      if (f.endsWith("lib" + sep + "api.ts")) continue;
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/[{,\s]body: (?:f|file|mode\.file)[,\s}]/g)) {
        const around = src.slice(Math.max(0, m.index! - 200), m.index! + 60);
        expect(around, `${f}: raw body needs Content-Type`).toMatch(/"Content-Type": (?:"application\/pdf"|f\.type|mime)/);
      }
    }
  });
});
