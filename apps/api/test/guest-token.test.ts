import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { guests } from "../src/db/schema";
import { createHarness, guestCookie, makeBundle, type Harness } from "./harness";
import { j, seedGuestLink } from "./helpers";

let h: Harness;
let T: { id: string; cookie: string };
let examId: string;
let n = 0;
const fresh = () => ({ "cf-connecting-ip": `12.0.${Math.floor(++n / 250)}.${n % 250}` });

beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
  examId = (await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("gt-1") }))).examId;
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
});

const link = () => seedGuestLink(h.db, T.id, { examId, durationMinutes: 90 });
const start = (code: string, phone: string, cookie?: string) =>
  h.req("POST", `/public/k/${code}/start`, { body: { name: "Trần Gia Bảo", phone }, cookie, headers: fresh() });
const attempt = (code: string, cookie: string) => h.req("GET", `/public/k/${code}/attempt`, { cookie, headers: fresh() });
const advance = (ms: number) => (h.clock.now = new Date(h.clock.now.getTime() + ms));
const tokenOf = (c: string) => c.split("=")[1]!;

describe("I-2: guest start resume does not lock out the winning response", () => {
  it("resume with a valid cookie keeps the same token (no rotation)", async () => {
    const l = await link();
    const r1 = await start(l.code, "0987000001");
    const c1 = guestCookie(r1);
    const [before] = await h.db.select().from(guests).where(eq(guests.linkId, l.id));
    const r2 = await start(l.code, "0987000001", c1);
    expect([r2.status, (await j(r2)).resumed]).toEqual([200, true]);
    expect(guestCookie(r2)).toBe(c1);
    const [after] = await h.db.select().from(guests).where(eq(guests.linkId, l.id));
    expect(after!.resumeTokenHash).toBe(before!.resumeTokenHash);
    expect(after!.prevResumeTokenHash).toBeNull();
    expect((await attempt(l.code, c1)).status).toBe(200);
  });

  it("resume without a cookie rotates, but the previous cookie stays valid for 60 s and then dies", async () => {
    const l = await link();
    const c1 = guestCookie(await start(l.code, "0987000002"));
    const r2 = await start(l.code, "0987000002");
    const c2 = guestCookie(r2);
    expect(tokenOf(c2)).not.toBe(tokenOf(c1));
    expect((await attempt(l.code, c2)).status).toBe(200);
    advance(59_000);
    expect((await attempt(l.code, c1)).status).toBe(200);
  });

  it("previous cookie is rejected 60 s after rotation", async () => {
    const l = await link();
    const c1 = guestCookie(await start(l.code, "0987000003"));
    const c2 = guestCookie(await start(l.code, "0987000003"));
    advance(61_000);
    const old = await attempt(l.code, c1);
    expect([old.status, (await j(old)).error]).toEqual([401, "guest_unauthorized"]);
    expect((await attempt(l.code, c2)).status).toBe(200);
  });

  it("two concurrent starts for one phone: BOTH responses' cookies work", async () => {
    const l = await link();
    const [a, b] = await Promise.all([start(l.code, "0987000004"), start(l.code, "0987000004")]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const ca = guestCookie(a);
    const cb = guestCookie(b);
    expect(ca).not.toBe(cb);
    expect((await attempt(l.code, ca)).status).toBe(200);
    expect((await attempt(l.code, cb)).status).toBe(200);
    expect(await h.db.select().from(guests).where(eq(guests.linkId, l.id))).toHaveLength(1);
  });

  it("the cookie that is not current is promoted when used, so it outlives the 60 s window", async () => {
    const l = await link();
    const [a, b] = await Promise.all([start(l.code, "0987000005"), start(l.code, "0987000005")]);
    const created = a.status === 201 ? a : b; // phản hồi 201 giữ token bị xoay đi
    const resumed = a.status === 201 ? b : a;
    const cPrev = guestCookie(created);
    const cCur = guestCookie(resumed);
    advance(30_000);
    expect((await attempt(l.code, cPrev)).status).toBe(200); // dùng trong cửa sổ: được nâng lên thành token hiện hành
    advance(300_000);
    expect((await attempt(l.code, cPrev)).status).toBe(200);
    expect((await attempt(l.code, cCur)).status).toBe(401); // token kia hết cửa sổ
  });

  it("M1: promotion keeps the ORIGINAL rotation time, so two devices cannot ping-pong past 60 s", async () => {
    const l = await link();
    const c1 = guestCookie(await start(l.code, "0987000007"));
    const c2 = guestCookie(await start(l.code, "0987000007"));
    advance(30_000);
    expect((await attempt(l.code, c1)).status).toBe(200); // c1 lên làm hiện hành, c2 thành "trước"
    advance(31_000); // 61 s sau lần xoay gốc
    expect((await attempt(l.code, c2)).status).toBe(401);
    expect((await attempt(l.code, c1)).status).toBe(200);
  });

  it("M1: resuming with the previous cookie via start promotes it, so it does not 401 after the window", async () => {
    const l = await link();
    const c1 = guestCookie(await start(l.code, "0987000008"));
    await start(l.code, "0987000008"); // xoay: c1 thành "trước"
    advance(30_000);
    const r = await start(l.code, "0987000008", c1);
    expect([r.status, (await j(r)).resumed]).toEqual([200, true]);
    advance(40_000);
    expect((await attempt(l.code, guestCookie(r) || c1)).status).toBe(200);
  });

  it("a stranger's cookie (other link) or garbage never matches", async () => {
    const l = await link();
    await start(l.code, "0987000006");
    const bad = await attempt(l.code, "ttc_guest=" + "0".repeat(64));
    expect(bad.status).toBe(401);
  });
});
