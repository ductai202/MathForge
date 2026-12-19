import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { apiKeys, classes, exams, users } from "../src/db/schema";
import { isInvalidInputError, stripInvisible } from "../src/util";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedUser } from "./helpers";

let h: Harness;
let teacher: Awaited<ReturnType<Harness["login"]>>;
beforeAll(async () => {
  h = await createHarness();
  teacher = await h.login();
});

const bad = { username: "x", password: "y" };
let ipN = 0;
/** Mỗi lần gọi một IP khác nhau, để các lần đăng nhập sai không dồn vào cùng bộ đếm. */
const fresh = () => ({ "cf-connecting-ip": `10.9.0.${++ipN}` });

describe("M2: CSRF (Origin / Sec-Fetch-Site / Content-Type)", () => {
  it("cross-site Sec-Fetch-Site on a mutating request -> 403 forbidden_origin", async () => {
    const r = await h.req("POST", "/auth/login", { body: bad, headers: { "sec-fetch-site": "cross-site" } });
    expect([r.status, await j(r)]).toEqual([403, { error: "forbidden_origin" }]);
  });
  it("same-origin / same-site-none / absent Sec-Fetch-Site are fine", async () => {
    for (const v of ["same-origin", "none", undefined]) {
      const r = await h.req("POST", "/auth/login", { body: bad, headers: { ...fresh(), ...(v ? { "sec-fetch-site": v } : {}) } });
      expect(r.status).toBe(401);
    }
  });
  it("Origin with another host -> 403; same host (any scheme/port as in Host) -> allowed", async () => {
    const evil = await h.req("POST", "/auth/login", { body: bad, headers: { origin: "https://evil.example" } });
    expect(evil.status).toBe(403);
    const sub = await h.req("POST", "/auth/login", { body: bad, headers: { origin: "https://localhost.evil.example" } });
    expect(sub.status).toBe(403);
    const nul = await h.req("POST", "/auth/login", { body: bad, headers: { origin: "null" } });
    expect(nul.status).toBe(403);
    const ok = await h.req("POST", "/auth/login", { body: bad, headers: { origin: "http://localhost" } });
    expect(ok.status).toBe(401);
    const withHost = await h.req("POST", "/auth/login", {
      body: bad,
      headers: { origin: "https://ttc.example.com", host: "ttc.example.com" },
    });
    expect(withHost.status).toBe(401);
  });
  it("GET / HEAD are never blocked by the origin check", async () => {
    const r = await h.req("GET", "/format/schema", { headers: { "sec-fetch-site": "cross-site", origin: "https://evil.example" } });
    expect(r.status).toBe(200);
  });
  it("text/plain (or form) body on a JSON route -> 415 and the body is NOT parsed", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "text/plain;charset=UTF-8"]) {
      const r = await h.req("POST", "/auth/login", { raw: JSON.stringify(bad), type });
      expect([r.status, await j(r)]).toEqual([415, { error: "unsupported_media_type" }]);
    }
    const none = await h.req("POST", "/auth/login", { raw: JSON.stringify(bad) });
    expect(none.status).toBe(415);
  });
  it("application/json (with charset) is accepted; body-less POST needs no content-type", async () => {
    const r = await h.req("POST", "/auth/login", { raw: JSON.stringify({ username: "charset-user", password: "y" }), type: "application/json; charset=utf-8", headers: fresh() });
    expect(r.status).toBe(401);
    expect((await h.req("POST", "/auth/logout")).status).toBe(204);
  });
  it("C1: body-less POST sent like a real client (content-length: 0, empty body) is NOT 415", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const paths = [
      `/me/assignments/${id}/attempts`,
      `/attempts/${id}/submit`,
      `/exams/${id}/publish`,
      `/exams/${id}/unpublish`,
      `/guest-links/${id}/lock`,
      `/classes/${id}/approve-all`,
      `/classes/${id}/members/${id}/approve`,
      `/students/${id}/reset-password`,
      "/public/k/ABCDEFGH/submit",
    ];
    for (const path of paths) {
      const r = await h.app.request(`http://localhost/api/v1${path}`, {
        method: "POST",
        headers: { origin: "http://localhost", host: "localhost", "content-length": "0", cookie: teacher.cookie, ...fresh() },
        body: "",
      });
      expect([path, r.status === 415]).toEqual([path, false]);
    }
    const logout = await h.app.request("http://localhost/api/v1/auth/logout", {
      method: "POST",
      headers: { origin: "http://localhost", host: "localhost", "content-length": "0" },
      body: "",
    });
    expect(logout.status).toBe(204);
  });
  it("C1: a non-empty text/plain body is still 415, and cross-origin is still 403", async () => {
    const r = await h.app.request("http://localhost/api/v1/auth/logout", {
      method: "POST",
      headers: { origin: "http://localhost", host: "localhost", "content-type": "text/plain", "content-length": "2" },
      body: "{}",
    });
    expect(r.status).toBe(415);
    const x = await h.app.request("http://localhost/api/v1/auth/logout", {
      method: "POST",
      headers: { origin: "https://evil.example", host: "localhost", "content-length": "0" },
      body: "",
    });
    expect(x.status).toBe(403);
  });
  it("binary upload routes keep their own content types", async () => {
    const up = await h.upload({ cookie: teacher.cookie }, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 77]));
    expect(up.res.status).toBe(201);
  });
});

describe("I-4: body size limit", () => {
  it("default 256 KB -> 413 payload_too_large on public JSON routes", async () => {
    const big = { username: "a".repeat(300 * 1024), password: "y" };
    const r = await h.req("POST", "/auth/login", { body: big });
    expect([r.status, await j(r)]).toEqual([413, { error: "payload_too_large" }]);
    const g = await h.req("POST", "/public/k/abcd/start", { body: { name: "a".repeat(300 * 1024) } });
    expect(g.status).toBe(413);
  });
  it("just under the default limit is still processed", async () => {
    const r = await h.req("POST", "/auth/login", { body: { username: "a".repeat(200 * 1024), password: "y" }, headers: fresh() });
    expect(r.status).toBe(401);
  });
  it("exam import allows up to 10 MB and rejects more", async () => {
    const bundle = makeBundle("big-import", undefined, { description: "d".repeat(400 * 1024) });
    const ok = await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: bundle });
    expect(ok.status).toBe(201);
    const huge = makeBundle("huge-import", undefined, { description: "d".repeat(10 * 1024 * 1024 + 10) });
    const no = await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: huge });
    expect([no.status, await j(no)]).toEqual([413, { error: "payload_too_large" }]);
  });
  it("asset upload is exempt from the JSON limit (streams, own 15 MB cap)", async () => {
    const png = new Uint8Array(400 * 1024);
    png.set([0x89, 0x50, 0x4e, 0x47, 9, 9, 9], 0);
    const r = await h.upload({ cookie: teacher.cookie }, png);
    expect(r.res.status).toBe(201);
  });
});

describe("I-5: NUL bytes, out-of-range numbers and dates -> 4xx, never 500", () => {
  it("NUL in JSON strings -> 400 (login / register), also nested", async () => {
    const a = await h.req("POST", "/auth/login", { body: { username: "a\u0000b", password: "pw" } });
    expect([a.status, (await j(a)).error]).toEqual([400, "invalid_body"]);
    const b = await h.req("POST", "/auth/register", {
      body: { name: "A\u0000", phone: "0911000111", classCode: "X", password: "password1" },
    });
    expect(b.status).toBe(400);
    const c = await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: { x: { y: ["\u0000"] } } });
    expect(c.status).toBe(400);
  });
  it("NUL in path or query -> 400 invalid_input", async () => {
    const a = await h.req("GET", "/public/classes/%00");
    expect([a.status, await j(a)]).toEqual([400, { error: "invalid_input" }]);
    for (const p of ["/exams?q=%00", "/bank/questions?q=a%00b", "/teacher/guests?q=%00"]) {
      const r = await h.req("GET", p, { cookie: teacher.cookie });
      expect([p, r.status]).toEqual([p, 400]);
    }
  });
  it("question number above 100000 -> 404 (was 500)", async () => {
    const imp = await j(await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: makeBundle("num-clamp") }));
    const r = await h.req("PATCH", `/exams/${imp.examId}/questions/99999999999`, { cookie: teacher.cookie, body: { tags: ["a"] } });
    expect(r.status).toBe(404);
  });
  it("assignment dates must be within 2000..2100", async () => {
    const imp = await j(await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: makeBundle("date-range") }));
    await h.req("POST", `/exams/${imp.examId}/publish?force=true`, { cookie: teacher.cookie });
    const cls = await seedClass(h.db, teacher.id, { code: "DATE1" });
    const base = { examId: imp.examId, mode: "test", targets: { classIds: [cls.id] } };
    for (const [k, v] of [
      ["opensAt", "+275760-09-13T00:00:00Z"],
      ["opensAt", "-271821-04-20T00:00:00Z"],
      ["opensAt", "1999-12-31T00:00:00Z"],
      ["dueAt", "2101-01-01T00:00:00Z"],
    ] as const) {
      const r = await h.req("POST", "/assignments", { cookie: teacher.cookie, body: { ...base, [k]: v } });
      expect([k, v, r.status]).toEqual([k, v, 400]);
    }
    const ok = await h.req("POST", "/assignments", {
      cookie: teacher.cookie,
      body: { ...base, opensAt: "2026-12-16T10:00:00Z", dueAt: "2026-12-20T10:00:00Z" },
    });
    expect(ok.status).toBe(201);
    const a = (await j(ok)).id;
    const p = await h.req("PATCH", `/assignments/${a}`, { cookie: teacher.cookie, body: { dueAt: "+275760-09-13T00:00:00Z" } });
    expect(p.status).toBe(400);
  });
  it("isInvalidInputError recognises PG data-exception SQLSTATEs (also through cause)", () => {
    for (const code of ["22021", "22P02", "22003", "22007", "22008", "22001"]) {
      expect(isInvalidInputError({ code })).toBe(true);
      expect(isInvalidInputError(Object.assign(new Error("x"), { cause: { code } }))).toBe(true);
    }
    for (const code of ["23505", "40P01", "42P01", undefined]) expect(isInvalidInputError({ code })).toBe(false);
    expect(isInvalidInputError(new Error("boom"))).toBe(false);
  });
});

describe("M7: question videoUrl must be https", () => {
  const withVideo = (code: string, videoUrl: unknown) => {
    const b = makeBundle(code);
    (b.questions[2] as Record<string, unknown>).videoUrl = videoUrl;
    return b;
  };
  it("import rejects javascript:, data:, http:, relative and empty values; accepts https on any host", async () => {
    let i = 0;
    for (const v of ["javascript:alert(1)", "data:text/html,x", "http://example.com/v", "//example.com/v", "/v", "", "ftp://x.y/z"]) {
      const r = await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: withVideo(`vid-bad-${i++}`, v) });
      expect([v, r.status, (await j(r)).error]).toEqual([v, 400, "invalid_bundle"]);
    }
    const ok = await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: withVideo("vid-ok", "https://example.com/watch?v=1") });
    expect(ok.status).toBe(201);
    const nul = await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: withVideo("vid-null", null) });
    expect(nul.status).toBe(201);
  });
  it("PATCH question rejects a non-https videoUrl", async () => {
    const imp = await j(await h.req("POST", "/exams/import", { cookie: teacher.cookie, body: makeBundle("vid-patch") }));
    const bad = await h.req("PATCH", `/exams/${imp.examId}/questions/3`, { cookie: teacher.cookie, body: { videoUrl: "javascript:alert(1)" } });
    expect([bad.status, (await j(bad)).error]).toEqual([400, "invalid_question"]);
    const ok = await h.req("PATCH", `/exams/${imp.examId}/questions/3`, { cookie: teacher.cookie, body: { videoUrl: "https://vimeo.com/1" } });
    expect(ok.status).toBe(200);
  });
});

describe("M8: invisible / bidi / control characters are stripped from person-entered names", () => {
  it("stripInvisible removes bidi, zero-width, controls; keeps Vietnamese and normalises to NFC", () => {
    expect(stripInvisible("  Nguyễn‮A​B\u0007 ")).toBe("NguyễnAB");
    expect(stripInvisible("ệ")).toBe("ệ");
    expect(stripInvisible("a⁦b⁩﻿c")).toBe("abc");
  });
  it("register, class create, API key, exam title, roster student", async () => {
    const t = await seedUser(h.db, { username: "t-m8" });
    const tc = await h.loginWith(t.username, t.password);
    const cls = await h.req("POST", "/classes", { cookie: tc, body: { name: "L‮op​ 12", code: "M8-1" } });
    expect(cls.status).toBe(201);
    const cid = (await j(cls)).id;
    expect((await h.db.select().from(classes).where(eq(classes.id, cid)))[0]!.name).toBe("Lop 12");

    const reg = await h.req("POST", "/auth/register", {
      body: { name: "Nguyễn‮A​", phone: "0911222333", classCode: "M8-1", password: "password1", school: "THPT‮ X", grade: "1​2" },
    });
    expect(reg.status).toBe(201);
    const [s] = await h.db.select().from(users).where(eq(users.phone, "0911222333"));
    expect([s!.displayName, s!.school, s!.grade]).toEqual(["NguyễnA", "THPT X", "12"]);

    const st = await h.req("POST", `/classes/${cid}/students`, { cookie: tc, body: { name: "Trần⁦ B‏", phone: "0911222444" } });
    expect(st.status).toBe(201);
    const [s2] = await h.db.select().from(users).where(eq(users.phone, "0911222444"));
    expect(s2!.displayName).toBe("Trần B");

    const key = await h.req("POST", "/api-keys", { cookie: tc, body: { name: "m‮y​key" } });
    expect(key.status).toBe(201);
    const [k] = await h.db.select().from(apiKeys).where(eq(apiKeys.userId, t.id));
    expect(k!.name).toBe("mykey");

    const imp = await j(await h.req("POST", "/exams/import", { cookie: tc, body: makeBundle("m8-title", undefined, { title: "‮Đề​ M8" }) }));
    expect((await h.db.select().from(exams).where(eq(exams.id, imp.examId)))[0]!.title).toBe("Đề M8");
    const patch = await h.req("PATCH", `/exams/${imp.examId}`, { cookie: tc, body: { title: "Đề‏ 2‮" } });
    expect((await j(patch)).exam.title).toBe("Đề 2");
    const empty = await h.req("PATCH", `/exams/${imp.examId}`, { cookie: tc, body: { title: "​‮ " } });
    expect(empty.status).toBe(400);
  });
});

describe("M4: security headers", () => {
  it("API responses carry nosniff, referrer-policy, frame protections", async () => {
    for (const r of [await h.req("GET", "/format/schema"), await h.req("GET", "/nope"), await h.req("POST", "/auth/login", { body: bad })]) {
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(r.headers.get("x-frame-options")).toBe("DENY");
      expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    }
  });
  it("apps/web/public/_headers sets the same four headers for the SPA, with no script/style CSP", () => {
    const f = readFileSync(fileURLToPath(new URL("../../web/public/_headers", import.meta.url)), "utf8");
    expect(f).toMatch(/^\/\*\s*$/m);
    expect(f).toMatch(/X-Content-Type-Options:\s*nosniff/);
    expect(f).toMatch(/Referrer-Policy:\s*strict-origin-when-cross-origin/);
    expect(f).toMatch(/X-Frame-Options:\s*DENY/);
    expect(f).toMatch(/Content-Security-Policy:\s*frame-ancestors 'none'\s*$/m);
    expect(f).not.toMatch(/script-src|style-src|default-src/);
  });
});
