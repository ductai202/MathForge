import { DEFAULT_CTA } from "@ttc/core";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { assets, classMembers, users } from "../src/db/schema";
import { createHarness, fakePng, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedGuestLink } from "./helpers";

let h: Harness;
let A: Awaited<ReturnType<Harness["login"]>>;
let B: Awaited<ReturnType<Harness["login"]>>;
const ZALO = "https://zalo.me/site";

const input = (o: Record<string, unknown> = {}) => ({
  displayName: "Thầy Long TTC",
  cta: { title: "", body: "", zaloUrl: "", facebookUrl: "" },
  defaults: { shuffle: true, revealAfterDue: true, autoApprove: false },
  ...o,
});
const put = (cookie: string, body: unknown) => h.req("PUT", "/teacher/settings", { cookie, body });
const get = async (cookie: string) => j(await h.req("GET", "/teacher/settings", { cookie }));

beforeAll(async () => {
  h = await createHarness({ config: { zaloUrl: ZALO } });
  A = await h.login({ username: "thaylong" });
  B = await h.login();
});

describe("teacher settings", () => {
  it("GET without a row returns defaults", async () => {
    const s = await get(A.cookie);
    expect(s.cta.title).toBe(DEFAULT_CTA.title);
    expect(s.cta.body).toBe(DEFAULT_CTA.body);
    expect(s.cta.zaloUrl).toBe(ZALO);
    expect(s.cta.facebookUrl).toBeNull();
    expect(s.defaults).toEqual({ shuffle: true, shuffleChoices: true, revealAfterDue: true, autoApprove: false });
    expect(s.username).toBe("thaylong");
    expect(s.logoUrl).toBeNull();
  });

  it("normalizes and validates URLs", async () => {
    const res = await put(A.cookie, input({ cta: { title: "", body: "", zaloUrl: "zalo.me/0900000001", facebookUrl: "" } }));
    expect(res.status).toBe(200);
    expect((await j(res)).cta.zaloUrl).toBe("https://zalo.me/0900000001");
    for (const bad of ["javascript:alert(1)", "ftp://x.com/a", "data:text/html,x", "http://", "not a url", "//evil.com", "https:/x", "https:///x", "\\\\evil.com", "https://u:p@x.com"]) {
      const r = await put(A.cookie, input({ cta: { title: "", body: "", zaloUrl: "", facebookUrl: bad } }));
      expect(r.status, bad).toBe(400);
      expect((await j(r)).error).toBe("invalid_url");
    }
    const canon = await put(A.cookie, input({ cta: { title: "", body: "", zaloUrl: "HTTPS://Zalo.me/A b".replace(" ", "%20"), facebookUrl: "facebook.com" } }));
    expect((await j(canon)).cta).toMatchObject({ zaloUrl: "https://zalo.me/A%20b", facebookUrl: "https://facebook.com/" });
    // empty clears back to config fallback
    await put(A.cookie, input());
    expect((await get(A.cookie)).cta.zaloUrl).toBe(ZALO);
  });

  it("validates lengths and shape", async () => {
    const cta = (o: object) => ({ title: "", body: "", zaloUrl: "", facebookUrl: "", ...o });
    expect((await put(A.cookie, input({ cta: cta({ title: "x".repeat(121) }) }))).status).toBe(400);
    expect((await put(A.cookie, input({ cta: cta({ body: "x".repeat(501) }) }))).status).toBe(400);
    expect((await put(A.cookie, input({ displayName: "   " }))).status).toBe(400);
    expect((await put(A.cookie, input({ displayName: "x".repeat(61) }))).status).toBe(400);
    expect((await put(A.cookie, input({ defaults: { shuffle: "yes" } }))).status).toBe(400);
    expect((await put(A.cookie, { nope: 1 })).status).toBe(400);
    expect((await put(A.cookie, input({ cta: cta({ title: "x".repeat(120), body: "y".repeat(500) }) }))).status).toBe(200);
  });

  it("shuffleChoices is separate; a body without it follows shuffle (old tabs)", async () => {
    const d = (o: object) => input({ defaults: { shuffle: true, revealAfterDue: true, autoApprove: false, ...o } });
    expect((await j(await put(A.cookie, d({ shuffleChoices: false })))).defaults).toMatchObject({ shuffle: true, shuffleChoices: false });
    expect((await j(await put(A.cookie, d({ shuffle: false })))).defaults).toMatchObject({ shuffle: false, shuffleChoices: false });
    expect((await put(A.cookie, d({ shuffleChoices: "no" }))).status).toBe(400);
    await put(A.cookie, input());
  });

  it("strips control characters from displayName, title and body", async () => {
    const r = await put(
      A.cookie,
      input({ displayName: "Thầy\u0001 Ctrl\u007f", cta: { title: "Ti\u0001êu\n đề", body: "Nội\u001f dung", zaloUrl: "", facebookUrl: "" } }),
    );
    expect(r.status).toBe(200);
    const v = await j(r);
    expect(v.displayName).toBe("Thầy Ctrl");
    expect(v.cta.title).toBe("Tiêu đề");
    expect(v.cta.body).toBe("Nội dung");
    expect((await put(A.cookie, input({ displayName: "\u0002\u0001" }))).status).toBe(400);
    expect((await put(A.cookie, input({ displayName: "a\u0000b" }))).status).toBe(400); // NUL bị từ chối ở readJson
    const nl = await j(await put(A.cookie, input({ displayName: "a\nb\t c", cta: { title: "a\nb", body: "a\nb\r\nc\rd\te", zaloUrl: "", facebookUrl: "" } })));
    expect(nl.displayName).toBe("a b c");
    expect(nl.cta.title).toBe("a b");
    expect(nl.cta.body).toBe("a\nb\nc\nd e");
    await put(A.cookie, input());
  });

  it("displayName flows into /auth/me", async () => {
    await put(A.cookie, input({ displayName: "  Thầy Long TTC " }));
    const me = await j(await h.req("GET", "/auth/me", { cookie: A.cookie }));
    expect(me.user.displayName).toBe("Thầy Long TTC");
  });

  it("logo: png ok, pdf rejected, null clears, omitted keeps", async () => {
    const png = await h.upload({ cookie: A.cookie }, fakePng(7));
    const r = await put(A.cookie, input({ logoAssetId: png.body.id }));
    expect(r.status).toBe(200);
    expect((await j(r)).logoUrl).toBe(`/api/v1/assets/${png.body.id}`);
    // omitted -> kept
    expect((await j(await put(A.cookie, input()))).logoUrl).toBe(`/api/v1/assets/${png.body.id}`);
    const [pdf] = await h.db
      .insert(assets)
      .values({ sha256: "pdf-fixture-sha", r2Key: "pdf-fixture", mime: "application/pdf", bytes: 14, createdBy: A.id })
      .returning({ id: assets.id });
    const bad = await put(A.cookie, input({ logoAssetId: pdf!.id }));
    expect(bad.status).toBe(400);
    expect((await j(bad)).error).toBe("invalid_logo");
    const missing = await put(A.cookie, input({ logoAssetId: "00000000-0000-4000-8000-000000000000" }));
    expect((await j(missing)).error).toBe("invalid_logo");
    expect((await put(A.cookie, input({ logoAssetId: "zzz" }))).status).toBe(400);
    expect((await j(await put(A.cookie, input({ logoAssetId: null })))).logoUrl).toBeNull();
  });

  it("is reflected in the public guest link and /public/config", async () => {
    const imp = await h.req("POST", "/exams/import", { cookie: A.cookie, body: makeBundle("st-1") });
    const impBody = await j(imp);
    const examId = impBody.examId;
    if (!examId) throw new Error(JSON.stringify(impBody));
    await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: A.cookie });
    const { code } = await seedGuestLink(h.db, A.id, { examId, durationMinutes: 90 });
    await put(
      A.cookie,
      input({ cta: { title: "Tiêu đề mới", body: "", zaloUrl: "zalo.me/new", facebookUrl: "" } }),
    );
    const pub = await j(await h.req("GET", `/public/k/${code}`));
    expect(pub.link.cta.title).toBe("Tiêu đề mới");
    expect((await j(await h.req("GET", "/public/config"))).zaloUrl).toBe("https://zalo.me/new");
  });

  it("changed displayName flows into guest consent text; public state exposes only allowed CTA fields", async () => {
    const imp = await j(await h.req("POST", "/exams/import", { cookie: A.cookie, body: makeBundle("st-2") }));
    await h.req("POST", `/exams/${imp.examId}/publish?force=true`, { cookie: A.cookie });
    const { code } = await seedGuestLink(h.db, A.id, { examId: imp.examId, durationMinutes: 90 });
    await put(A.cookie, input({ displayName: "Thầy Mới Đổi" }));
    const pub = await j(await h.req("GET", `/public/k/${code}`));
    expect(pub.link.teacherName).toBe("Thầy Mới Đổi");
    expect(pub.link.consentText).toBe("Thông tin chỉ dùng để thầy Mới Đổi liên hệ tư vấn.");
    expect(Object.keys(pub.link.cta).sort()).toEqual(["body", "facebookUrl", "title", "zaloUrl"]);
    await put(A.cookie, input());
  });

  it("autoApprove makes self registration and join active", async () => {
    await put(A.cookie, input({ defaults: { shuffle: true, revealAfterDue: true, autoApprove: true } }));
    const c1 = await seedClass(h.db, A.id, { code: "AUTO1" });
    const c2 = await seedClass(h.db, A.id, { code: "AUTO2" });
    const res = await h.req("POST", "/auth/register", {
      body: { name: "Học sinh Auto", phone: "0911000111", password: "password123", classCode: c1.code },
    });
    expect(res.status).toBe(201);
    expect((await j(res)).status).toBe("active");
    const [u] = await h.db.select().from(users).where(eq(users.phone, "0911000111"));
    const cookie = await h.loginWith(u!.username, "password123");
    const [m] = await h.db.select().from(classMembers).where(eq(classMembers.userId, u!.id));
    expect(m!.status).toBe("active");
    expect(m!.decidedAt).toEqual(h.clock.now);
    const join = await h.req("POST", "/me/classes/join", { cookie, body: { code: c2.code } });
    expect(join.status).toBe(201);
    expect((await j(join)).status).toBe("active");
    // other teacher's class stays pending
    const cb = await seedClass(h.db, B.id, { code: "BUTO1" });
    const join2 = await h.req("POST", "/me/classes/join", { cookie, body: { code: cb.code } });
    expect((await j(join2)).status).toBe("pending");
    await put(A.cookie, input());
  });

  it("isolates teachers and rejects students", async () => {
    await put(A.cookie, input({ displayName: "Chỉ của A", defaults: { shuffle: false, revealAfterDue: false, autoApprove: true } }));
    const b = await get(B.cookie);
    expect(b.displayName).not.toBe("Chỉ của A");
    expect(b.defaults).toEqual({ shuffle: true, shuffleChoices: true, revealAfterDue: true, autoApprove: false });
    const s = await h.login({ role: "student" });
    expect((await h.req("GET", "/teacher/settings", { cookie: s.cookie })).status).toBe(403);
    expect((await h.req("PUT", "/teacher/settings", { cookie: s.cookie, body: input() })).status).toBe(403);
    expect((await h.req("GET", "/teacher/settings")).status).toBe(401);
  });
});
