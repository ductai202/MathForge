import { describe, expect, it } from "vitest";
import { collectImageSrcs, examBundleJsonSchema, validateBundle } from "../src/index";

const text = (t: string) => [{ type: "text" as const, text: t }];
const base = () => ({
  format: "ttc-exam/v1",
  exam: { title: "Đề thử", code: "test-01" },
  groups: [] as unknown[],
  questions: [
    { number: 1, type: "mcq", content: text("Câu 1"), choices: [text("a"), text("b"), text("c"), text("d")], answer: "A" },
    { number: 2, type: "true_false", content: text("Câu 2"), statements: [text("a"), text("b"), text("c"), text("d")], answer: [true, false, true, true] },
    { number: 3, type: "short_answer", content: text("Câu 3"), answer: "-3" },
  ] as any[],
});

describe("validateBundle", () => {
  it("accepts minimal valid bundle", () => {
    const r = validateBundle(base());
    expect(r.ok).toBe(true);
  });

  it("rejects duplicate question numbers", () => {
    const b = base();
    b.questions[1].number = 1;
    const r = validateBundle(b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toContain("questions[1].number");
  });

  it("rejects unknown groupId", () => {
    const b = base();
    b.questions[0].groupId = "nope";
    const r = validateBundle(b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toContain("questions[0].groupId");
  });

  it("accepts a known groupId", () => {
    const b = base();
    b.groups = [{ id: "g1", content: text("Dẫn") }];
    b.questions[0].groupId = "g1";
    expect(validateBundle(b).ok).toBe(true);
  });

  it("rejects duplicate group ids", () => {
    const b = base();
    b.groups = [{ id: "g1", content: text("a") }, { id: "g1", content: text("b") }];
    const r = validateBundle(b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toContain("groups[1].id");
  });

  it("rejects mcq with 3 choices", () => {
    const b = base();
    b.questions[0].choices = [text("a"), text("b"), text("c")];
    const r = validateBundle(b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.path.startsWith("questions[0].choices"))).toBe(true);
  });

  it("rejects true_false answer of length 3", () => {
    const b = base();
    b.questions[1].answer = [true, false, true];
    expect(validateBundle(b).ok).toBe(false);
  });

  it("rejects mcq answer outside A-D", () => {
    const b = base();
    b.questions[0].answer = "E";
    expect(validateBundle(b).ok).toBe(false);
  });

  it("rejects bad code and reports path exam.code", () => {
    const b = base();
    b.exam.code = "Bad Code!";
    const r = validateBundle(b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toContain("exam.code");
  });

  it("reports exam.title when title is missing", () => {
    const b: any = base();
    delete b.exam.title;
    const r = validateBundle(b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toContain("exam.title");
  });

  it("rejects wrong format id and empty questions and >200 questions", () => {
    expect(validateBundle({ ...base(), format: "ttc-exam/v2" }).ok).toBe(false);
    expect(validateBundle({ ...base(), questions: [] }).ok).toBe(false);
    const many = Array.from({ length: 201 }, (_, i) => ({ number: i + 1, type: "short_answer", content: text("x"), answer: "1" }));
    expect(validateBundle({ ...base(), questions: many }).ok).toBe(false);
  });

  it("rejects non-object input", () => {
    expect(validateBundle(null).ok).toBe(false);
    expect(validateBundle("x").ok).toBe(false);
  });

  it("rejects image widthPct out of range and zero points", () => {
    const b = base();
    b.questions[0].content = [{ type: "image", src: "images/a.webp", widthPct: 5 }];
    expect(validateBundle(b).ok).toBe(false);
    const c = base();
    c.questions[0].points = 0;
    expect(validateBundle(c).ok).toBe(false);
  });

  it("accepts table blocks with spans", () => {
    const b = base();
    b.questions[2].content = [{ type: "table", rows: [[{ text: "X", colSpan: 2 }], [{ text: "a" }, { text: "b" }]] }];
    expect(validateBundle(b).ok).toBe(true);
  });

  it("normalizes NFD text to NFC", () => {
    const b = base();
    b.questions[0].content = text("Câu".normalize("NFD"));
    const r = validateBundle(b);
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.bundle.questions[0].content[0] as any).text).toBe("Câu".normalize("NFC"));
  });
});

describe("examBundleJsonSchema", () => {
  it("exposes format const", () => {
    expect(JSON.stringify(examBundleJsonSchema())).toContain("ttc-exam/v1");
  });
});

describe("collectImageSrcs", () => {
  it("finds images in groups, content, choices, statements and solutions", () => {
    const img = (s: string) => ({ type: "image" as const, src: s });
    const b = base();
    b.groups = [{ id: "g1", content: [img("images/g.webp")] }];
    b.questions[0].content = [img("images/q.webp")];
    b.questions[0].choices[1] = [img("images/c.webp")];
    b.questions[1].statements[0] = [img("images/s.webp")];
    b.questions[2].solution = [img("images/sol.webp")];
    const r = validateBundle(b);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(collectImageSrcs(r.bundle).sort()).toEqual(
        ["images/c.webp", "images/g.webp", "images/q.webp", "images/s.webp", "images/sol.webp"],
      );
    }
  });
});

describe("videoUrl", () => {
  const withVideo = (v: unknown) => {
    const b = base();
    b.questions[2].videoUrl = v;
    return validateBundle(b);
  };
  it("accepts https on any host and null", () => {
    expect(withVideo("https://example.com/v?x=1").ok).toBe(true);
    expect(withVideo(null).ok).toBe(true);
  });
  it("rejects other schemes, relative and empty values", () => {
    for (const v of ["javascript:alert(1)", "data:text/html,x", "http://example.com/v", "//example.com/v", "/v", "", "ftp://a.b/c"]) {
      const r = withVideo(v);
      expect(r.ok, v).toBe(false);
      if (!r.ok) expect(r.issues.map((i) => i.path)).toContain("questions[2].videoUrl");
    }
  });
});
