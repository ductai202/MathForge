import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { LIMITS } from "../src/auth/throttle";
import { submitAttempt } from "../src/attempts/ops";
import { attempts, guestLinks, guests, teacherSettings } from "../src/db/schema";
import { createHarness, deepKeys, guestCookie, makeBundle, type Harness } from "./harness";
import { j, seedGuestLink } from "./helpers";

let h: Harness;
let T: { id: string; cookie: string };
let examId: string;
let ipSeq = 0;
/** Mỗi lời gọi một IP riêng (không đụng ngưỡng), trừ test giới hạn tần suất. */
const freshIp = () => {
  ipSeq++;
  return { "cf-connecting-ip": `10.0.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` };
};

beforeAll(async () => {
  h = await createHarness();
  T = await h.login();
  const res = await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("gp-1") });
  examId = (await j(res)).examId;
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
});

const link = (opts: Partial<Parameters<typeof seedGuestLink>[2]> = {}) =>
  seedGuestLink(h.db, T.id, { examId, durationMinutes: 90, ...opts });
const state = (code: string, cookie?: string, headers = freshIp()) =>
  h.req("GET", `/public/k/${code}`, { cookie, headers });
const start = (code: string, body: Record<string, unknown>, o: { cookie?: string; headers?: Record<string, string> } = {}) =>
  h.req("POST", `/public/k/${code}/start`, { body, cookie: o.cookie, headers: o.headers ?? freshIp() });
const BAO = { name: "Trần Gia Bảo", phone: "0987 654 321", grade: "12", src: "fb-thang12" };

async function attemptRow(id: string) {
  const [a] = await h.db.select().from(attempts).where(eq(attempts.id, id));
  return a!;
}

describe("GET /public/k/:code", () => {
  it("returns link state without PII or ids, counts opens", async () => {
    const l = await link();
    const r = await state(l.code);
    expect(r.status).toBe(200);
    const s = await j(r);
    expect(s.link).toMatchObject({
      code: l.code,
      kind: "public",
      status: "open",
      examTitle: "Đề gp-1",
      questionCount: 3,
      durationMinutes: 90,
      logoUrl: null,
    });
    expect(s.link.consentText).toContain("liên hệ tư vấn");
    expect(s.link.cta).toMatchObject({ title: "Muốn tăng điểm nhanh hơn?", zaloUrl: null, facebookUrl: null });
    expect(s.mine).toBeNull();
    await state(l.code);
    const [row] = await h.db.select().from(guestLinks).where(eq(guestLinks.id, l.id));
    expect(row!.openCount).toBe(2);
    const keys = deepKeys(s);
    for (const k of ["phone", "teacherId", "answer", "accept", "solution", "videoUrl", "id", "assignmentId"]) expect(keys.has(k), k).toBe(false);
  });

  it("uses teacher settings for cta and logo", async () => {
    const U = await h.login();
    const res = await h.req("POST", "/exams/import", { cookie: U.cookie, body: makeBundle("gp-2") });
    const ex = (await j(res)).examId;
    await h.req("POST", `/exams/${ex}/publish?force=true`, { cookie: U.cookie });
    await h.db.insert(teacherSettings).values({ teacherId: U.id, ctaTitle: "Học thử", ctaBody: null, zaloUrl: "https://zalo.me/1", facebookUrl: null });
    const l = await seedGuestLink(h.db, U.id, { examId: ex, durationMinutes: 90 });
    const s = await j(await state(l.code));
    expect(s.link.cta).toMatchObject({ title: "Học thử", zaloUrl: "https://zalo.me/1" });
    expect(s.link.cta.body).toContain("miễn phí");
  });

  it("unknown or malformed code -> 404; 31 misses from one IP -> 429, other IP still 404", async () => {
    let r = await state("khong-ton-tai-zz");
    expect(r.status).toBe(404);
    expect((await j(r)).error).toBe("link_not_found");
    r = await state("a%20b");
    expect(r.status).toBe(404);
    const ip = { "cf-connecting-ip": "203.0.113.50" };
    for (let i = 0; i < LIMITS.guestMiss.max; i++) expect((await state(`miss-code-${i}`, undefined, ip)).status).toBe(404);
    r = await state("miss-code-x", undefined, ip);
    expect(r.status).toBe(429);
    expect((await j(r)).error).toBe("too_many_attempts");
    // Bị chặn thì mọi /public/k/* từ IP đó đều 429, kể cả mã đúng.
    const l = await link();
    expect((await state(l.code, undefined, ip)).status).toBe(429);
    expect((await start(l.code, BAO, { headers: ip })).status).toBe(429);
    expect((await state("miss-code-y", undefined, { "cf-connecting-ip": "203.0.113.51" })).status).toBe(404);
  });
});

describe("POST /public/k/:code/start", () => {
  it("creates guest + attempt, sets a scoped HttpOnly cookie, never returns the token", async () => {
    const l = await link();
    const r = await start(l.code, BAO);
    expect(r.status).toBe(201);
    const sc = r.headers.get("set-cookie") ?? "";
    expect(sc).toContain("ttc_guest=");
    expect(sc).toContain(`Path=/api/v1/public/k/${l.code}`);
    expect(sc).toContain("HttpOnly");
    expect(sc).toContain("Secure");
    expect(sc).toContain("SameSite=Lax");
    expect(sc).toContain(`Max-Age=${30 * 24 * 3600}`);
    const body = await j(r);
    expect(body.resumed).toBe(false);
    expect(Object.keys(body).sort()).toEqual(["attemptId", "resumed"]);
    const [g] = await h.db.select().from(guests).where(eq(guests.linkId, l.id));
    expect(g).toMatchObject({ phone: "0987654321", src: "fb-thang12", grade: "12", name: "Trần Gia Bảo", status: "new", school: null });
    expect(g!.consentAt).not.toBeNull();
    expect(g!.consentText).toContain("liên hệ tư vấn");
    expect(g!.resumeTokenHash).not.toContain(guestCookie(r).split("=")[1]!);
    const a = await attemptRow(body.attemptId);
    expect(a).toMatchObject({ guestId: g!.id, studentId: null, status: "in_progress", attemptNo: 1, assignmentId: l.assignmentId });
    expect(a.deadlineAt!.getTime() - a.startedAt.getTime()).toBe(90 * 60_000);
    const s = await j(await state(l.code, guestCookie(r)));
    expect(s.mine).toEqual({ state: "in_progress", attemptId: body.attemptId, deadlineAt: a.deadlineAt!.toISOString() });
    expect(deepKeys(s).has("phone")).toBe(false);
  });

  it("invalid src is stored as null; NFC + trim on name", async () => {
    const l = await link();
    const decomposed = "  Tran Bảo  ".replace("Tran", "Tra" + String.fromCharCode(0x302, 0x300) + "n");
    expect(decomposed).not.toBe(decomposed.normalize("NFC"));
    const r = await start(l.code, { ...BAO, name: decomposed, src: "<script>" });
    expect(r.status).toBe(201);
    const [g] = await h.db.select().from(guests).where(eq(guests.linkId, l.id));
    expect(g!.src).toBeNull();
    expect(g!.name).toBe("Trần Bảo");
  });

  it("Review Focus 3: same phone in other formats after submit -> 409 already_submitted", async () => {
    const l = await link();
    const r = await start(l.code, BAO);
    const { attemptId } = await j(r);
    await submitAttempt(h.db, await attemptRow(attemptId), h.clock.now);
    for (const phone of ["+84 987.654.321", "84987654321", "0987.654.321"]) {
      const r2 = await start(l.code, { ...BAO, phone });
      expect(r2.status, phone).toBe(409);
      const b = await j(r2);
      expect(b).toEqual({ error: "already_submitted", maskedPhone: "0987 xxx 321" });
      expect(r2.headers.get("set-cookie")).toBeNull();
    }
    // Cookie cũ: xem được trạng thái đã nộp.
    const s = await j(await state(l.code, guestCookie(r)));
    expect(s.mine).toEqual({ state: "submitted", attemptId, maskedPhone: "0987 xxx 321", submittedAt: h.clock.now.toISOString() });
    // SĐT khác trên link công khai: lượt mới.
    const r3 = await start(l.code, { ...BAO, phone: "0912345678" });
    expect(r3.status).toBe(201);
    expect((await j(r3)).attemptId).not.toBe(attemptId);
  });

  it("Review Focus 2: start again with the same phone resumes the same attempt and replaces the cookie", async () => {
    const l = await link();
    const r1 = await start(l.code, BAO);
    const first = await j(r1);
    const before = await attemptRow(first.attemptId);
    h.clock.now = new Date(h.clock.now.getTime() + 10 * 60_000);
    try {
      const r2 = await start(l.code, { ...BAO, phone: "+84987654321", name: "Tên Khác" });
      expect(r2.status).toBe(200);
      expect(await j(r2)).toEqual({ attemptId: first.attemptId, resumed: true });
      const after = await attemptRow(first.attemptId);
      expect(after.deadlineAt!.getTime()).toBe(before.deadlineAt!.getTime());
      expect(after.startedAt.getTime()).toBe(before.startedAt.getTime());
      // Cookie cũ còn dùng được 60 giây sau lần xoay (hai lần start đồng thời), rồi mới hết (xem guest-token.test.ts).
      h.clock.now = new Date(h.clock.now.getTime() + 61_000);
      expect((await j(await state(l.code, guestCookie(r1)))).mine).toBeNull();
      const s = await j(await state(l.code, guestCookie(r2)));
      expect(s.mine).toMatchObject({ state: "in_progress", attemptId: first.attemptId });
      expect(await h.db.select().from(guests).where(eq(guests.linkId, l.id))).toHaveLength(1);
      // Tên không bị ghi đè khi vào lại.
      const [g] = await h.db.select().from(guests).where(eq(guests.linkId, l.id));
      expect(g!.name).toBe("Trần Gia Bảo");
    } finally {
      h.clock.now = new Date(h.clock.now.getTime() - 10 * 60_000);
    }
  });

  it("cookie for one link does not work on another link", async () => {
    const l1 = await link();
    const l2 = await link();
    const r = await start(l1.code, BAO);
    expect((await j(await state(l2.code, guestCookie(r)))).mine).toBeNull();
  });

  it("Review Focus 1: concurrent starts with the same phone -> 1 guest, 1 attempt, 201 + 200", async () => {
    const l = await link();
    const [a, b] = await Promise.all([start(l.code, BAO), start(l.code, { ...BAO, phone: "0987.654.321" })]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const [ja, jb] = [await j(a), await j(b)];
    expect(ja.attemptId).toBe(jb.attemptId);
    const gs = await h.db.select().from(guests).where(eq(guests.linkId, l.id));
    expect(gs).toHaveLength(1);
    const as = await h.db.select().from(attempts).where(eq(attempts.assignmentId, l.assignmentId));
    expect(as).toHaveLength(1);
  });

  it("Review Focus 1: concurrent starts with two phones on an invite link -> 201 + 410 link_used", async () => {
    const l = await link({ kind: "invite" });
    const [a, b] = await Promise.all([start(l.code, BAO), start(l.code, { ...BAO, phone: "0912345678" })]);
    expect([a.status, b.status].sort()).toEqual([201, 410]);
    const loser = a.status === 410 ? a : b;
    expect((await j(loser)).error).toBe("link_used");
    expect(await h.db.select().from(guests).where(eq(guests.linkId, l.id))).toHaveLength(1);
    expect(await h.db.select().from(attempts).where(eq(attempts.assignmentId, l.assignmentId))).toHaveLength(1);
  });

  it("invite link: second phone 410 while first is in progress; after submit stranger sees used", async () => {
    const l = await link({ kind: "invite" });
    const r1 = await start(l.code, BAO);
    expect(r1.status).toBe(201);
    let r2 = await start(l.code, { ...BAO, phone: "0912345678" });
    expect(r2.status).toBe(410);
    expect((await j(r2)).error).toBe("link_used");
    expect((await j(await state(l.code))).link.status).toBe("open");
    await submitAttempt(h.db, await attemptRow((await j(r1)).attemptId), h.clock.now);
    expect((await j(await state(l.code))).link.status).toBe("used");
    r2 = await start(l.code, { ...BAO, phone: "0912345678" });
    expect((await j(r2)).error).toBe("link_used");
    // Khách đầu nhập lại SĐT: vẫn là "đã làm rồi", không phải 410.
    expect((await start(l.code, BAO)).status).toBe(409);
  });

  it("expired link -> 410 link_expired; locked -> 410 link_locked; in-progress guest still resumes", async () => {
    const past = await link({ expiresAt: new Date("2026-12-01T00:00:00Z") });
    let r = await start(past.code, BAO);
    expect(r.status).toBe(410);
    expect((await j(r)).error).toBe("link_expired");
    expect((await j(await state(past.code))).link.status).toBe("expired");

    const l = await link();
    const r1 = await start(l.code, BAO);
    await h.db.update(guestLinks).set({ lockedAt: h.clock.now }).where(eq(guestLinks.id, l.id));
    r = await start(l.code, { ...BAO, phone: "0912345678" });
    expect(r.status).toBe(410);
    expect((await j(r)).error).toBe("link_locked");
    r = await start(l.code, BAO);
    expect(r.status).toBe(200);
    expect((await j(r)).attemptId).toBe((await j(r1)).attemptId);
  });

  it("expired attempt is finalized on access; restarting the same phone gives 409", async () => {
    const l = await link();
    const r1 = await start(l.code, BAO);
    const { attemptId } = await j(r1);
    const saved = h.clock.now;
    h.clock.now = new Date(saved.getTime() + 91 * 60_000);
    try {
      const r = await start(l.code, BAO);
      expect(r.status).toBe(409);
      const a = await attemptRow(attemptId);
      expect(a).toMatchObject({ status: "submitted", autoSubmitted: true });
      expect((await j(await state(l.code, guestCookie(r1)))).mine.state).toBe("submitted");
    } finally {
      h.clock.now = saved;
    }
  });

  it("Review Focus 5: bad input -> 400 invalid_body", async () => {
    const l = await link();
    for (const body of [
      { ...BAO, name: "x".repeat(5000) },
      { ...BAO, name: "A" },
      { ...BAO, name: "   A  " },
      { ...BAO, name: "x".repeat(81) },
      { ...BAO, name: "Bảo\u0000" },
      { ...BAO, name: "Bảo\nX" },
      { ...BAO, phone: "12345" },
      { ...BAO, phone: 987654321 },
      { ...BAO, grade: "x".repeat(21) },
      { ...BAO, school: "x".repeat(121) },
      { ...BAO, school: "a\u007fb" },
      { ...BAO, grade: 12 },
      { name: "Trần Bảo" },
    ]) {
      const r = await start(l.code, body);
      expect(r.status, JSON.stringify(body).slice(0, 60)).toBe(400);
      expect((await j(r)).error).toBe("invalid_body");
    }
    expect((await h.req("POST", `/public/k/${l.code}/start`, { raw: "not json", type: "application/json", headers: freshIp() })).status).toBe(400);
    expect(await h.db.select().from(guests).where(eq(guests.linkId, l.id))).toHaveLength(0);
    // Tên chứa HTML được lưu nguyên văn (hiển thị an toàn là việc của web).
    const r = await start(l.code, { ...BAO, name: "<img src=x onerror=alert(1)>", school: "", grade: "" });
    expect(r.status).toBe(201);
    const [g] = await h.db.select().from(guests).where(and(eq(guests.linkId, l.id)));
    expect(g).toMatchObject({ name: "<img src=x onerror=alert(1)>", school: null, grade: null });
  });

  it("61st start from one IP within an hour -> 429", async () => {
    const l = await link();
    const ip = { "cf-connecting-ip": "203.0.113.77" };
    for (let i = 0; i < LIMITS.guestStart.max; i++) {
      // mỗi lần một SĐT khác nhau: hạn mức theo (link, SĐT) là 5/giờ nên không dùng lại một số
      const r = await start(l.code, { ...BAO, phone: `0987654${String(i).padStart(3, "0")}` }, { headers: ip });
      expect(r.status).not.toBe(429);
    }
    const r = await start(l.code, BAO, { headers: ip });
    expect(r.status).toBe(429);
    expect((await j(r)).error).toBe("too_many_attempts");
    expect(r.headers.get("retry-after")).not.toBeNull();
    expect((await start(l.code, BAO)).status).toBe(201);
  });

  it("rate-limited start is rejected before any expired-attempt finalisation", async () => {
    const l = await link({ durationMinutes: 10 });
    const g = await start(l.code, { ...BAO, phone: "0911222333" });
    expect(g.status).toBe(201);
    const { attemptId } = await j(g);
    const ip = { "cf-connecting-ip": "203.0.113.88" };
    for (let i = 0; i < LIMITS.guestStart.max; i++) await start(l.code, { ...BAO, phone: "0911222333" }, { headers: ip });
    const saved = h.clock.now;
    h.clock.now = new Date(saved.getTime() + 40 * 60_000);
    try {
      expect((await start(l.code, BAO, { headers: ip })).status).toBe(429);
      expect((await attemptRow(attemptId)).status).toBe("in_progress");
      expect((await state(l.code)).status).toBe(200); // lời gọi khác chốt lượt quá giờ
      expect((await attemptRow(attemptId)).status).toBe("submitted");
    } finally {
      h.clock.now = saved;
    }
  });

  it("strips invisible / bidi characters from names; too short afterwards -> 400", async () => {
    const l = await link();
    const r = await start(l.code, { ...BAO, phone: "0911000001", name: "\u202eTrần\u200b Gia\u0085 Bảo\ufeff\u2066\u2028\u2029\u00ad\u2060\u180e" });
    expect(r.status).toBe(201);
    const [g] = await h.db.select().from(guests).where(and(eq(guests.linkId, l.id)));
    expect(g!.name).toBe("Trần Gia Bảo");
    for (const name of ["\u200b\u200b\u200bA", "\u202e\u202eA\u2069", "A\u009f"]) {
      const bad = await start(l.code, { ...BAO, phone: "0911000002", name });
      expect(bad.status, JSON.stringify(name)).toBe(400);
    }
  });

  it("start on unknown code -> 404 link_not_found", async () => {
    const r = await start("nope-nope-1", BAO);
    expect(r.status).toBe(404);
    expect((await j(r)).error).toBe("link_not_found");
  });

  it("limits are configured as specified", () => {
    expect(LIMITS.guestMiss).toEqual({ prefix: "guest:miss:ip", max: 30, windowMs: 15 * 60_000 });
    expect(LIMITS.guestStart).toEqual({ prefix: "guest:start:ip", max: 60, windowMs: 60 * 60_000 });
    expect(LIMITS.guestCallback).toEqual({ prefix: "guest:cb:ip", max: 10, windowMs: 60 * 60_000 });
  });
});
