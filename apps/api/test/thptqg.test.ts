import { beforeAll, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./harness";
import { j } from "./helpers";
import { seedLibrary, type LibraryFx } from "./library-fixture";

const text = (t: string) => [{ type: "text" as const, text: t }];
const TF = [true, false, true, false];

/** Đề tự bịa kiểu THPTQG: 12 trắc nghiệm 0,25đ; 4 cụm đúng/sai 1đ; 6 trả lời ngắn 0,5đ. */
function bundle(code: string) {
  return {
    format: "ttc-exam/v1",
    exam: { title: `Đề ${code}`, code, durationMinutes: 90, scale: 10 },
    groups: [],
    questions: Array.from({ length: 22 }, (_, i) => i + 1).map((number) =>
      number <= 12
        ? { number, type: "mcq", content: text(`TN ${number}`), choices: ["1", "2", "3", "4"].map(text), answer: "B", points: 0.25 }
        : number <= 16
          ? { number, type: "true_false", content: text(`DS ${number}`), statements: ["a", "b", "c", "d"].map(text), answer: TF, points: 1 }
          : { number, type: "short_answer", content: text(`TLN ${number}`), answer: "5", points: 0.5 }),
  };
}
/** Trả lời đúng `k` ý đầu của cụm đúng/sai. */
const tf = (k: number) => ({ tf: TF.map((v, i) => (i < k ? v : !v)) });

let h: Harness;
let fx: LibraryFx;
let teacher: string;
let student: string;
let examId: string;
let itemId: string;

const get = async (path: string, cookie: string) => j(await h.req("GET", path, { cookie }));
async function start() {
  const r = await h.req("POST", `/me/library/items/${itemId}/attempts`, { cookie: student });
  expect(r.status).toBe(201);
  return (await j(r)).attemptId as string;
}
async function finish(id: string, mcq: number, tfs: number[], short: number) {
  const answers = [
    ...Array.from({ length: 12 }, (_, i) => ({ number: i + 1, response: { choice: i < mcq ? "B" : "A" } })),
    ...tfs.map((k, i) => ({ number: 13 + i, response: tf(k) })),
    ...Array.from({ length: 6 }, (_, i) => ({ number: 17 + i, response: { text: i < short ? "5" : "6" } })),
  ];
  expect((await h.req("PUT", `/attempts/${id}/answers`, { cookie: student, body: { answers } })).status).toBe(200);
  return j(await h.req("POST", `/attempts/${id}/submit`, { cookie: student }));
}

beforeAll(async () => {
  h = await createHarness();
  fx = await seedLibrary(h.db, h.blobs);
  teacher = await h.loginWith(fx.teacherUsername, fx.teacherPassword);
  student = await h.loginWith(fx.users.s10.username, fx.users.s10.password);
  examId = (await j(await h.req("POST", "/exams/import", { cookie: teacher, body: bundle("thptqg-1") }))).examId;
  expect((await h.req("POST", `/exams/${examId}/publish`, { cookie: teacher })).status).toBe(200);
  const r = await h.req("POST", "/catalog/items", { cookie: teacher, body: { nodeId: fx.A1, examId, purpose: "selftest" } });
  expect(r.status).toBe(201);
  itemId = (await j(r)).id;
});

describe("THPTQG mock exam from the library", () => {
  it("keeps parts I, II, III; order survives reload, submit and history; scores 5.35", async () => {
    const id = await start();
    const v = await get(`/attempts/${id}`, student);
    const numbers: number[] = v.items.map((i: any) => i.number);
    expect(v.items.map((i: any) => i.section)).toEqual([...Array(12).fill(1), ...Array(4).fill(2), ...Array(6).fill(3)]);
    expect(v.items.map((i: any) => i.type)).toEqual([...Array(12).fill("mcq"), ...Array(4).fill("true_false"), ...Array(6).fill("short_answer")]);
    for (const i of v.items.slice(12, 16)) expect(i.statements.map((s: any) => s[0].text)).toEqual(["a", "b", "c", "d"]);
    expect((await get(`/attempts/${id}`, student)).items).toEqual(v.items);

    expect(await finish(id, 10, [0, 1, 2, 3], 4)).toMatchObject({ score: 5.35, maxScore: 10 });
    for (const cookie of [student, teacher]) {
      const r = await get(`/attempts/${id}/result`, cookie);
      expect(r.questions.map((q: any) => q.number)).toEqual(numbers);
      expect(r.questions.map((q: any) => q.section)).toEqual(v.items.map((i: any) => i.section));
      const sum = (s: number) => r.questions.filter((q: any) => q.section === s).reduce((t: number, q: any) => t + q.points, 0);
      expect(sum(1)).toBeCloseTo(2.5, 6);
      expect(sum(2)).toBeCloseTo(0.85, 6);
      expect(sum(3)).toBeCloseTo(2, 6);
      const clusters = r.questions.filter((q: any) => q.type === "true_false").sort((a: any, b: any) => a.number - b.number);
      expect(clusters.map((q: any) => [q.tfCorrect, q.points, q.correct])).toEqual([[0, 0, false], [1, 0.1, false], [2, 0.25, false], [3, 0.5, false]]);
      // 10 + 4 câu đúng; 3 cụm đúng một phần; sai: 2 trắc nghiệm, 1 cụm 0 ý, 2 trả lời ngắn.
      expect(r.summary).toEqual({ correct: 14, partial: 3, wrong: 5, blank: 0 });
    }
  });

  it("PDF order: with both switches off, new attempts keep the exam order and A-D", async () => {
    const s = await get("/teacher/settings", teacher);
    const put = (defaults: object) =>
      h.req("PUT", "/teacher/settings", { cookie: teacher, body: { displayName: s.displayName, cta: s.cta, defaults: { ...s.defaults, ...defaults } } });
    expect((await put({ shuffle: false, shuffleChoices: false })).status).toBe(200);
    const id = await start();
    const v = await get(`/attempts/${id}`, student);
    expect(v.items.map((i: any) => i.number)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
    for (const i of v.items.slice(0, 12)) expect(i.choices.map((c: any) => c.key)).toEqual(["A", "B", "C", "D"]);
    // Đổi cài đặt giữa chừng không đổi lượt đang làm.
    expect((await put({ shuffle: true, shuffleChoices: true })).status).toBe(200);
    expect((await get(`/attempts/${id}`, student)).items).toEqual(v.items);
    await finish(id, 0, [0, 0, 0, 0], 0);
  });

  it("all correct is 10/10 and nothing reaches the class gradebook", async () => {
    expect(await finish(await start(), 12, [4, 4, 4, 4], 6)).toMatchObject({ score: 10, maxScore: 10 });
    expect(await get("/assignments", teacher)).toEqual([]);
    expect(await get(`/classes/${fx.c10}/assignments`, teacher)).toEqual([]);
    const cls = await get(`/classes/${fx.c10}`, teacher);
    const row = cls.members.find((m: any) => m.userId === fx.s10);
    expect([cls.class.avg10, row.avg10, row.submittedCount]).toEqual([null, null, 0]);
    expect((await get(`/students/${fx.s10}/stats`, teacher)).history).toEqual([]);
  });
});
