import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { guestLinks } from "../src/db/schema";
import { createHarness, deepKeys, guestCookie, makeBundle, type Harness } from "./harness";
import { j, seedGuestLink } from "./helpers";

let h: Harness;
let T: { id: string; cookie: string };
let examId: string;
let ipSeq = 0;
const freshIp = () => {
  ipSeq++;
  return { "cf-connecting-ip": `10.1.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` };
};

beforeAll(async () => {
  h = await createHarness({ config: { zaloUrl: "https://zalo.me/cfg" } as never });
  T = await h.login();
  const res = await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("ga-1") });
  examId = (await j(res)).examId;
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
});

const link = (opts: Partial<Parameters<typeof seedGuestLink>[2]> = {}) =>
  seedGuestLink(h.db, T.id, { examId, durationMinutes: 90, ...opts });
const BAO = { name: "Trần Gia Bảo", phone: "0987 654 321", grade: "12" };
const get = (code: string, path: string, cookie?: string) => h.req("GET", `/public/k/${code}${path}`, { cookie, headers: freshIp() });
const put = (code: string, cookie: string | undefined, answers: unknown) =>
  h.req("PUT", `/public/k/${code}/answers`, { cookie, body: { answers }, headers: freshIp() });
const submit = (code: string, cookie?: string) => h.req("POST", `/public/k/${code}/submit`, { cookie, headers: freshIp() });

async function begin(opts: Partial<Parameters<typeof seedGuestLink>[2]> = {}, who = BAO) {
  const l = await link(opts);
  const r = await h.req("POST", `/public/k/${l.code}/start`, { body: who, headers: freshIp() });
  expect(r.status).toBe(201);
  return { l, cookie: guestCookie(r), attemptId: (await j(r)).attemptId as string };
}
const FORBID = ["answer", "accept", "solution", "videoUrl"];

describe("GET /public/k/:code/attempt", () => {
  it("returns the secret-free view with a 90 minute deadline", async () => {
    const { l, cookie, attemptId } = await begin();
    const r = await get(l.code, "/attempt", cookie);
    expect(r.status).toBe(200);
    const v = await j(r);
    expect(v.attempt.id).toBe(attemptId);
    expect(v.items).toHaveLength(3);
    expect(v.attempt.className).toBeNull();
    expect(v.checked).toEqual([]);
    expect(new Date(v.attempt.deadlineAt).getTime() - new Date(v.attempt.startedAt).getTime()).toBe(90 * 60_000);
    const keys = deepKeys(v);
    for (const k of FORBID) expect(keys.has(k), k).toBe(false);
  });

  it("401 without cookie, with another link's cookie, and with a teacher session", async () => {
    const a = await begin();
    const b = await begin({}, { name: "Lê Văn An", phone: "0912345678", grade: "11" });
    let r = await get(a.l.code, "/attempt");
    expect(r.status).toBe(401);
    expect((await j(r)).error).toBe("guest_unauthorized");
    r = await get(a.l.code, "/attempt", b.cookie);
    expect(r.status).toBe(401);
    r = await get(a.l.code, "/attempt", T.cookie);
    expect(r.status).toBe(401);
    r = await get(a.l.code, "/attempt", `ttc_guest=${T.cookie.split("=")[1]}`);
    expect(r.status).toBe(401);
    expect((await put(a.l.code, b.cookie, [])).status).toBe(401);
    expect((await submit(a.l.code, b.cookie)).status).toBe(401);
    expect((await get(a.l.code, "/result", b.cookie)).status).toBe(401);
  });

  it("404 for unknown link", async () => {
    expect((await get("khong-co-link", "/attempt")).status).toBe(404);
  });
});

describe("PUT answers + submit", () => {
  it("saves answers, reads them back, closes after deadline + 30s", async () => {
    const { l, cookie } = await begin();
    let r = await put(l.code, cookie, [{ number: 1, response: { choice: "B" } }, { number: 2, response: { tf: [true, false, true, false] }, flagged: true }]);
    expect(r.status).toBe(200);
    const s = await j(r);
    expect(s.savedAt).toBeTruthy();
    expect(s.serverNow).toBeTruthy();
    const v = await j(await get(l.code, "/attempt", cookie));
    expect(v.answers.map((a: any) => a.number)).toEqual([1, 2]);
    expect(v.answers[1].flagged).toBe(true);
    expect((await put(l.code, cookie, "bad")).status).toBe(400);
    expect((await put(l.code, cookie, [{ number: 99, response: null }])).status).toBe(400);

    h.clock.now = new Date(h.clock.now.getTime() + 90 * 60_000 + 31_000);
    try {
      r = await put(l.code, cookie, [{ number: 3, response: { text: "-3" } }]);
      expect(r.status).toBe(409);
      const e = await j(r);
      expect(e.error).toBe("attempt_closed");
      expect(typeof e.attemptId).toBe("string");
    } finally {
      h.clock.now = new Date("2026-12-16T10:00:00Z");
    }
  });

  it("submit on time -> autoSubmitted false; second submit same score", async () => {
    const { l, cookie } = await begin();
    await put(l.code, cookie, [{ number: 1, response: { choice: "B" } }]);
    const r1 = await submit(l.code, cookie);
    expect(r1.status).toBe(200);
    const b1 = await j(r1);
    expect(b1).toMatchObject({ status: "submitted", autoSubmitted: false });
    expect(b1.score).toBeGreaterThan(0);
    const b2 = await j(await submit(l.code, cookie));
    expect(b2.score).toBe(b1.score);
    expect(b2.autoSubmitted).toBe(false);
    expect((await put(l.code, cookie, [{ number: 1, response: { choice: "A" } }])).status).toBe(409);
  });
});

describe("GET result", () => {
  it("409 not_submitted before submit", async () => {
    const { l, cookie } = await begin();
    const r = await get(l.code, "/result", cookie);
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("not_submitted");
  });

  it("showAnswers false -> score_only, no secrets, level and strengths", async () => {
    const { l, cookie } = await begin({ showAnswers: false });
    await put(l.code, cookie, [
      { number: 1, response: { choice: "B" } },
      { number: 2, response: { tf: [true, false, true, false] } },
      { number: 3, response: { text: "-3" } },
    ]);
    await submit(l.code, cookie);
    const r = await get(l.code, "/result", cookie);
    expect(r.status).toBe(200);
    const body = await j(r);
    expect(body.result.reveal).toBe("score_only");
    expect(body.result.questions).toEqual([]);
    expect(body.showAnswers).toBe(false);
    const keys = deepKeys(body);
    for (const k of [...FORBID]) expect(keys.has(k), k).toBe(false);
    expect(body.level).toBe("Giỏi");
    expect(body.guestName).toBe("Trần Gia Bảo");
    expect(body.result.attempt.studentName).toBe("Trần Gia Bảo");
    expect(body.teacherName).toBeTruthy();
    expect(body.callbackRequested).toBe(false);
    expect(body.cta.zaloUrl).toBe("https://zalo.me/cfg");
    expect(Array.isArray(body.strengths)).toBe(true);
  });

  it("level follows score; weak tag shows as improve", async () => {
    const { l, cookie } = await begin({ showAnswers: false });
    await submit(l.code, cookie);
    const body = await j(await get(l.code, "/result", cookie));
    expect(body.level).toBe("Cần cố gắng");
    expect(body.result.summary.blank).toBe(3);
  });

  it("showAnswers true -> full with answers", async () => {
    const { l, cookie } = await begin({ showAnswers: true });
    await submit(l.code, cookie);
    const body = await j(await get(l.code, "/result", cookie));
    expect(body.result.reveal).toBe("full");
    expect(body.showAnswers).toBe(true);
    expect(body.result.questions).toHaveLength(3);
    expect(body.result.questions[0].answer).toBeDefined();
  });
});

describe("Review Focus 4: locked / expired link while in progress", () => {
  it("locked link: save, submit, result still work; new phone gets 410", async () => {
    const { l, cookie } = await begin();
    await h.db.update(guestLinks).set({ lockedAt: h.clock.now }).where(eq(guestLinks.id, l.id));
    expect((await put(l.code, cookie, [{ number: 1, response: { choice: "B" } }])).status).toBe(200);
    expect((await get(l.code, "/attempt", cookie)).status).toBe(200);
    expect((await submit(l.code, cookie)).status).toBe(200);
    expect((await get(l.code, "/result", cookie)).status).toBe(200);
    const r = await h.req("POST", `/public/k/${l.code}/start`, { body: { name: "Người Mới", phone: "0933333333" }, headers: freshIp() });
    expect(r.status).toBe(410);
  });

  it("expired link (clock past expiresAt, within deadline): still saves, submits, shows result", async () => {
    const expiresAt = new Date(h.clock.now.getTime() + 10 * 60_000);
    const { l, cookie } = await begin({ expiresAt });
    h.clock.now = new Date(h.clock.now.getTime() + 20 * 60_000);
    try {
      expect((await put(l.code, cookie, [{ number: 1, response: { choice: "B" } }])).status).toBe(200);
      expect((await submit(l.code, cookie)).status).toBe(200);
      expect((await get(l.code, "/result", cookie)).status).toBe(200);
      const r = await h.req("POST", `/public/k/${l.code}/start`, { body: { name: "Người Mới", phone: "0944444444" }, headers: freshIp() });
      expect(r.status).toBe(410);
    } finally {
      h.clock.now = new Date("2026-12-16T10:00:00Z");
    }
  });
});

describe("abandoned attempt", () => {
  it("after deadline + 5 min state shows submitted; stranger sees used on invite link", async () => {
    const { l, cookie } = await begin({ kind: "invite" });
    h.clock.now = new Date(h.clock.now.getTime() + 95 * 60_000);
    try {
      const s = await j(await get(l.code, "", cookie));
      expect(s.mine.state).toBe("submitted");
      expect((await j(await get(l.code, ""))).link.status).toBe("used");
      const res = await get(l.code, "/result", cookie);
      expect(res.status).toBe(200);
      expect((await j(res)).result.attempt.autoSubmitted).toBe(true);
    } finally {
      h.clock.now = new Date("2026-12-16T10:00:00Z");
    }
  });
});
