import { parseCsv } from "@ttc/core";
import { strFromU8, unzipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";
import { attemptAnswers, attempts, guests } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedGuestLink, seedStudent, seedSubmittedAttempt } from "./helpers";

let h: Harness;
let TA: { id: string; cookie: string };
let TB: { id: string; cookie: string };
let examId: string;
let n = 0;
const ago = (min: number) => new Date(h.clock.now.getTime() - min * 60_000);

beforeAll(async () => {
  h = await createHarness();
  TA = await h.login();
  TB = await h.login();
  const res = await h.req("POST", "/exams/import", { cookie: TA.cookie, body: makeBundle(`gx-${++n}`) });
  examId = (await j(res)).examId;
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: TA.cookie });
});

const RESP: Record<number, unknown> = { 1: { choice: "B" }, 2: { tf: [true, false, true, false] }, 3: { text: "-3" } };
type GuestOpts = {
  name?: string; phone?: string; school?: string | null; grade?: string | null; src?: string | null;
  status?: "new" | "wants_callback" | "called_enrolled" | "called_pending";
  score?: number | null; // null: khách chưa nộp
};
/** Khách + attempt trên assignment ẩn của link; `score` số thì đã nộp, đủ 3 câu đúng. */
async function addGuest(link: { id: string; assignmentId: string }, teacherId: string, o: GuestOpts = {}) {
  const [g] = await h.db
    .insert(guests)
    .values({
      linkId: link.id, teacherId, name: o.name ?? "Khách", phone: o.phone ?? `09${String(10000000 + ++n)}`,
      school: o.school ?? null, grade: o.grade ?? null, src: o.src ?? null, status: o.status ?? "new",
      consentAt: ago(120), consentText: "ok", resumeTokenHash: `gx-${++n}`,
    })
    .returning({ id: guests.id });
  const score = o.score === undefined ? 3 : o.score;
  const [a] = await h.db
    .insert(attempts)
    .values({
      assignmentId: link.assignmentId, guestId: g!.id, attemptNo: 1,
      status: score === null ? "in_progress" : "submitted", startedAt: ago(60),
      submittedAt: score === null ? null : ago(50), deadlineAt: score === null ? new Date(h.clock.now.getTime() + 3600_000) : null,
      questionOrder: [1, 2, 3], score, maxScore: 3,
    })
    .returning({ id: attempts.id });
  if (score !== null) {
    await h.db.insert(attemptAnswers).values(
      [1, 2, 3].map((q) => ({ attemptId: a!.id, questionNumber: q, response: RESP[q] as never, correct: true, points: 1, flagged: false })),
    );
  }
  return g!.id;
}

const exp = (q: string, cookie = TA.cookie) => h.req("GET", `/teacher/guests/export${q}`, { cookie });
const csvRows = async (q: string, cookie = TA.cookie) => {
  const res = await exp(`?format=csv${q}`, cookie);
  expect(res.status).toBe(200);
  const buf = new Uint8Array(await res.arrayBuffer());
  expect([...buf.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  return parseCsv(new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf));
};

describe("GET /teacher/guests/export", () => {
  it("csv: BOM, formula-safe names, phone as text, labels, scoped to the teacher", async () => {
    const mine = await seedGuestLink(h.db, TA.id, { examId, name: "Link mine" });
    const theirs = await seedGuestLink(h.db, TB.id, { examId, name: "Link theirs" });
    await addGuest(mine, TA.id, { name: "@admin", phone: "0987654321", school: "THPT A", grade: "12", src: "fb", status: "wants_callback" });
    await addGuest(mine, TA.id, { name: "Người thường", score: null });
    await addGuest(theirs, TB.id, { name: "Khách của B" });
    const res = await exp("?format=csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const cd = res.headers.get("Content-Disposition")!;
    expect(cd).toMatch(/attachment; filename="khach-\d{8}\.csv"; filename\*=UTF-8''khach-\d{8}\.csv/);
    const buf = new Uint8Array(await res.arrayBuffer());
    expect([...buf.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf);
    expect(text).not.toContain("Khách của B");
    expect(text).toContain("\r\n");
    const rows = parseCsv(text);
    expect(rows[0]).toEqual(["Họ tên", "SĐT", "Trường", "Lớp", "Link", "Nguồn (src)", "Điểm", "Điểm tối đa", "Làm lúc", "Trạng thái"]);
    const adm = rows.find((r) => r[0] === "'@admin")!;
    expect(adm.slice(1, 8)).toEqual(["0987 654 321", "THPT A", "12", "Link mine", "fb", "3", "3"]);
    expect(adm[8]).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    expect(adm[9]).toBe("Muốn tư vấn");
    const open = rows.find((r) => r[0] === "Người thường")!;
    expect([open[6], open[7]]).toEqual(["", ""]); // chưa nộp: chưa có điểm
  });

  it("xlsx: phone stays a string, hostile name is inline text with no formula", async () => {
    const l = await seedGuestLink(h.db, TA.id, { examId, name: "Link x" });
    await addGuest(l, TA.id, { name: '=HYPERLINK("http://x","bấm")', phone: "0912345678" });
    const res = await exp("?format=xlsx&link=" + l.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("spreadsheetml");
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(strFromU8(files["xl/workbook.xml"]!)).toContain('name="Danh sách khách"');
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain("=HYPERLINK(");
    expect(sheet).toMatch(/<c r="B2"[^>]*t="inlineStr"><is><t[^>]*>0912 345 678</);
    expect(sheet).toMatch(/<c r="G2"[^>]*><v>3<\/v>/);
  });

  it("csv: hostile name gets the apostrophe prefix", async () => {
    const l = await seedGuestLink(h.db, TA.id, { examId, name: "Link h" });
    await addGuest(l, TA.id, { name: '=HYPERLINK("http://x","bấm")' });
    const rows = await csvRows("&link=" + l.id);
    expect(rows[1]![0]).toBe(`'=HYPERLINK("http://x","bấm")`);
  });

  it("filters by status, link and q like the list", async () => {
    const l1 = await seedGuestLink(h.db, TA.id, { examId, name: "L1" });
    const l2 = await seedGuestLink(h.db, TA.id, { examId, name: "L2" });
    await addGuest(l1, TA.id, { name: "Tư vấn 1", status: "wants_callback" });
    await addGuest(l1, TA.id, { name: "Mới 1" });
    await addGuest(l2, TA.id, { name: "Tư vấn 2", status: "wants_callback", phone: "0933111222" });
    const byStatus = await csvRows("&link=" + l1.id + "&status=wants_callback");
    expect(byStatus.slice(1).map((r) => r[0])).toEqual(["Tư vấn 1"]);
    const byLink = await csvRows("&link=" + l2.id);
    expect(byLink.slice(1).map((r) => r[0])).toEqual(["Tư vấn 2"]);
    const byPhone = await csvRows("&q=0933111");
    expect(byPhone.slice(1).map((r) => r[0])).toEqual(["Tư vấn 2"]);
    const all = await csvRows("&status=wants_callback");
    expect(all.slice(1).every((r) => r[9] === "Muốn tư vấn")).toBe(true);
  });

  it("another teacher's link -> 404; bad format/status/link -> 400/404; students and anonymous refused", async () => {
    const theirs = await seedGuestLink(h.db, TB.id, { examId });
    expect((await exp("?format=csv&link=" + theirs.id)).status).toBe(404);
    expect((await exp("?format=csv&link=nope")).status).toBe(404);
    expect((await exp("?format=pdf")).status).toBe(400);
    expect((await exp("?format=csv&status=zzz")).status).toBe(400);
    const s = await seedStudent(h.db);
    const sCookie = await h.loginWith(s.username, s.password);
    expect((await exp("?format=csv", sCookie)).status).toBe(403);
    expect((await h.req("GET", "/teacher/guests/export?format=csv", {})).status).toBe(401);
  });

  it("finalizes expired guest attempts before exporting", async () => {
    const l = await seedGuestLink(h.db, TA.id, { examId, name: "Link fin", durationMinutes: 5 });
    const [g] = await h.db
      .insert(guests)
      .values({ linkId: l.id, teacherId: TA.id, name: "Bỏ dở", phone: "0944555666", consentAt: ago(300), consentText: "ok", resumeTokenHash: `gx-${++n}` })
      .returning({ id: guests.id });
    await h.db.insert(attempts).values({
      assignmentId: l.assignmentId, guestId: g!.id, attemptNo: 1, status: "in_progress", startedAt: ago(200),
      deadlineAt: ago(190), questionOrder: [1, 2, 3], maxScore: 3,
    });
    const rows = await csvRows("&link=" + l.id);
    expect(rows[1]![6]).toBe("0"); // đã chốt: điểm 0 thay vì trống
  });
});

describe("guest attempts never reach student statistics", () => {
  it("scores, export, question-stats, student stats, roster, bank and overview are unchanged by guest attempts", async () => {
    const s1 = await seedStudent(h.db);
    const s2 = await seedStudent(h.db);
    const cls = await seedClass(h.db, TA.id, {
      code: `GX${++n}`, members: [s1, s2].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const asg = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    const wrong: Record<number, unknown> = { 1: { choice: "A" }, 2: { tf: [true, true, true, true] }, 3: { text: "7" } };
    const a = (num: number, correct: boolean) => ({ number: num, response: correct ? RESP[num] : wrong[num], correct, points: correct ? 1 : 0 });
    await seedSubmittedAttempt(h.db, { assignmentId: asg.id, studentId: s1.id, score: 1, maxScore: 3, submittedAt: ago(30), answers: [a(1, true), a(2, false), a(3, false)] });
    await seedSubmittedAttempt(h.db, { assignmentId: asg.id, studentId: s2.id, score: 0, maxScore: 3, submittedAt: ago(20), answers: [a(1, false), a(2, false), a(3, false)] });

    const snap = async () => {
      const get = async (path: string) => {
        const res = await h.req("GET", path, { cookie: TA.cookie });
        expect(res.status).toBe(200);
        return res.text();
      };
      const bank = await j(await h.req("GET", "/bank/questions?q=", { cookie: TA.cookie }));
      return {
        scores: await get(`/assignments/${asg.id}/scores`),
        exportCsv: await get(`/assignments/${asg.id}/export?format=csv`),
        questionStats: await get(`/assignments/${asg.id}/question-stats`),
        student: await get(`/students/${s1.id}/stats`),
        classDetail: await get(`/classes/${cls.id}`),
        classList: await get(`/classes`),
        // Phần "khách" của tổng quan đổi theo đúng nghĩa; mọi thứ còn lại (học sinh, bài nộp, bài giao) thì không.
        overview: (({ guests: _g, openGuestLinks: _l, ...rest }) => rest)(JSON.parse(await get(`/teacher/overview`))),
        pct: bank.items.map((q: { id: string; pctCorrect: number | null; counted: number }) => [q.id, q.pctCorrect, q.counted]),
      };
    };

    const before = await snap();
    expect(before.pct.some((p: [string, number | null, number]) => p[1] !== null)).toBe(true); // có dữ liệu thật để so sánh

    // Ba khách nộp đủ điểm tối đa, một khách bỏ dở, trên đúng đề này qua link khách.
    const link = await seedGuestLink(h.db, TA.id, { examId, name: "Link excl" });
    for (let i = 0; i < 3; i++) await addGuest(link, TA.id, { score: 3 });
    await addGuest(link, TA.id, { score: null });

    expect(await snap()).toEqual(before);

    // Bài giao ẩn của link khách không mở được qua route bài giao.
    for (const p of ["scores", "question-stats", "export?format=csv"]) {
      expect((await h.req("GET", `/assignments/${link.assignmentId}/${p}`, { cookie: TA.cookie })).status).toBe(404);
    }
    // Và khách vẫn nằm trong danh sách khách.
    const list = await j(await h.req("GET", "/teacher/guests", { cookie: TA.cookie }));
    expect(list.counts.all).toBeGreaterThanOrEqual(4);
  });
});
