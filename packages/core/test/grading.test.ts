import { describe, expect, it } from "vitest";
import { gradeQuestion, tfCorrectCount, type QuestionInput } from "../src/index";

const c = [{ type: "text" as const, text: "x" }];
const mcq = (extra: object = {}): QuestionInput =>
  ({ number: 1, type: "mcq", content: c, choices: [c, c, c, c], answer: "C", ...extra }) as QuestionInput;
const tf = (extra: object = {}): QuestionInput =>
  ({ number: 1, type: "true_false", content: c, statements: [c, c, c, c], answer: [true, false, true, true], ...extra }) as QuestionInput;
const sa = (extra: object = {}): QuestionInput =>
  ({ number: 1, type: "short_answer", content: c, answer: "4/3", ...extra }) as QuestionInput;

describe("gradeQuestion mcq", () => {
  it("grades correct / wrong / null", () => {
    expect(gradeQuestion(mcq(), { choice: "C" })).toEqual({ correct: true, points: 1 });
    expect(gradeQuestion(mcq(), { choice: "A" })).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(mcq(), null)).toEqual({ correct: false, points: 0 });
  });
  it("applies points", () => {
    expect(gradeQuestion(mcq({ points: 2 }), { choice: "C" })).toEqual({ correct: true, points: 2 });
    expect(gradeQuestion(mcq({ points: 2 }), { choice: "B" })).toEqual({ correct: false, points: 0 });
  });
  it("wrong-shape responses are incorrect, not thrown", () => {
    expect(gradeQuestion(mcq(), { text: "C" } as any)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(mcq(), { tf: [true] } as any)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(mcq(), { choice: "Z" } as any)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(mcq(), {} as any)).toEqual({ correct: false, points: 0 });
  });
});

describe("gradeQuestion true_false", () => {
  const T = true, F = false;
  it("scores by number of correct statements", () => {
    expect(gradeQuestion(tf(), { tf: [T, F, T, T] })).toEqual({ correct: true, points: 1 });
    expect(gradeQuestion(tf(), { tf: [T, F, T, F] })).toEqual({ correct: false, points: 0.5 });
    expect(gradeQuestion(tf(), { tf: [T, F, F, F] })).toEqual({ correct: false, points: 0.25 });
    expect(gradeQuestion(tf(), { tf: [T, null, null, null] })).toEqual({ correct: false, points: 0.1 });
    expect(gradeQuestion(tf(), { tf: [F, T, F, F] })).toEqual({ correct: false, points: 0 });
  });
  it("covers k = 0..4", () => {
    const ans = [T, F, T, T];
    const flips = (n: number) => ans.map((v, i) => (i < n ? !v : v));
    const pts = [1, 0.5, 0.25, 0.1, 0];
    pts.forEach((p, n) => expect(gradeQuestion(tf(), { tf: flips(n) }).points).toBe(p));
  });
  it("tfCorrectCount counts matching statements, 0 for blank or bad shapes", () => {
    const ans = [T, F, T, T];
    expect(tfCorrectCount(ans, { tf: [T, F, T, F] })).toBe(3);
    expect(tfCorrectCount(ans, { tf: [T, null, null, null] })).toBe(1);
    expect(tfCorrectCount(ans, { tf: ans })).toBe(4);
    for (const r of [null, { tf: [null, null, null, null] }, { text: "x" }, { tf: [T, F] }] as any[]) expect(tfCorrectCount(ans, r)).toBe(0);
  });
  it("null response and wrong shape", () => {
    expect(gradeQuestion(tf(), null)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(tf(), { text: "x" } as any)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(tf(), { tf: [T, F] } as any)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(tf(), { tf: "TFTT" } as any)).toEqual({ correct: false, points: 0 });
  });
  it("multiplies by points and honours tfScale override", () => {
    expect(gradeQuestion(tf({ points: 2 }), { tf: [T, F, T, F] }).points).toBe(1);
    expect(gradeQuestion(tf(), { tf: [T, F, T, F] }, [0, 0, 1, 2]).points).toBe(1);
    expect(gradeQuestion(tf(), { tf: [T, F, T, T] }, [0, 0, 1, 2])).toEqual({ correct: true, points: 2 });
    expect(gradeQuestion(tf({ points: 3 }), { tf: [T, F, T, T] }, [0, 0, 1, 2]).points).toBe(6);
  });
});

describe("gradeQuestion short_answer", () => {
  it("matches by value and applies points", () => {
    expect(gradeQuestion(sa(), { text: "8/6" })).toEqual({ correct: true, points: 1 });
    expect(gradeQuestion(sa({ points: 0.5 }), { text: "4/3" })).toEqual({ correct: true, points: 0.5 });
    expect(gradeQuestion(sa(), { text: "1,34" })).toEqual({ correct: false, points: 0 });
  });
  it("uses accept list", () => {
    expect(gradeQuestion(sa({ accept: ["1,33"] }), { text: "1.33" }).correct).toBe(true);
  });
  it("null and wrong shape", () => {
    expect(gradeQuestion(sa(), null)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(sa(), { choice: "A" } as any)).toEqual({ correct: false, points: 0 });
    expect(gradeQuestion(sa(), { text: 5 } as any)).toEqual({ correct: false, points: 0 });
  });
});
