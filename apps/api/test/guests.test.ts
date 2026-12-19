import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { LIMITS } from "../src/auth/throttle";
import { guests } from "../src/db/schema";
import { guestCookie, createHarness, makeBundle, type Harness } from "./harness";
import { j, seedGuestLink } from "./helpers";

let h: Harness;
let T: { id: string; cookie: string };
let examId: string;
let ipSeq = 0;
const freshIp = () => {
  ipSeq++;
  return { "cf-connecting-ip": `10.7.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` };
};
let phoneSeq = 0;
const nextPhone = () => `09${String(10000000 + ++phoneSeq)}`;

beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
  const res = await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("g7-1") });
  examId = (await j(res)).examId;
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
});

/** Khách đã bắt đầu qua API thật; trả cookie và id. */
async function startGuest(code: string, over: Record<string, unknown> = {}) {
  const phone = (over.phone as string | undefined) ?? nextPhone();
  const res = await h.req("POST", `/public/k/${code}/start`, {
    body: { name: "Khách", ...over, phone },
    headers: freshIp(),
  });
  expect(res.status).toBe(201);
  return { cookie: guestCookie(res), phone };
}
const row = async (phone: string) => (await h.db.select().from(guests).where(eq(guests.phone, phone)))[0]!;
const cb = (code: string, o: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  h.req("POST", `/public/k/${code}/callback`, { cookie: o.cookie, body: o.body ?? {}, headers: o.headers ?? freshIp() });

describe("POST /public/k/:code/callback", () => {
  it("cookie guest -> 204, wants_callback, timestamp stable on repeat", async () => {
    const l = await seedGuestLink(h.db, T.id, { examId });
    const g = await startGuest(l.code);
    expect((await cb(l.code, { cookie: g.cookie })).status).toBe(204);
    const a = await row(g.phone);
    expect(a.status).toBe("wants_callback");
    expect(a.callbackRequestedAt).not.toBeNull();
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    expect((await cb(l.code, { cookie: g.cookie })).status).toBe(204);
    const b = await row(g.phone);
    expect(b.callbackRequestedAt!.getTime()).toBe(a.callbackRequestedAt!.getTime());
  });

  it("no cookie: matches by phone; unknown phone -> 204 and nothing changes", async () => {
    const l = await seedGuestLink(h.db, T.id, { examId });
    const g = await startGuest(l.code, { phone: "0912345678" });
    expect((await cb(l.code, { body: { phone: "0999 999 999" } })).status).toBe(204);
    expect((await row(g.phone)).status).toBe("new");
    expect((await row(g.phone)).callbackRequestedAt).toBeNull();
    expect((await cb(l.code, { body: {} })).status).toBe(204);
    expect((await row(g.phone)).status).toBe("new");
    expect((await row(g.phone)).callbackRequestedAt).toBeNull();
    expect((await cb(l.code, { body: { phone: "0912 345 678" } })).status).toBe(204);
    expect((await row(g.phone)).status).toBe("wants_callback");
  });

  it("does not overwrite called status", async () => {
    const l = await seedGuestLink(h.db, T.id, { examId });
    const g = await startGuest(l.code);
    await h.db.update(guests).set({ status: "called_enrolled" }).where(eq(guests.phone, g.phone));
    expect((await cb(l.code, { cookie: g.cookie })).status).toBe(204);
    const r = await row(g.phone);
    expect(r.status).toBe("called_enrolled");
    expect(r.callbackRequestedAt).not.toBeNull();
  });

  it("11th call from one IP -> 429", async () => {
    const l = await seedGuestLink(h.db, T.id, { examId });
    const headers = { "cf-connecting-ip": "10.99.0.1" };
    for (let i = 0; i < LIMITS.guestCallback.max; i++) expect((await cb(l.code, { headers })).status).toBe(204);
    expect((await cb(l.code, { headers })).status).toBe(429);
  });

  it("unknown link -> 404", async () => {
    expect((await cb("khong-co-link")).status).toBe(404);
  });
});

describe("teacher guests list", () => {
  let U: { id: string; cookie: string };
  let A1: { id: string; code: string };
  let A2: { id: string; code: string };
  const list = (qs = "", cookie = U.cookie) => h.req("GET", `/teacher/guests${qs}`, { cookie });

  beforeAll(async () => {
    U = await h.login();
    const res = await h.req("POST", "/exams/import", { cookie: U.cookie, body: makeBundle("g7-2") });
    const ex = (await j(res)).examId;
    await h.req("POST", `/exams/${ex}/publish?force=true`, { cookie: U.cookie });
    A1 = await seedGuestLink(h.db, U.id, { examId: ex, name: "Link A1" });
    A2 = await seedGuestLink(h.db, U.id, { examId: ex, name: "Link A2" });
    const bao = await startGuest(A1.code, { name: "Trần Gia Bảo", phone: "0987654321" });
    await startGuest(A1.code, { name: "<img src=x onerror=alert(1)>", phone: "0901111222" });
    await startGuest(A2.code, { name: "Lê An", phone: "0902222333" });
    await cb(A1.code, { cookie: bao.cookie });
  });

  it("counts, status filter, newest first, phone formatted, xss name verbatim", async () => {
    const r = await list();
    expect(r.status).toBe(200);
    const v = await j(r);
    expect(v.total).toBe(3);
    expect(v.counts).toEqual({ all: 3, wants_callback: 1, new: 2 });
    expect(v.page).toBe(1);
    expect(v.pageSize).toBe(50);
    const names = v.rows.map((x: any) => x.name);
    expect(names).toContain("<img src=x onerror=alert(1)>");
    const bao = v.rows.find((x: any) => x.name === "Trần Gia Bảo");
    expect(bao.phone).toBe("0987 654 321");
    expect(bao).toMatchObject({ linkName: "Link A1", status: "wants_callback", score: null, submittedAt: null, maxScore: null });
    expect(bao.attemptId).toBeTruthy();
    const f = await j(await list("?status=new"));
    expect(f.rows).toHaveLength(2);
    expect(f.total).toBe(2);
    expect(f.counts).toEqual({ all: 3, wants_callback: 1, new: 2 });
    expect((await list("?status=foo")).status).toBe(400);
  });

  it("search by phone digits, by name (case-insensitive), literal % safe", async () => {
    expect((await j(await list("?q=654"))).rows.map((x: any) => x.name)).toEqual(["Trần Gia Bảo"]);
    expect((await j(await list("?q=0987 654"))).rows).toHaveLength(1);
    expect((await j(await list(`?q=${encodeURIComponent("GIA bảo")}`))).rows).toHaveLength(1);
    const pct = await list(`?q=${encodeURIComponent("50%")}`);
    expect(pct.status).toBe(200);
    expect((await j(pct)).rows).toHaveLength(0);
  });

  it("phone search tolerates +84 / 84 prefixes", async () => {
    for (const q of ["+84 987 654 321", "84987654321", "+84987654", "+84 987"]) {
      expect((await j(await list(`?q=${encodeURIComponent(q)}`))).rows.map((x: any) => x.name), q).toEqual(["Trần Gia Bảo"]);
    }
  });

  it("LIKE wildcards in q are literal (q=% and q=_ match nothing)", async () => {
    for (const q of ["%", "_", "\\", "%%%", "___"]) {
      const r = await list(`?q=${encodeURIComponent(q)}`);
      expect(r.status, q).toBe(200);
      expect((await j(r)).rows, q).toHaveLength(0);
    }
  });

  it("link filter; foreign or malformed link -> 404", async () => {
    const v = await j(await list(`?link=${A1.id}`));
    expect(v.rows).toHaveLength(2);
    expect(v.counts.all).toBe(2);
    expect((await j(await list(`?link=${A2.id}`))).rows).toHaveLength(1);
    const B = await h.login();
    const bl = await seedGuestLink(h.db, B.id, { examId });
    expect((await list(`?link=${bl.id}`)).status).toBe(404);
    expect((await list("?link=nope")).status).toBe(404);
  });

  it("teacher isolation: B sees nothing and cannot patch A's guest", async () => {
    const B = await h.login();
    const v = await j(await list("", B.cookie));
    expect(v.total).toBe(0);
    expect(v.rows).toEqual([]);
    const g = (await j(await list())).rows[0];
    const r = await h.req("PATCH", `/teacher/guests/${g.id}`, { cookie: B.cookie, body: { status: "called_pending" } });
    expect(r.status).toBe(404);
    expect((await h.db.select().from(guests).where(eq(guests.id, g.id)))[0]!.status).not.toBe("called_pending");
  });

  it("PATCH sets status and contactedAt; invalid -> 400; unknown id -> 404", async () => {
    const g = (await j(await list("?status=new"))).rows[0];
    const r = await h.req("PATCH", `/teacher/guests/${g.id}`, { cookie: U.cookie, body: { status: "called_pending" } });
    expect(r.status).toBe(200);
    const body = await j(r);
    expect(body).toMatchObject({ id: g.id, status: "called_pending", phone: g.phone });
    expect((await h.db.select().from(guests).where(eq(guests.id, g.id)))[0]!.contactedAt).not.toBeNull();
    expect((await h.req("PATCH", `/teacher/guests/${g.id}`, { cookie: U.cookie, body: { status: "foo" } })).status).toBe(400);
    for (const st of ["new", "wants_callback"]) {
      expect((await h.req("PATCH", `/teacher/guests/${g.id}`, { cookie: U.cookie, body: { status: st } })).status, st).toBe(400);
    }
    expect((await h.db.select().from(guests).where(eq(guests.id, g.id)))[0]!.status).toBe("called_pending");
    expect((await h.req("PATCH", `/teacher/guests/00000000-0000-4000-8000-000000000000`, { cookie: U.cookie, body: { status: "called_pending" } })).status).toBe(404);
    expect((await h.req("PATCH", `/teacher/guests/${g.id}`, { body: { status: "new" } })).status).toBe(401);
  });

  it("paginates", async () => {
    const v = await j(await list("?page=2"));
    expect(v.page).toBe(2);
    expect(v.rows).toEqual([]);
    expect(v.total).toBe(3);
  });
});

describe("teacher guests list finalizes abandoned attempts", () => {
  it("guest who left mid-test shows a score once deadline + 30s has passed", async () => {
    const W = await h.login();
    const res = await h.req("POST", "/exams/import", { cookie: W.cookie, body: makeBundle("g7-abandon") });
    const ex = (await j(res)).examId;
    await h.req("POST", `/exams/${ex}/publish?force=true`, { cookie: W.cookie });
    const l = await seedGuestLink(h.db, W.id, { examId: ex, durationMinutes: 90 });
    const t0 = h.clock.now;
    const g = await startGuest(l.code);
    await h.req("PUT", `/public/k/${l.code}/answers`, {
      cookie: g.cookie,
      body: { answers: [{ number: 1, response: { choice: "B" } }] },
      headers: freshIp(),
    });
    h.clock.now = new Date(t0.getTime() + 91 * 60_000);
    try {
      const v = await j(await h.req("GET", "/teacher/guests", { cookie: W.cookie }));
      expect(v.rows).toHaveLength(1);
      expect(v.rows[0]).toMatchObject({ score: 1, submittedAt: new Date(t0.getTime() + 90 * 60_000).toISOString() });
    } finally {
      h.clock.now = t0;
    }
  });
});

describe("overview guest stats", () => {
  it("new7d, uncontacted, openGuestLinks", async () => {
    const V = await h.login();
    const res = await h.req("POST", "/exams/import", { cookie: V.cookie, body: makeBundle("g7-3") });
    const ex = (await j(res)).examId;
    await h.req("POST", `/exams/${ex}/publish?force=true`, { cookie: V.cookie });
    const open = await seedGuestLink(h.db, V.id, { examId: ex });
    const locked = await seedGuestLink(h.db, V.id, { examId: ex });
    await h.req("POST", `/guest-links/${locked.id}/lock`, { cookie: V.cookie });
    const mk = (n: string, daysAgo: number, status = "new") =>
      h.db.insert(guests).values({
        linkId: open.id,
        teacherId: V.id,
        name: n,
        phone: nextPhone(),
        consentAt: h.clock.now,
        consentText: "x",
        status,
        resumeTokenHash: `hash-${n}-${Math.random()}`,
        createdAt: new Date(h.clock.now.getTime() - daysAgo * 86_400_000),
      });
    await mk("a", 1);
    await mk("b", 3, "wants_callback");
    await mk("c", 10);
    await mk("d", 2, "called_enrolled");
    const open2 = await seedGuestLink(h.db, V.id, { examId: ex });
    const open3 = await seedGuestLink(h.db, V.id, { examId: ex });
    const o = await j(await h.req("GET", "/teacher/overview", { cookie: V.cookie }));
    expect(o.guests).toEqual({ new7d: 3, uncontacted: 3 });
    expect(o.openGuestLinks).toHaveLength(2);
    const ids = o.openGuestLinks.map((x: any) => x.id);
    expect(ids).not.toContain(locked.id);
    expect([open.id, open2.id, open3.id]).toEqual(expect.arrayContaining(ids));
  });
});
