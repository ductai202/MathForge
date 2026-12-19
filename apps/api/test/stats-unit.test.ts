import { describe, expect, it } from "vitest";
import {
  computeQuestionStats,
  mergeTopics,
  pickMostMissed,
  pickWeakTopics,
  summarizeStudent,
  type CountedAttempt,
  type StatAnswer,
  type StatQuestion,
} from "../src/stats/compute";
import type { QuestionStat, TopicStat } from "@ttc/core";

const qs: StatQuestion[] = [
  { number: 1, type: "mcq", answer: "C", tags: ["Hàm số"], level: "NB" },
  { number: 2, type: "true_false", answer: [true, false, true, true], tags: [], level: null },
  { number: 3, type: "short_answer", answer: "-3", tags: [], level: null },
  { number: 4, type: "mcq", answer: "D", tags: [], level: null },
];
const ids = ["a1", "a2", "a3", "a4"];
const ans = (attemptId: string, number: number, response: StatAnswer["response"], correct: boolean | null): StatAnswer => ({
  attemptId,
  number,
  response,
  correct,
});
const answers: StatAnswer[] = [
  // Q1: C (đúng), B, B, bỏ trống
  ans("a1", 1, { choice: "C" }, true),
  ans("a2", 1, { choice: "B" }, false),
  ans("a3", 1, { choice: "B" }, false),
  ans("a4", 1, null, null),
  // Q2: đúng, [T,T,T,T], [F,T,T,null], null
  ans("a1", 2, { tf: [true, false, true, true] }, true),
  ans("a2", 2, { tf: [true, true, true, true] }, false),
  ans("a3", 2, { tf: [false, true, true, null] }, false),
  ans("a4", 2, null, null),
  // Q3
  ans("a1", 3, { text: "-3" }, true),
  ans("a2", 3, { text: "12" }, false),
  ans("a3", 3, { text: " 12 " }, false),
  ans("a4", 3, { text: "4" }, false),
  // Q4: chỉ một bài chọn sai (A); a3, a4 không có dòng nào
  ans("a1", 4, { choice: "D" }, true),
  ans("a2", 4, { choice: "A" }, false),
];

describe("computeQuestionStats", () => {
  const out = computeQuestionStats(qs, ids, answers);

  it("mcq: counts, choices, majority", () => {
    expect(out[0]).toMatchObject({
      number: 1,
      counted: 4,
      correct: 1,
      blank: 1,
      pctCorrect: 25,
      choices: { A: 0, B: 2, C: 1, D: 0 },
      commonWrong: { kind: "choice", letter: "B", count: 2, majority: true },
    });
  });

  it("true_false: statementsWrong and commonWrong", () => {
    expect(out[1]).toMatchObject({
      number: 2,
      counted: 4,
      correct: 1,
      blank: 1,
      pctCorrect: 25,
      statementsWrong: [1, 2, 0, 0],
      commonWrong: { kind: "statement", index: 1, count: 2 },
    });
  });

  it("short_answer: merged wrong texts", () => {
    expect(out[2]).toMatchObject({
      number: 3,
      correct: 1,
      blank: 0,
      pctCorrect: 25,
      topWrongTexts: [
        { text: "12", count: 2 },
        { text: "4", count: 1 },
      ],
      commonWrong: { kind: "text", text: "12", count: 2 },
    });
  });

  it("a single wrong choice is not a commonWrong; missing rows count as blank", () => {
    expect(out[3]).toMatchObject({ number: 4, counted: 4, correct: 1, blank: 2, pctCorrect: 25, commonWrong: null });
  });

  it("ignores answers of attempts that are not counted", () => {
    const o = computeQuestionStats(qs, ["a1"], answers);
    expect(o[0]).toMatchObject({ counted: 1, correct: 1, pctCorrect: 100, choices: { A: 0, B: 0, C: 1, D: 0 }, commonWrong: null });
  });

  it("no counted attempts: null pct, zero counts, no NaN", () => {
    const o = computeQuestionStats(qs, [], answers);
    for (const s of o) {
      expect(s.counted).toBe(0);
      expect(s.correct).toBe(0);
      expect(s.blank).toBe(0);
      expect(s.pctCorrect).toBeNull();
      expect(s.commonWrong).toBeNull();
    }
    expect(o[0]!.choices).toEqual({ A: 0, B: 0, C: 0, D: 0 });
    expect(o[1]!.statementsWrong).toEqual([0, 0, 0, 0]);
    expect(o[2]!.topWrongTexts).toEqual([]);
    expect(pickMostMissed(o)).toEqual([]);
  });

  it("mcq without majority: count*2 <= wrong-answer attempts", () => {
    // 5 counted: C ok, B, B, A, A -> wrong = 4, B count 2 -> 4 > 4 false
    const q: StatQuestion[] = [{ number: 1, type: "mcq", answer: "C", tags: [], level: null }];
    const a: StatAnswer[] = [
      ans("x1", 1, { choice: "C" }, true),
      ans("x2", 1, { choice: "B" }, false),
      ans("x3", 1, { choice: "B" }, false),
      ans("x4", 1, { choice: "A" }, false),
      ans("x5", 1, { choice: "A" }, false),
    ];
    const [s] = computeQuestionStats(q, ["x1", "x2", "x3", "x4", "x5"], a);
    expect(s!.commonWrong).toEqual({ kind: "choice", letter: "A", count: 2, majority: false });
  });
});

describe("pickMostMissed", () => {
  const mk = (number: number, pctCorrect: number | null): QuestionStat => ({
    number,
    type: "mcq",
    tags: [],
    level: null,
    counted: pctCorrect === null ? 0 : 4,
    correct: 0,
    blank: 0,
    pctCorrect,
    commonWrong: null,
  });
  it("sorts by pct then number, skips 100 and null, caps at k", () => {
    const stats = [mk(1, 25), mk(2, 50), mk(3, 100), mk(4, null), mk(5, 25)];
    expect(pickMostMissed(stats)).toEqual([1, 5, 2]);
    expect(pickMostMissed(stats, 2)).toEqual([1, 5]);
  });
});

describe("mergeTopics", () => {
  it("merges spelling variants and drops the flag tag", () => {
    expect(
      mergeTopics([
        { tag: "Hàm số", correct: 1, total: 2 },
        { tag: " hàm  số", correct: 2, total: 3 },
        { tag: "can-kiem-tra", correct: 0, total: 4 },
      ]),
    ).toEqual([{ key: "hàm số", tag: "Hàm số", correct: 3, total: 5, pct: 60 }]);
  });
  it("merges NFD with NFC and sorts by pct then label", () => {
    const out = mergeTopics([
      { tag: "Hàm số".normalize("NFD"), correct: 1, total: 2 },
      { tag: "Hàm số", correct: 1, total: 2 },
      { tag: "Đại số", correct: 1, total: 4 },
    ]);
    expect(out.map((t) => [t.tag, t.pct])).toEqual([["Đại số", 25], ["Hàm số".normalize("NFD"), 50]]);
    expect(out[1]).toMatchObject({ correct: 2, total: 4 });
  });
  it("empty input and zero totals", () => {
    expect(mergeTopics([])).toEqual([]);
    expect(mergeTopics([{ tag: "x", correct: 0, total: 0 }])).toEqual([]);
  });
});

describe("pickWeakTopics", () => {
  const t = (tag: string, total: number, pct: number): TopicStat => ({ key: tag, tag, correct: 0, total, pct });
  it("needs total >= 5 and pct < 70", () => {
    expect(pickWeakTopics([t("a", 4, 0), t("b", 5, 69), t("c", 9, 70)]).map((x) => x.tag)).toEqual(["b"]);
  });
  it("sorts pct asc then total desc, max 3", () => {
    const out = pickWeakTopics([t("a", 5, 40), t("b", 9, 40), t("c", 5, 10), t("d", 6, 60), t("e", 5, 65)]);
    expect(out.map((x) => x.tag)).toEqual(["c", "b", "a"]);
  });
  it("empty", () => expect(pickWeakTopics([])).toEqual([]));
});

describe("summarizeStudent", () => {
  const now = new Date("2026-12-18T00:00:00Z");
  const DAY = 86_400_000;
  const at = (days: number) => new Date(now.getTime() - days * DAY);
  const att = (id: string, mode: "test" | "practice", score: number, maxScore: number, days: number): CountedAttempt => ({
    attemptId: id,
    assignmentId: `as-${id}`,
    examTitle: `Đề ${id}`,
    mode,
    score,
    maxScore,
    submittedAt: at(days),
  });

  it("avg, delta, recent tests", () => {
    const r = summarizeStudent([att("t1", "test", 8, 10, 10), att("t2", "test", 6, 10, 40), att("p1", "practice", 10, 10, 5)], now);
    expect(r.avg10).toBe(7);
    expect(r.doneCount).toBe(3);
    expect(r.delta30d).toBe(2);
    expect(r.recentTests).toHaveLength(2);
    expect(r.recentTests[0]).toMatchObject({ attemptId: "t2", score10: 6 });
    expect(r.recentTests[1]).toMatchObject({ attemptId: "t1", score10: 8, examTitle: "Đề t1" });
    expect(r.recentTests[1]!.submittedAt).toBe(at(10).toISOString());
  });

  it("maxScore 0 is excluded from avg10 and recentTests but still counted as done", () => {
    const r = summarizeStudent([att("z", "test", 0, 0, 3), att("t", "test", 9, 10, 4)], now);
    expect(r.avg10).toBe(9);
    expect(r.doneCount).toBe(2);
    expect(r.recentTests.map((x) => x.attemptId)).toEqual(["t"]);
  });

  it("rounds avg10 to one decimal and keeps only the 6 latest tests", () => {
    const list = [1, 2, 3, 4, 5, 6, 7].map((i) => att(`t${i}`, "test", 7, 9, i));
    const r = summarizeStudent(list, now);
    expect(r.avg10).toBe(7.8);
    expect(r.recentTests.map((x) => x.attemptId)).toEqual(["t6", "t5", "t4", "t3", "t2", "t1"]);
    expect(r.recentTests[0]!.score10).toBe(7.8);
  });

  it("delta is null when one window is empty; boundaries are [now-30d, now) and [now-60d, now-30d)", () => {
    expect(summarizeStudent([att("a", "test", 8, 10, 10)], now).delta30d).toBeNull();
    expect(summarizeStudent([att("a", "test", 8, 10, 40)], now).delta30d).toBeNull();
    const r = summarizeStudent([att("a", "test", 8, 10, 30), att("b", "test", 5, 10, 60), att("c", "test", 1, 10, 61)], now);
    expect(r.delta30d).toBe(3); // a lies on now-30d (recent window), b on now-60d (previous), c excluded
    expect(summarizeStudent([{ ...att("f", "test", 8, 10, 0), submittedAt: now }, att("g", "test", 6, 10, 40)], now).delta30d).toBeNull();
  });

  it("no attempts", () => {
    expect(summarizeStudent([], now)).toEqual({ avg10: null, doneCount: 0, delta30d: null, recentTests: [] });
  });
});
