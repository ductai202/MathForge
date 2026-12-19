import { parseCsv } from "@ttc/core";
import { eq } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";
import { attempts, users } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedStudent, seedSubmittedAttempt } from "./helpers";

let h: Harness;
let TA: { id: string; cookie: string };
let TB: { id: string; cookie: string };
let examId: string;
let examCode: string;
let n = 0;
const ago = (min: number) => new Date(h.clock.now.getTime() - min * 60_000);
const ans = (number: number, response: unknown, correct: boolean, points: number) => ({ number, response, correct, points });

const SCORE_HEADER = ["#", "Học sinh", "Mã HS", "Điểm", "Điểm tối đa", "Thang 10", "Thời gian (phút)", "Nộp lúc", "Tự nộp", "Câu 1", "Câu 2", "Câu 3"];

/** Ô của một sheet: "A1" -> { t: "s" | "n", v }. */
function cellsOf(xml: string): Map<string, { t: "s" | "n"; v: string }> {
  const out = new Map<string, { t: "s" | "n"; v: string }>();
  const unx = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?: t="inlineStr")?>(?:<is><t[^>]*>([\s\S]*?)<\/t><\/is>|<v>([^<]*)<\/v>)<\/c>/g)) {
    out.set(m[1]!, m[2] !== undefined ? { t: "s", v: unx(m[2]) } : { t: "n", v: m[3]! });
  }
  return out;
}
function openXlsx(buf: ArrayBuffer) {
  const files = unzipSync(new Uint8Array(buf));
  const wb = strFromU8(files["xl/workbook.xml"]!);
  const names = [...wb.matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]!);
  const sheets = names.map((_, i) => strFromU8(files[`xl/worksheets/sheet${i + 1}.xml`]!));
  return { files, names, sheets };
}

beforeAll(async () => {
  h = await createHarness();
  TA = await h.login();
  TB = await h.login();
  examCode = `e2e-exp-${++n}`;
  const { examId: id } = await j(await h.req("POST", "/exams/import", { cookie: TA.cookie, body: makeBundle(examCode) }));
  await h.req("POST", `/exams/${id}/publish?force=true`, { cookie: TA.cookie });
  examId = id;
});

async function scoresFixture() {
  const s1 = await seedStudent(h.db, { name: "Nguyễn Minh Anh" });
  const s2 = await seedStudent(h.db, { name: "=1+1" });
  const s3 = await seedStudent(h.db, { name: "Trần Chưa Làm" });
  const cls = await seedClass(h.db, TA.id, {
    code: `EX${++n}`,
    members: [s1, s2, s3].map((s) => ({ userId: s.id, status: "active" as const })),
  });
  const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
  // s1: hai bài, bài 2 cao hơn (được tính). s2: một bài tự nộp, bỏ trống câu 3.
  await seedSubmittedAttempt(h.db, {
    assignmentId: a.id, studentId: s1.id, attemptNo: 1, score: 1, maxScore: 3, submittedAt: ago(50),
    answers: [ans(1, { choice: "A" }, false, 0), ans(2, { tf: [true, true, true, true] }, false, 0.25), ans(3, { text: "-3" }, true, 1)],
  });
  await seedSubmittedAttempt(h.db, {
    assignmentId: a.id, studentId: s1.id, attemptNo: 2, score: 2.5, maxScore: 3, startedAt: ago(40), submittedAt: ago(20),
    answers: [ans(1, { choice: "B" }, true, 1), ans(2, { tf: [true, false, true, true] }, false, 0.5), ans(3, { text: "-3" }, true, 1)],
  });
  await seedSubmittedAttempt(h.db, {
    assignmentId: a.id, studentId: s2.id, score: 1, maxScore: 3, submittedAt: ago(10), autoSubmitted: true,
    answers: [ans(1, { choice: "B" }, true, 1), ans(2, { tf: [false, true, false, true] }, false, 0), ans(3, { text: "" }, false, 0)],
  });
  return { a, cls, s1, s2, s3 };
}

describe("GET /assignments/:id/export", () => {
  it("csv: BOM, header order, formula-prefixed name, unsubmitted row, no-store + filename", async () => {
    const { a } = await scoresFixture();
    const res = await h.req("GET", `/assignments/${a.id}/export?format=csv`, { cookie: TA.cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const cd = res.headers.get("content-disposition")!;
    expect(cd).toContain(`filename="bang-diem-${examCode}-20261216.csv"`);
    expect(cd).toContain("filename*=UTF-8''");
    const buf = new Uint8Array(await res.arrayBuffer());
    expect([...buf.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(buf);
    expect(text).toContain("\r\n");
    const rows = parseCsv(text);
    expect(rows[0]).toEqual(SCORE_HEADER);
    expect(rows).toHaveLength(4);
    const [r1, r2, r3] = rows.slice(1);
    expect(r1!.slice(0, 9)).toEqual(["1", "Nguyễn Minh Anh", expect.any(String), "2.5", "3", "8.3", "20", "16/12/2026 16:40", ""]);
    expect(r1!.slice(9)).toEqual(["1", "0.5", "1"]);
    expect(r2![1]).toBe("'=1+1");
    expect(r2![8]).toBe("Có");
    expect(r2!.slice(9)).toEqual(["1", "0", ""]); // câu 3 bỏ trống -> ô trống
    expect(r3![0]).toBe("");
    expect(r3![3]).toBe("");
    expect(r3![7]).toBe("Chưa làm");
  });

  it("xlsx (default): two sheets, D2 is the top score, question sheet matches question-stats", async () => {
    const { a, s1 } = await scoresFixture();
    const res = await h.req("GET", `/assignments/${a.id}/export`, { cookie: TA.cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const cd = res.headers.get("content-disposition")!;
    expect(cd).toContain(`filename="bang-diem-${examCode}-20261216.xlsx"`);
    expect(cd).toContain(`filename*=UTF-8''bang-diem-${examCode}-20261216.xlsx`);
    const { files, names, sheets } = openXlsx(await res.arrayBuffer());
    expect(names).toEqual(["Bảng điểm", "Thống kê câu"]);
    for (const f of Object.values(files)) expect(strFromU8(f)).not.toMatch(/<f[\s>]/);
    const s = cellsOf(sheets[0]!);
    expect(s.get("D2")).toEqual({ t: "n", v: "2.5" });
    expect(s.get("B3")).toEqual({ t: "s", v: "=1+1" }); // XLSX giữ nguyên chữ, dạng inlineStr
    const [u] = await h.db.select({ username: users.username }).from(users).where(eq(users.id, s1.id));
    expect(s.get("C2")).toEqual({ t: "s", v: u!.username });

    const qs = await j(await h.req("GET", `/assignments/${a.id}/question-stats`, { cookie: TA.cookie }));
    const q = cellsOf(sheets[1]!);
    expect(["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1", "I1"].map((k) => q.get(k)?.v)).toEqual([
      "Câu", "Loại", "Chuyên đề", "Mức độ", "Số bài", "Đúng", "Bỏ trống", "% đúng", "Sai nhiều nhất",
    ]);
    expect(q.get("A2")).toEqual({ t: "n", v: "1" });
    expect(q.get("H2")).toEqual({ t: "n", v: String(qs.questions.find((x: { number: number }) => x.number === 1).pctCorrect) });
    expect(q.get("E2")).toEqual({ t: "n", v: "2" });
  });

  it("finalizes expired in-progress attempts before exporting", async () => {
    const st = await seedStudent(h.db, { name: "Hết giờ" });
    const cls = await seedClass(h.db, TA.id, { code: `EX${++n}`, members: [{ userId: st.id, status: "active" }] });
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    const at = await seedSubmittedAttempt(h.db, {
      assignmentId: a.id, studentId: st.id, score: 0, maxScore: 3, status: "in_progress", startedAt: ago(60), submittedAt: ago(60),
      answers: [ans(1, { choice: "B" }, true, 1)],
    });
    await h.db.update(attempts).set({ deadlineAt: ago(30) }).where(eq(attempts.id, at.id));
    const rows = parseCsv(await (await h.req("GET", `/assignments/${a.id}/export?format=csv`, { cookie: TA.cookie })).text());
    expect(rows[1]![7]).not.toBe("Chưa làm");
    expect(rows[1]![8]).toBe("Có");
    const [row] = await h.db.select().from(attempts).where(eq(attempts.id, at.id));
    expect(row!.status).toBe("submitted");
  });

  it("300 attempts x 60 questions: export completes quickly with correct per-question cells (blank computed in SQL)", async () => {
    const code = `e2e-exp-big-${++n}`;
    const bundle = makeBundle(code);
    const big = {
      ...bundle,
      groups: [],
      questions: Array.from({ length: 60 }, (_, k) => ({
        number: k + 1, type: "short_answer", content: [{ type: "text", text: `Câu ${k + 1}` }], answer: "1", tags: [],
      })),
    };
    const imp = await j(await h.req("POST", "/exams/import", { cookie: TA.cookie, body: big }));
    expect(imp.examId, JSON.stringify(imp)).toBeTruthy();
    await h.req("POST", `/exams/${imp.examId}/publish?force=true`, { cookie: TA.cookie });
    const students = [];
    for (let i = 0; i < 300; i++) students.push(await seedStudent(h.db, { name: `HS ${String(i).padStart(3, "0")}` }));
    const cls = await seedClass(h.db, TA.id, {
      code: `EX${++n}`,
      members: students.map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const a = await seedAssignment(h.db, { examId: imp.examId, teacherId: TA.id, classId: cls.id });
    const responseFor = (i: number, q: number): unknown => {
      switch ((i + q) % 5) {
        case 0: return { choice: "A" };
        case 1: return { tf: [null, null, null, null] };
        case 2: return { text: "x" };
        case 3: return { text: "  " };
        default: return null;
      }
    };
    const isBlankFor = (i: number, q: number) => [1, 3, 4].includes((i + q) % 5);
    for (let i = 0; i < 300; i++) {
      await seedSubmittedAttempt(h.db, {
        assignmentId: a.id, studentId: students[i]!.id, score: 1, maxScore: 60, submittedAt: ago(5),
        answers: Array.from({ length: 60 }, (_, k) => ({
          number: k + 1, response: responseFor(i, k + 1), correct: true, points: (k % 3) + 1,
        })),
      });
    }
    const t0 = Date.now();
    const res = await h.req("GET", `/assignments/${a.id}/export?format=csv`, { cookie: TA.cookie });
    const text = await res.text();
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(res.status).toBe(200);
    const rows = parseCsv(text);
    expect(rows.length).toBe(301);
    expect(rows[0]!.length).toBe(9 + 60);
    const byName = new Map(rows.slice(1).map((r) => [r[1]!, r]));
    for (const i of [0, 1, 2, 149, 299]) {
      const r = byName.get(`HS ${String(i).padStart(3, "0")}`)!;
      for (let q = 1; q <= 60; q++) expect(r[8 + q], `student ${i} q${q}`).toBe(isBlankFor(i, q) ? "" : String(((q - 1) % 3) + 1));
    }
  }, 120_000);

  it("bad format 400, other teacher 404, student 403, must-change 403, anonymous 401", async () => {
    const { a } = await scoresFixture();
    const bad = await h.req("GET", `/assignments/${a.id}/export?format=pdf`, { cookie: TA.cookie });
    expect(bad.status).toBe(400);
    expect((await j(bad)).error).toBe("invalid_query");
    const r = await h.req("GET", `/assignments/${a.id}/export`, { cookie: TB.cookie });
    expect(r.status).toBe(404);
    expect((await j(r)).error).toBe("not_found");
    expect((await h.req("GET", `/assignments/nope/export`, { cookie: TA.cookie })).status).toBe(404);
    const st = await seedStudent(h.db, { password: "pw-export-123" });
    const stCookie = await h.loginWith(st.username, st.password);
    expect((await h.req("GET", `/assignments/${a.id}/export`, { cookie: stCookie })).status).toBe(403);
    const mc = await seedStudent(h.db, { password: "pw-export-456", mustChange: true });
    const mcCookie = await h.loginWith(mc.username, mc.password);
    const mr = await h.req("GET", `/assignments/${a.id}/export`, { cookie: mcCookie });
    expect(mr.status).toBe(403);
    expect((await j(mr)).error).toBe("must_change_password");
    expect((await h.req("GET", `/assignments/${a.id}/export`)).status).toBe(401);
  });
});

describe("GET /classes/:id/export", () => {
  async function rosterFixture(phone = "0912345678") {
    const code = `LX${++n}`;
    const s1 = await seedStudent(h.db, { name: "Lê Có Số", phone });
    const s2 = await seedStudent(h.db, { name: "Phạm Chờ Duyệt" });
    const s3 = await seedStudent(h.db, { name: "Bị Từ Chối" });
    await h.db.update(users).set({ school: "THPT Chu Văn An", grade: "12A1", lastLoginAt: new Date("2026-12-15T01:05:00Z") }).where(eq(users.id, s1.id));
    const cls = await seedClass(h.db, TA.id, {
      code,
      members: [
        { userId: s1.id, status: "active" },
        { userId: s2.id, status: "pending" },
        { userId: s3.id, status: "rejected" },
      ],
    });
    return { cls, code };
  }

  it("xlsx: phone stays a string with leading 0, rejected excluded, filename", async () => {
    const { cls, code } = await rosterFixture();
    const res = await h.req("GET", `/classes/${cls.id}/export`, { cookie: TA.cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const cd = res.headers.get("content-disposition")!;
    expect(cd).toContain(`filename="lop-${code.toLowerCase()}-20261216.xlsx"`);
    expect(cd).toContain("filename*=UTF-8''");
    const { names, sheets } = openXlsx(await res.arrayBuffer());
    expect(names).toEqual(["Danh sách lớp"]);
    const c = cellsOf(sheets[0]!);
    expect(["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1", "I1"].map((k) => c.get(k)?.v)).toEqual([
      "Họ tên", "Mã HS", "SĐT", "Trường", "Lớp", "Trạng thái", "Bài đã nộp", "Điểm TB /10", "Đăng nhập gần nhất",
    ]);
    expect(c.get("A2")).toEqual({ t: "s", v: "Lê Có Số" });
    expect(c.get("C2")).toEqual({ t: "s", v: "0912 345 678" });
    expect(sheets[0]).toContain('<c r="C2" t="inlineStr"><is><t>0912 345 678</t></is></c>');
    expect(c.get("D2")?.v).toBe("THPT Chu Văn An");
    expect(c.get("E2")?.v).toBe("12A1");
    expect(c.get("F2")?.v).toBe("Đang học");
    expect(c.get("G2")).toEqual({ t: "n", v: "0" });
    expect(c.get("I2")?.v).toBe("15/12/2026 08:05");
    expect(c.get("A3")?.v).toBe("Phạm Chờ Duyệt");
    expect(c.get("F3")?.v).toBe("Chờ duyệt");
    expect(sheets[0]).not.toContain("Bị Từ Chối");
  });

  it("csv works; bad format 400; teacher B 404", async () => {
    const { cls } = await rosterFixture("0987654321");
    const res = await h.req("GET", `/classes/${cls.id}/export?format=csv`, { cookie: TA.cookie });
    expect(res.status).toBe(200);
    const rows = parseCsv(await res.text());
    expect(rows[1]![2]).toBe("0987 654 321");
    expect(rows).toHaveLength(3);
    const bad = await h.req("GET", `/classes/${cls.id}/export?format=pdf`, { cookie: TA.cookie });
    expect(bad.status).toBe(400);
    expect((await j(bad)).error).toBe("invalid_query");
    const r = await h.req("GET", `/classes/${cls.id}/export`, { cookie: TB.cookie });
    expect(r.status).toBe(404);
    expect((await j(r)).error).toBe("not_found");
  });
});
