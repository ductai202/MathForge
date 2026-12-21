import { describe, expect, it } from "vitest";
import {
  AI_GRADE_JSON_SCHEMA, aiGradeSchema, entryBadge, gradeQuestion, isAutoGraded, isBlank, isQuarter, roundQuarter, rubricTotal, validateBundle,
} from "../src";

const essay = (extra: Record<string, unknown> = {}) => ({
  number: 1, type: "essay", content: [{ type: "text", text: "Chứng minh đẳng thức vectơ." }],
  rubric: [{ text: "Bước 1", points: 0.75 }, { text: "Bước 2", points: 0.75 }, { text: "Kết luận", points: 0.5 }], ...extra,
});
const bundle = (q: unknown) => ({ format: "ttc-exam/v1", exam: { title: "Đề", code: "de-tl" }, groups: [], questions: [q] });

describe("essay questions in ttc-exam/v1", () => {
  it("accepts a rubric and derives nothing else", () => {
    const v = validateBundle(bundle(essay()));
    expect(v.ok && v.bundle.questions[0]).toMatchObject({ type: "essay", rubric: [{ points: 0.75 }, { points: 0.75 }, { points: 0.5 }] });
  });
  it("rejects empty rubric, more than 10 steps, non-quarter points, points ≠ rubric total", () => {
    expect(validateBundle(bundle(essay({ rubric: [] }))).ok).toBe(false);
    expect(validateBundle(bundle(essay({ rubric: Array.from({ length: 11 }, () => ({ text: "b", points: 0.25 })) }))).ok).toBe(false);
    const q = validateBundle(bundle(essay({ rubric: [{ text: "b", points: 0.3 }] })));
    expect(!q.ok && q.issues.map((i) => i.path)).toContain("questions[0].rubric[0].points");
    const p = validateBundle(bundle(essay({ points: 3 })));
    expect(!p.ok && p.issues).toContainEqual({ path: "questions[0].points", message: "phải bằng tổng điểm các bước của thang chấm" });
    expect(validateBundle(bundle(essay({ points: 2 }))).ok).toBe(true);
  });
  it("is never auto-graded and a blank essay is blank", () => {
    expect(isAutoGraded("essay")).toBe(false);
    expect(isAutoGraded("mcq")).toBe(true);
    const v = validateBundle(bundle(essay()));
    if (!v.ok) throw new Error("bundle");
    expect(gradeQuestion(v.bundle.questions[0]!, { essay: "đúng hết" })).toEqual({ correct: false, points: 0 });
    expect(isBlank({ essay: "   " })).toBe(true);
    expect(isBlank({ essay: "MA + MC" })).toBe(false);
  });
});

describe("quarter points", () => {
  it("rounds and checks", () => {
    expect(isQuarter(0.75)).toBe(true);
    expect(isQuarter(0.3)).toBe(false);
    expect(roundQuarter(0.3)).toBe(0.25);
    expect(roundQuarter(0.38)).toBe(0.5);
    expect(rubricTotal([{ text: "a", points: 0.75 }, { text: "b", points: 1.25 }])).toBe(2);
  });
});

describe("AI output validation", () => {
  const schema = aiGradeSchema([0.75, 0.75, 0.5]);
  const ok = { steps: [{ points: 0.75, reason: "Đúng.", uncertain: false }, { points: 0.7, reason: "Gần đúng.", uncertain: true }, { points: 0.25, reason: "Thiếu dấu vectơ.", uncertain: false }], note: "Ổn." };
  it("accepts in-range output and snaps to 0.25", () => {
    const r = schema.safeParse(ok);
    expect(r.success && r.data.steps.map((s) => s.points)).toEqual([0.75, 0.75, 0.25]);
  });
  it("rejects wrong step count, negative or over-max points, NaN, missing fields, extra types", () => {
    expect(schema.safeParse({ ...ok, steps: ok.steps.slice(0, 2) }).success).toBe(false);
    expect(schema.safeParse({ ...ok, steps: [{ ...ok.steps[0], points: -0.25 }, ok.steps[1], ok.steps[2]] }).success).toBe(false);
    expect(schema.safeParse({ ...ok, steps: [ok.steps[0], ok.steps[1], { ...ok.steps[2], points: 0.75 }] }).success).toBe(false);
    expect(schema.safeParse({ ...ok, steps: [{ ...ok.steps[0], points: Number.NaN }, ok.steps[1], ok.steps[2]] }).success).toBe(false);
    expect(schema.safeParse({ steps: ok.steps }).success).toBe(false);
    expect(schema.safeParse({ ...ok, steps: [{ ...ok.steps[0], points: "0.75" }, ok.steps[1], ok.steps[2]] }).success).toBe(false);
  });
  it("exposes a strict JSON schema for providers", () => {
    expect(AI_GRADE_JSON_SCHEMA).toMatchObject({ type: "object", additionalProperties: false, required: ["steps", "note"] });
  });
});

it("library badge for exams with essays", () => {
  expect(entryBadge({ kind: "exam", purpose: "practice", hasEssay: true })).toBe("TỰ LUẬN");
  expect(entryBadge({ kind: "exam", purpose: "practice" })).toBe("ÔN TẬP");
});
