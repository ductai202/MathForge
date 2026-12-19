import { beforeAll, describe, expect, it } from "vitest";
import { createHarness, deepKeys, guestCookie, makeBundle, type Harness } from "./harness";
import { j } from "./helpers";

const T0 = new Date("2026-12-16T10:00:00Z");
const MIN = 60_000;
const DAY = 86_400_000;
const FORBIDDEN = ["answer", "accept", "solution", "videoUrl", "phone"];
const PHONE_DIGITS = ["0987654321", "987654321", "0912345678", "912345678"];

/** Hành trình P3 trọn vẹn: link công khai + link mời, vào lại giữa bài, tự chốt, gọi lại, hết hạn, cách ly giáo viên. */
describe("P3 journey (end to end)", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    h.clock.now = new Date(T0);
  });

  it("links -> guests start/resume/submit -> callback -> expiry -> isolation -> overview", async () => {
    const { req } = h;
    const at = (ms: number) => (h.clock.now = new Date(T0.getTime() + ms));
    /** Mọi body gửi cho khách 1 và khách 2 (kiểm tra bí mật ở bước 6). */
    const guestPayloads: unknown[] = [];
    const ip = (n: number) => ({ "cf-connecting-ip": `203.0.113.${n}` });
    const g = async (res: Response) => {
      const text = await res.clone().text();
      const body = text ? JSON.parse(text) : null;
      guestPayloads.push(body);
      return body;
    };

    // 1. Giáo viên A import + publish, lưu CTA kèm Zalo.
    const A = await h.login({ username: "thay-long", password: "mat-khau-that-dai" });
    const imp = await req("POST", "/exams/import", { cookie: A.cookie, body: makeBundle("e2e-p3") });
    expect(imp.status).toBe(201);
    const { examId } = await j(imp);
    expect((await req("POST", `/exams/${examId}/publish?force=true`, { cookie: A.cookie })).status).toBe(200);
    const set = await req("PUT", "/teacher/settings", {
      cookie: A.cookie,
      body: {
        displayName: "Thầy Long",
        cta: { title: "Tăng điểm trong 8 tuần?", body: "Thầy gọi tư vấn miễn phí.", zaloUrl: "https://zalo.me/0900000000", facebookUrl: "" },
        defaults: { shuffle: true, revealAfterDue: true, autoApprove: false },
      },
    });
    expect(set.status).toBe(200);
    expect((await j(set)).cta.zaloUrl).toBe("https://zalo.me/0900000000");

    // 2. Link công khai P (không hiện đáp án, hết hạn sau 1 ngày) và link mời M (hiện đáp án).
    const pRes = await req("POST", "/guest-links", {
      cookie: A.cookie,
      body: { examId, name: "Test HSA tháng 12", kind: "public", showAnswers: false, expiresAt: new Date(T0.getTime() + DAY).toISOString() },
    });
    expect(pRes.status).toBe(201);
    const P = await j(pRes);
    expect(P.code).toMatch(/^test-hsa-thang-12-[a-z0-9]{4}$/);
    expect(P.status).toBe("open");
    const mRes = await req("POST", "/guest-links", {
      cookie: A.cookie,
      body: { examId, name: "Mời Bảo", kind: "invite", showAnswers: true, expiresAt: new Date(T0.getTime() + 7 * DAY).toISOString() },
    });
    expect(mRes.status).toBe(201);
    const M = await j(mRes);
    expect(M.code).toMatch(/^m-[A-Za-z0-9]{8}$/);

    // 3. Khách 1 mở P?src=fb-thang12, bắt đầu, lưu 2 câu, mất cookie, bắt đầu lại bằng SĐT kiểu khác.
    const state1 = await g(await req("GET", `/public/k/${P.code}`, { headers: ip(1) }));
    expect(state1.link).toMatchObject({ status: "open", kind: "public", questionCount: 3, durationMinutes: 90 });
    expect(state1.link.cta.title).toBe("Tăng điểm trong 8 tuần?");
    expect(state1.mine).toBeNull();
    const s1 = await req("POST", `/public/k/${P.code}/start`, {
      headers: ip(1),
      body: { name: "Khách Một", phone: "0987 654 321", grade: "12", school: "THPT Demo", src: "fb-thang12" },
    });
    expect(s1.status).toBe(201);
    const s1b = await g(s1);
    expect(s1b.resumed).toBe(false);
    const att1 = s1b.attemptId as string;
    let c1 = guestCookie(s1);
    const v1 = await g(await req("GET", `/public/k/${P.code}/attempt`, { cookie: c1, headers: ip(1) }));
    expect(v1.attempt.id).toBe(att1);
    const deadline1 = v1.attempt.deadlineAt as string;
    expect(deadline1).toBe(new Date(T0.getTime() + 90 * MIN).toISOString());
    at(5 * MIN);
    const sv = await req("PUT", `/public/k/${P.code}/answers`, {
      cookie: c1,
      headers: ip(1),
      body: { answers: [{ number: 1, response: { choice: "B" } }, { number: 3, response: { text: "-3" } }] },
    });
    expect(sv.status).toBe(200);
    await g(sv);

    // Mất cookie: không có cookie thì không vào được bài.
    expect((await req("GET", `/public/k/${P.code}/attempt`, { headers: ip(1) })).status).toBe(401);
    at(10 * MIN);
    const r1 = await req("POST", `/public/k/${P.code}/start`, {
      headers: ip(1),
      body: { name: "Khách Một", phone: "+84987654321", grade: "12" },
    });
    expect(r1.status).toBe(200);
    expect(await g(r1)).toEqual({ attemptId: att1, resumed: true });
    const oldCookie = c1;
    c1 = guestCookie(r1);
    expect(c1).not.toBe(oldCookie);
    // Cookie cũ còn dùng được 60 giây sau lần xoay (hai lần start đồng thời); sau đó mới là 401.
    const tNow = h.clock.now;
    h.clock.now = new Date(tNow.getTime() + 61_000);
    expect((await req("GET", `/public/k/${P.code}/attempt`, { cookie: oldCookie, headers: ip(1) })).status).toBe(401);
    h.clock.now = tNow;
    const v1b = await g(await req("GET", `/public/k/${P.code}/attempt`, { cookie: c1, headers: ip(1) }));
    expect(v1b.attempt.id).toBe(att1);
    expect(v1b.attempt.deadlineAt).toBe(deadline1);
    const saved = Object.fromEntries(v1b.answers.map((a: any) => [a.number, a.response]));
    expect(saved).toEqual({ 1: { choice: "B" }, 3: { text: "-3" } });
    const sub1 = await req("POST", `/public/k/${P.code}/submit`, { cookie: c1, headers: ip(1) });
    expect(sub1.status).toBe(200);
    const sub1b = await g(sub1);
    expect(sub1b).toMatchObject({ status: "submitted", autoSubmitted: false });
    const res1 = await req("GET", `/public/k/${P.code}/result`, { cookie: c1, headers: ip(1) });
    expect(res1.status).toBe(200);
    const res1b = await g(res1);
    expect(res1b.result.reveal).toBe("score_only");
    expect(res1b.result.questions).toEqual([]);
    expect(res1b.cta.zaloUrl).toBe("https://zalo.me/0900000000");
    expect(res1b.callbackRequested).toBe(false);
    expect(typeof res1b.level).toBe("string");
    const g1row = (await j(await req("GET", "/teacher/guests", { cookie: A.cookie }))).rows.find((r: any) => r.attemptId === att1);
    expect(g1row).toMatchObject({ name: "Khách Một", src: "fb-thang12", status: "new", score: sub1b.score, linkName: "Test HSA tháng 12" });
    const guest1Id = g1row.id as string;

    // 4. Khách 1 bắt đầu lần nữa (SĐT gõ kiểu thứ ba): 409 kèm SĐT che.
    const again = await req("POST", `/public/k/${P.code}/start`, { headers: ip(1), body: { name: "Khách Một", phone: "0987.654.321" } });
    expect(again.status).toBe(409);
    const againB = await g(again);
    expect(againB).toMatchObject({ error: "already_submitted", maskedPhone: "0987 xxx 321" });
    // Mở lại link bằng cookie: trạng thái "đã làm".
    const st1 = await g(await req("GET", `/public/k/${P.code}`, { cookie: c1, headers: ip(1) }));
    expect(st1.mine).toMatchObject({ state: "submitted", attemptId: att1, maskedPhone: "0987 xxx 321" });

    // 5. Khách 2 làm P rồi bỏ dở; +91 phút sau khi bắt đầu thì đã tự chốt.
    at(15 * MIN);
    const s2 = await req("POST", `/public/k/${P.code}/start`, { headers: ip(2), body: { name: "Khách Hai", phone: "0912 345 678" } });
    expect(s2.status).toBe(201);
    const att2 = (await g(s2)).attemptId as string;
    const c2 = guestCookie(s2);
    await g(await req("GET", `/public/k/${P.code}/attempt`, { cookie: c2, headers: ip(2) }));
    await g(await req("PUT", `/public/k/${P.code}/answers`, { cookie: c2, headers: ip(2), body: { answers: [{ number: 1, response: { choice: "B" } }] } }));
    at(15 * MIN + 91 * MIN);
    const list5 = await j(await req("GET", "/teacher/guests", { cookie: A.cookie }));
    const g2row = list5.rows.find((r: any) => r.attemptId === att2);
    expect(g2row).toMatchObject({ name: "Khách Hai", src: null, score: 1, submittedAt: new Date(T0.getTime() + 105 * MIN).toISOString() });
    const res2 = await req("GET", `/public/k/${P.code}/result`, { cookie: c2, headers: ip(2) });
    expect(res2.status).toBe(200);
    expect((await g(res2)).result.attempt.autoSubmitted).toBe(true);

    // 6. Bảo mật: không payload nào gửi khách 1/2 có đáp án, lời giải hay SĐT.
    for (const p of guestPayloads) {
      const keys = deepKeys(p);
      for (const k of FORBIDDEN) expect(keys.has(k), `payload khách chứa khoá ${k}: ${JSON.stringify(p).slice(0, 200)}`).toBe(false);
      for (const d of PHONE_DIGITS) expect(JSON.stringify(p) ?? "").not.toContain(d);
    }
    expect(guestPayloads.length).toBeGreaterThanOrEqual(14);

    // 7. Link mời: khách 3 làm và nộp; khách 4 thấy "used", start nhận 410.
    const s3 = await req("POST", `/public/k/${M.code}/start`, { headers: ip(3), body: { name: "Khách Ba", phone: "0933 000 003" } });
    expect(s3.status).toBe(201);
    const c3 = guestCookie(s3);
    await req("PUT", `/public/k/${M.code}/answers`, { cookie: c3, headers: ip(3), body: { answers: [{ number: 1, response: { choice: "B" } }] } });
    expect((await req("POST", `/public/k/${M.code}/submit`, { cookie: c3, headers: ip(3) })).status).toBe(200);
    const st4 = await j(await req("GET", `/public/k/${M.code}`, { headers: ip(4) }));
    expect(st4.link.status).toBe("used");
    expect(st4.mine).toBeNull();
    const s4 = await req("POST", `/public/k/${M.code}/start`, { headers: ip(4), body: { name: "Khách Bốn", phone: "0944 000 004" } });
    expect(s4.status).toBe(410);
    expect(await j(s4)).toEqual({ error: "link_used" });
    const res3 = await j(await req("GET", `/public/k/${M.code}/result`, { cookie: c3, headers: ip(3) }));
    expect(res3.result.reveal).toBe("full");
    expect(res3.result.questions.find((q: any) => q.number === 1)).toMatchObject({ answer: "B", correct: true });

    // 8. Khách 1 bấm "Gọi lại tư vấn cho tôi"; A thấy ở bộ lọc "Muốn tư vấn", đánh dấu đã gọi.
    expect((await req("POST", `/public/k/${P.code}/callback`, { cookie: c1, headers: ip(1) })).status).toBe(204);
    expect((await j(await req("GET", `/public/k/${P.code}/result`, { cookie: c1, headers: ip(1) }))).callbackRequested).toBe(true);
    const wants = await j(await req("GET", "/teacher/guests?status=wants_callback", { cookie: A.cookie }));
    expect(wants.rows.map((r: any) => r.id)).toEqual([guest1Id]);
    expect(wants.rows[0].phone).toBe("0987 654 321");
    expect(wants.rows[0].callbackRequestedAt).toBeTruthy();
    const patched = await req("PATCH", `/teacher/guests/${guest1Id}`, { cookie: A.cookie, body: { status: "called_enrolled" } });
    expect(patched.status).toBe(200);
    expect((await j(patched)).status).toBe("called_enrolled");
    // Gọi lại lần nữa không ghi đè trạng thái đã gọi.
    await req("POST", `/public/k/${P.code}/callback`, { cookie: c1, headers: ip(1) });
    expect((await j(await req("GET", "/teacher/guests?status=wants_callback", { cookie: A.cookie }))).rows).toEqual([]);

    // 9. Qua hạn của P: SĐT mới nhận 410 link_expired, danh sách link ghi "expired"; khách 1 vẫn xem kết quả.
    at(DAY + MIN);
    const s5 = await req("POST", `/public/k/${P.code}/start`, { headers: ip(5), body: { name: "Khách Năm", phone: "0955 000 005" } });
    expect(s5.status).toBe(410);
    expect(await j(s5)).toEqual({ error: "link_expired" });
    const links = await j(await req("GET", "/guest-links", { cookie: A.cookie }));
    expect(links.find((l: any) => l.id === P.id).status).toBe("expired");
    expect(links.find((l: any) => l.id === M.id).status).toBe("used");
    expect((await req("GET", `/public/k/${P.code}/result`, { cookie: c1, headers: ip(1) })).status).toBe(200);

    // 10. Cách ly: giáo viên B không thấy gì của A.
    const B = await h.login({ username: "thay-khac", password: "mat-khau-khac-dai" });
    expect(await j(await req("GET", "/guest-links", { cookie: B.cookie }))).toEqual([]);
    const bGuests = await j(await req("GET", "/teacher/guests", { cookie: B.cookie }));
    expect(bGuests.rows).toEqual([]);
    expect(bGuests.counts).toEqual({ all: 0, wants_callback: 0, new: 0 });
    expect((await req("PATCH", `/teacher/guests/${guest1Id}`, { cookie: B.cookie, body: { status: "called_pending" } })).status).toBe(404);
    expect((await req("GET", `/attempts/${att1}/result`, { cookie: B.cookie })).status).toBe(404);
    expect((await req("GET", `/teacher/guests?link=${P.id}`, { cookie: B.cookie })).status).toBe(404);
    expect((await req("POST", `/guest-links/${P.id}/lock`, { cookie: B.cookie })).status).toBe(404);
    // A vẫn xem được bài của khách 1.
    expect((await req("GET", `/attempts/${att1}/result`, { cookie: A.cookie })).status).toBe(200);

    // 11. Tổng quan của A: 3 khách mới trong 7 ngày; bài của khách không tính vào submissions7d.
    const ov = await j(await req("GET", "/teacher/overview", { cookie: A.cookie }));
    expect(ov.guests).toEqual({ new7d: 3, uncontacted: 2 });
    expect(ov.submissions7d).toBe(0);
  });
});
