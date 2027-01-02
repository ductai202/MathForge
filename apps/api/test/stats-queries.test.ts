import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { assignments, attempts, guests } from "../src/db/schema";
import { countedAttemptsSql, loadExamCorrectness, loadQuestionStats, loadStudentStats } from "../src/stats/queries";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedGuestLink, seedStudent, seedSubmittedAttempt } from "./helpers";

const NOW = new Date("2026-12-18T00:00:00Z");
const at = (min: number) => new Date(NOW.getTime() - min * 60_000);
const DAY = 86_400_000;

let h: Harness;
let TA: { id: string; cookie: string };
let TB: { id: string; cookie: string };
let examId: string;
let n = 0;

async function importExam(cookie: string, tweak?: (b: ReturnType<typeof makeBundle>) => void) {
  const b = makeBundle(`sq-${++n}`);
  tweak?.(b);
  const { examId } = await j(await h.req("POST", "/exams/import", { cookie, body: b }));
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie });
  return examId as string;
}
const row = async (id: string) => (await h.db.select().from(assignments).where(eq(assignments.id, id)))[0]!;
const stu = () => seedStudent(h.db);
const A = (number: number, response: unknown, correct: boolean | null, flagged = false) => ({
  number,
  response,
  correct,
  points: correct ? 1 : 0,
  flagged,
});
async function counted(filter: Parameters<typeof countedAttemptsSql>[0]) {
  const r = await h.db.execute(sql`select c.id, c.score from (${countedAttemptsSql(filter)}) c`);
  return (r as unknown as { rows: { id: string; score: number | string }[] }).rows;
}

beforeAll(async () => {
  h = await createHarness();
  TA = await h.login();
  TB = await h.login();
  // tag: "Hình học" cho câu 2 (câu 1 "dai-so", câu 3 "can-kiem-tra" từ makeBundle)
  examId = await importExam(TA.cookie, (b) => {
    (b.questions[1] as { tags: string[] }).tags = ["Hình học"];
  });
});

describe("countedAttemptsSql", () => {
  it("keeps only the best submitted attempt per (assignment, student)", async () => {
    const s = await stu();
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, studentIds: [s.id] });
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s.id, attemptNo: 1, score: 1, maxScore: 3, submittedAt: at(30), answers: [] });
    const best = await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s.id, attemptNo: 2, score: 3, maxScore: 3, submittedAt: at(20), answers: [] });
    const rows = await counted({ assignmentId: a.id });
    expect(rows.map((r) => r.id)).toEqual([best.id]);
  });

  it("ties on score go to the earlier submission", async () => {
    const s = await stu();
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, studentIds: [s.id] });
    const early = await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s.id, attemptNo: 1, score: 2, maxScore: 3, submittedAt: at(30), answers: [] });
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s.id, attemptNo: 2, score: 2, maxScore: 3, submittedAt: at(10), answers: [] });
    expect((await counted({ assignmentId: a.id })).map((r) => r.id)).toEqual([early.id]);
  });

  it("skips in_progress, counts autoSubmitted, excludes guest attempts and honours filters", async () => {
    const s1 = await stu();
    const s2 = await stu();
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, studentIds: [s1.id, s2.id] });
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s1.id, score: 0, maxScore: 3, submittedAt: at(5), status: "in_progress", answers: [] });
    const auto = await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s2.id, score: 1, maxScore: 3, submittedAt: at(5), autoSubmitted: true, answers: [] });

    // khách: link ẩn + attempt của khách trên assignment ẩn đó
    const link = await seedGuestLink(h.db, TA.id, { examId });
    const [g] = await h.db
      .insert(guests)
      .values({ linkId: link.id, teacherId: TA.id, name: "Khách", phone: "0900000001", consentAt: at(60), consentText: "ok", resumeTokenHash: `h-${++n}` })
      .returning({ id: guests.id });
    await h.db.insert(attempts).values({ assignmentId: link.assignmentId, guestId: g!.id, attemptNo: 1, status: "submitted", startedAt: at(20), submittedAt: at(10), questionOrder: [1], score: 3, maxScore: 3 });

    expect((await counted({ assignmentId: a.id })).map((r) => r.id)).toEqual([auto.id]);
    expect(await counted({ assignmentId: link.assignmentId })).toEqual([]);
    expect(await counted({ assignmentId: a.id, teacherId: TB.id })).toEqual([]);
    expect(await counted({ assignmentId: a.id, examIds: [] })).toEqual([]);
    expect((await counted({ assignmentId: a.id, examIds: [examId], teacherId: TA.id, studentId: s2.id })).map((r) => r.id)).toEqual([auto.id]);
  });
});

describe("countedAttemptsSql audience filter", () => {
  it("excludes a student-owned attempt on a hidden guest-audience assignment (audience, not just student_id)", async () => {
    const s = await stu();
    const link = await seedGuestLink(h.db, TA.id, { examId });
    // Cố tình gắn attempt có student_id vào assignment audience 'guests': chỉ bộ lọc audience loại được nó.
    const hidden = await seedSubmittedAttempt(h.db, { assignmentId: link.assignmentId, studentId: s.id, score: 3, maxScore: 3, submittedAt: at(10), answers: [] });
    const visible = await seedAssignment(h.db, { examId, teacherId: TA.id, studentIds: [s.id] });
    const ok = await seedSubmittedAttempt(h.db, { assignmentId: visible.id, studentId: s.id, score: 1, maxScore: 3, submittedAt: at(9), answers: [] });
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
    expect(ids(await counted({ studentId: s.id }))).toEqual([ok.id]);
    expect(ids(await counted({ assignmentId: link.assignmentId }))).toEqual([]);
    expect(ids(await counted({ teacherId: TA.id, studentId: s.id, examIds: [examId] }))).toEqual([ok.id]);
    expect(ids(await counted({ studentId: s.id }))).not.toContain(hidden.id);
  });
});

describe("loadQuestionStats", () => {
  it("matches hand-computed numbers on makeBundle", async () => {
    const [s1, s2, s3] = [await stu(), await stu(), await stu()];
    const cls = await seedClass(h.db, TA.id, {
      code: `SQ-${++n}`,
      members: [s1!, s2!, s3!].map((s) => ({ userId: s.id, status: "active" as const })),
    });
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, classId: cls.id });
    // s1: cả 3 câu đúng
    await seedSubmittedAttempt(h.db, {
      assignmentId: a.id, studentId: s1!.id, score: 3, maxScore: 3, submittedAt: at(50),
      answers: [A(1, { choice: "B" }, true), A(2, { tf: [true, false, true, false] }, true), A(3, { text: "-3" }, true)],
    });
    // s2: cả 3 câu sai
    await seedSubmittedAttempt(h.db, {
      assignmentId: a.id, studentId: s2!.id, score: 0, maxScore: 3, submittedAt: at(40),
      answers: [A(1, { choice: "A" }, false), A(2, { tf: [true, true, true, false] }, false), A(3, { text: "7" }, false)],
    });
    // s3: tự nộp, không có dòng trả lời nào
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s3!.id, score: 0, maxScore: 3, submittedAt: at(30), autoSubmitted: true, answers: [] });
    // s3 còn một bài đang làm dở: không được tính
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s3!.id, attemptNo: 2, score: 0, maxScore: 3, submittedAt: at(1), status: "in_progress", answers: [A(1, { choice: "B" }, true)] });

    const v = await loadQuestionStats(h.db, await row(a.id));
    expect(v.counted).toBe(3);
    expect(v.assignment).toMatchObject({ id: a.id, submitted: 3, targeted: 3, maxScore: 3 });
    expect(v.questions.map((q) => q.number)).toEqual([1, 2, 3]);
    expect(v.questions[0]).toMatchObject({
      counted: 3, correct: 1, blank: 1, pctCorrect: 33, choices: { A: 1, B: 1, C: 0, D: 0 }, commonWrong: null, tags: ["dai-so"], level: "NB",
    });
    expect(v.questions[1]).toMatchObject({ correct: 1, blank: 1, pctCorrect: 33, statementsWrong: [0, 1, 0, 0], commonWrong: null });
    expect(v.questions[2]).toMatchObject({ correct: 1, blank: 1, pctCorrect: 33, topWrongTexts: [{ text: "7", count: 1 }], commonWrong: null });
    expect(v.mostMissed).toEqual([1, 2, 3]);
  });

  it("assignment with no submissions: counted 0, null pct, empty mostMissed", async () => {
    const s = await stu();
    const a = await seedAssignment(h.db, { examId, teacherId: TA.id, studentIds: [s.id] });
    const v = await loadQuestionStats(h.db, await row(a.id));
    expect(v.counted).toBe(0);
    expect(v.questions.every((q) => q.pctCorrect === null && q.counted === 0)).toBe(true);
    expect(v.mostMissed).toEqual([]);
  });
});

describe("loadStudentStats", () => {
  it("honours teacher scope; test-only avg10; merged topics; flagged pairs", async () => {
    const x = await stu();
    const aA = await seedAssignment(h.db, { examId, teacherId: TA.id, mode: "test", studentIds: [x.id] });
    const aB = await seedAssignment(h.db, { examId, teacherId: TB.id, mode: "practice", studentIds: [x.id] });
    // A (test, 2/3 => 6.7): q1 đúng, q2 sai (đánh dấu), q3 đúng
    await seedSubmittedAttempt(h.db, {
      assignmentId: aA.id, studentId: x.id, score: 2, maxScore: 3, submittedAt: new Date(NOW.getTime() - 5 * DAY),
      answers: [A(1, { choice: "B" }, true), A(2, { tf: [true, true, true, false] }, false, true), A(3, { text: "-3" }, true)],
    });
    // B (practice): q1 sai (đánh dấu), q2 đúng, q3 sai
    await seedSubmittedAttempt(h.db, {
      assignmentId: aB.id, studentId: x.id, score: 1, maxScore: 3, submittedAt: new Date(NOW.getTime() - 2 * DAY),
      answers: [A(1, { choice: "A" }, false, true), A(2, { tf: [true, false, true, false] }, true), A(3, { text: "9" }, false)],
    });
    // một bài khác của x chưa nộp: bị bỏ qua
    const all = await loadStudentStats(h.db, x.id, NOW);
    expect(all.doneCount).toBe(2);
    expect(all.avg10).toBe(6.7);
    expect(all.delta30d).toBeNull();
    expect(all.recentTests.map((t) => t.score10)).toEqual([6.7]);
    expect(all.topics.map((t) => [t.tag, t.correct, t.total, t.pct]).sort()).toEqual([
      ["Hình học", 1, 2, 50],
      ["dai-so", 1, 2, 50],
    ]);
    expect(all.weakTopics).toEqual([]);
    expect(all.flaggedCount).toBe(2);

    const sa = await loadStudentStats(h.db, x.id, NOW, { teacherId: TA.id });
    expect(sa).toMatchObject({ doneCount: 1, avg10: 6.7, flaggedCount: 1 });
    expect(sa.topics.find((t) => t.tag === "dai-so")).toMatchObject({ correct: 1, total: 1, pct: 100 });

    const sb = await loadStudentStats(h.db, x.id, NOW, { teacherId: TB.id });
    expect(sb).toMatchObject({ doneCount: 1, avg10: null, delta30d: null, recentTests: [], flaggedCount: 1 });
    expect(sb.topics.find((t) => t.tag === "dai-so")).toMatchObject({ correct: 0, total: 1, pct: 0 });
  });

  it("counts a topic once per question across spelling variants; label is deterministic", async () => {
    const ex = await importExam(TA.cookie, (b) => {
      (b.questions[0] as { tags: string[] }).tags = ["Hàm số", " hàm  số", "Hàm số"];
      (b.questions[1] as { tags: string[] }).tags = ["hàm  số"];
      (b.questions[2] as { tags: string[] }).tags = ["khac"];
    });
    const x = await stu();
    const a = await seedAssignment(h.db, { examId: ex, teacherId: TA.id, studentIds: [x.id] });
    await seedSubmittedAttempt(h.db, {
      assignmentId: a.id, studentId: x.id, score: 2, maxScore: 3, submittedAt: at(10),
      answers: [A(1, { choice: "B" }, true), A(2, { tf: [true, true, true, false] }, false), A(3, { text: "-3" }, true)],
    });
    for (let i = 0; i < 3; i++) {
      const s = await loadStudentStats(h.db, x.id, NOW);
      // câu 1 (đúng) và câu 2 (sai): "Hàm số" chỉ tính một lần mỗi câu => 1/2; nhãn lấy từ câu số nhỏ nhất.
      expect(s.topics.find((t) => t.key === "hàm số")).toMatchObject({ tag: "Hàm số", correct: 1, total: 2, pct: 50 });
      expect(s.topics.filter((t) => t.key === "hàm số")).toHaveLength(1);
    }
  });

  it("student with nothing submitted", async () => {
    const s = await stu();
    expect(await loadStudentStats(h.db, s.id, NOW)).toEqual({
      avg10: null, doneCount: 0, delta30d: null, recentTests: [], topics: [], weakTopics: [], flaggedCount: 0, selfPracticeCount: 0,
    });
  });
});

describe("loadExamCorrectness", () => {
  it("counts only the given teacher's assignments", async () => {
    const ex = await importExam(TA.cookie);
    const x = await stu();
    const y = await stu();
    const aA = await seedAssignment(h.db, { examId: ex, teacherId: TA.id, studentIds: [x.id, y.id] });
    const aB = await seedAssignment(h.db, { examId: ex, teacherId: TB.id, studentIds: [x.id] });
    await seedSubmittedAttempt(h.db, {
      assignmentId: aA.id, studentId: x.id, score: 2, maxScore: 3, submittedAt: at(20),
      answers: [A(1, { choice: "B" }, true), A(2, { tf: [true, true, true, false] }, false), A(3, { text: "-3" }, true)],
    });
    await seedSubmittedAttempt(h.db, {
      assignmentId: aA.id, studentId: y.id, score: 1, maxScore: 3, submittedAt: at(10),
      answers: [A(1, { choice: "A" }, false), A(2, { tf: [true, false, true, false] }, true)],
    });
    await seedSubmittedAttempt(h.db, {
      assignmentId: aB.id, studentId: x.id, score: 0, maxScore: 3, submittedAt: at(5),
      answers: [A(1, { choice: "A" }, false)],
    });
    const a = await loadExamCorrectness(h.db, TA.id, [ex]);
    expect(a.get(`${ex}:1`)).toEqual({ counted: 2, correct: 1 });
    expect(a.get(`${ex}:2`)).toEqual({ counted: 2, correct: 1 });
    expect(a.get(`${ex}:3`)).toEqual({ counted: 2, correct: 1 });
    const b = await loadExamCorrectness(h.db, TB.id, [ex]);
    expect(b.get(`${ex}:1`)).toEqual({ counted: 1, correct: 0 });
    expect(b.get(`${ex}:2`)).toEqual({ counted: 1, correct: 0 });
    expect((await loadExamCorrectness(h.db, TA.id, [])).size).toBe(0);
  });
});
