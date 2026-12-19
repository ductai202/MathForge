import { validateBundle } from "@ttc/core";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { exams, questionGroups, questions } from "../src/db/schema";
import { createHarness, fakePng, makeBundle, type Harness } from "./harness";
import { j } from "./helpers";

let h: Harness;
let t: Awaited<ReturnType<Harness["login"]>>;
let imageId: string;
let n = 0;
const code = () => `ex-${++n}`;
const NIL = "00000000-0000-4000-8000-000000000000";

beforeAll(async () => {
  h = await createHarness();
  t = await h.login();
  imageId = (await h.upload({ cookie: t.cookie }, fakePng(5))).body.id;
});

async function mk(c = code(), tweak?: (b: any) => void) {
  const b: any = makeBundle(c, imageId);
  tweak?.(b);
  const res = await h.req("POST", "/exams/import", { cookie: t.cookie, body: b });
  expect(res.status).toBe(201);
  return { id: (await j(res)).examId as string, code: c, bundle: b };
}
const get = (id: string) => h.req("GET", `/exams/${id}`, { cookie: t.cookie });
const patchQ = (id: string, num: number | string, body: unknown) => h.req("PATCH", `/exams/${id}/questions/${num}`, { cookie: t.cookie, body });
const unflag = (b: any) => (b.questions[2].tags = []);

describe("GET /exams", () => {
  it("lists with questionCount, flaggedCount, source, dates, newest first", async () => {
    const a = await mk(code());
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const b = await mk(code(), unflag);
    const res = await h.req("GET", "/exams", { cookie: t.cookie });
    expect(res.status).toBe(200);
    const items = (await j(res)).items as any[];
    const ia = items.find((i) => i.id === a.id);
    const ib = items.find((i) => i.id === b.id);
    expect(ia).toEqual({ id: a.id, code: a.code, title: `Đề ${a.code}`, status: "draft", source: "web", questionCount: 3, flaggedCount: 1, createdAt: expect.any(String), publishedAt: null });
    expect(ib.flaggedCount).toBe(0);
    expect(items.indexOf(ib)).toBeLessThan(items.indexOf(ia));
  });

  it("filters by status", async () => {
    const d = await mk(code(), unflag);
    const p = await mk(code(), unflag);
    await h.req("POST", `/exams/${p.id}/publish`, { cookie: t.cookie });
    const ids = async (q: string) => ((await j(await h.req("GET", `/exams${q}`, { cookie: t.cookie }))).items as any[]).map((i) => i.id);
    const pub = await ids("?status=published");
    expect(pub).toContain(p.id);
    expect(pub).not.toContain(d.id);
    const dr = await ids("?status=draft");
    expect(dr).toContain(d.id);
    expect(dr).not.toContain(p.id);
    expect(await ids("?status=archived")).toEqual([]);
  });

  it("rejects an unknown status with 400", async () => {
    expect((await h.req("GET", "/exams?status=bogus", { cookie: t.cookie })).status).toBe(400);
  });

  it("searches q in title and code, case-insensitively, treating % and _ literally", async () => {
    const special = await mk("hsa-dot-1", (b) => (b.exam.title = "Đề HSA số 100% thật_sự"));
    await mk("other-1", (b) => (b.exam.title = "Khác hẳn"));
    const find = async (q: string) => ((await j(await h.req("GET", `/exams?q=${encodeURIComponent(q)}`, { cookie: t.cookie }))).items as any[]).map((i) => i.id);
    expect(await find("hsa")).toContain(special.id);
    expect(await find("HSA SỐ")).toContain(special.id);
    expect(await find("dot-1")).toEqual([special.id]);
    expect(await find("100%")).toEqual([special.id]);
    expect(await find("%")).toEqual([special.id]);
    expect(await find("_s")).toEqual([special.id]);
    expect(await find("zzzz-not-there")).toEqual([]);
    const both = await h.req("GET", `/exams?q=hsa&status=published`, { cookie: t.cookie });
    expect((await j(both)).items).toEqual([]);
  });

  it("requires a teacher session: 401, 403 for students, 401 for API keys", async () => {
    expect((await h.req("GET", "/exams")).status).toBe(401);
    const s = await h.login({ role: "student" });
    const res = await h.req("GET", "/exams", { cookie: s.cookie });
    expect(res.status).toBe(403);
    expect(await j(res)).toEqual({ error: "forbidden" });
    const key = await h.makeKey(t.cookie);
    expect((await h.req("GET", "/exams", { key })).status).toBe(401);
  });

  it("students are blocked from every teacher route", async () => {
    const s = await h.login({ role: "student" });
    const e = await mk();
    const calls: [string, string, unknown?][] = [
      ["GET", `/exams/${e.id}`],
      ["PATCH", `/exams/${e.id}`, { title: "x" }],
      ["POST", `/exams/${e.id}/publish`],
      ["POST", `/exams/${e.id}/unpublish`],
      ["DELETE", `/exams/${e.id}`],
      ["PATCH", `/exams/${e.id}/questions/1`, { tags: [] }],
      ["POST", "/exams/import", makeBundle(code())],
      ["POST", "/api-keys", { name: "x" }],
    ];
    for (const [m, p, body] of calls) expect((await h.req(m, p, { cookie: s.cookie, body })).status, `${m} ${p}`).toBe(403);
    expect((await get(e.id)).status).toBe(200);
  });
});

describe("GET /exams/:id", () => {
  it("returns {exam, groups, questions} in ExamBundle shape, answers included", async () => {
    const e = await mk();
    const res = await get(e.id);
    expect(res.status).toBe(200);
    const body = await j(res);
    expect(Object.keys(body).sort()).toEqual(["exam", "groups", "questions"]);
    expect(body.exam).toMatchObject({ id: e.id, code: e.code, status: "draft", source: "web", title: `Đề ${e.code}`, durationMinutes: 90, scale: 10, description: "mô tả", tags: ["hsa"], publishedAt: null });
    expect(body.groups).toEqual([{ id: "g1", content: e.bundle.groups[0].content }]);
    expect(body.questions.map((q: any) => q.number)).toEqual([1, 2, 3]);
    expect(body.questions[0]).toMatchObject({ type: "mcq", answer: "B", groupId: "g1" });
    expect(body.questions[1]).toMatchObject({ type: "true_false", answer: [true, false, true, false], groupId: null });
    expect(body.questions[2]).toMatchObject({ type: "short_answer", answer: "-3", accept: ["−3"] });
    // trả về cùng hình dạng bundle: thêm `format` là validate lại được
    const v = validateBundle({ format: "ttc-exam/v1", ...body });
    expect(v.ok, JSON.stringify(v)).toBe(true);
  });

  it("round-trips the imported bundle (content identical)", async () => {
    const e = await mk();
    const body = await j(await get(e.id));
    const orig = e.bundle;
    for (let i = 0; i < 3; i++) expect(body.questions[i]).toMatchObject(orig.questions[i]);
    expect(body.groups).toEqual(orig.groups);
  });

  it("omits null optionals instead of returning nulls that break the schema", async () => {
    const e = await mk(code(), (b) => {
      b.exam = { title: "T", code: b.exam.code };
    });
    const body = await j(await get(e.id));
    for (const k of ["durationMinutes", "description", "scale", "tfScale"]) expect(body.exam).not.toHaveProperty(k);
    expect(body.questions[1]).not.toHaveProperty("solution");
    expect(body.questions[1]).not.toHaveProperty("level");
    expect(validateBundle({ format: "ttc-exam/v1", ...body }).ok).toBe(true);
  });

  it("keeps tfScale and scale", async () => {
    const e = await mk(code(), (b) => {
      b.exam.tfScale = [0.2, 0.3, 0.6, 1];
      b.exam.scale = null;
    });
    const body = await j(await get(e.id));
    expect(body.exam.tfScale).toEqual([0.2, 0.3, 0.6, 1]);
  });

  it("404 for unknown or malformed ids", async () => {
    expect((await get(NIL)).status).toBe(404);
    expect((await get("garbage")).status).toBe(404);
  });
});

describe("PATCH /exams/:id", () => {
  it("edits title, durationMinutes, tags, description (NFC) and returns the exam", async () => {
    const e = await mk();
    const res = await h.req("PATCH", `/exams/${e.id}`, { cookie: t.cookie, body: { title: "  Tên mới ".normalize("NFD"), durationMinutes: 45, tags: ["a", "b"], description: "d" } });
    expect(res.status).toBe(200);
    const { exam } = await j(res);
    expect(exam).toMatchObject({ title: "Tên mới".normalize("NFC"), durationMinutes: 45, tags: ["a", "b"], description: "d" });
    const [row] = await h.db.select().from(exams).where(eq(exams.id, e.id));
    expect(row!.title).toBe("Tên mới".normalize("NFC"));
  });

  it("can clear durationMinutes and description with null; leaves other fields alone", async () => {
    const e = await mk();
    const res = await h.req("PATCH", `/exams/${e.id}`, { cookie: t.cookie, body: { durationMinutes: null, description: null } });
    const { exam } = await j(res);
    expect(exam).not.toHaveProperty("durationMinutes");
    expect(exam).not.toHaveProperty("description");
    expect(exam.title).toBe(`Đề ${e.code}`);
    expect(exam.tags).toEqual(["hsa"]);
  });

  it("rejects bad values, unknown fields (code, status) and empty bodies with 400", async () => {
    const e = await mk();
    for (const body of [{ title: "" }, { title: 5 }, { durationMinutes: 0 }, { durationMinutes: 1.5 }, { durationMinutes: "9" }, { tags: "a" }, { tags: [1] }, { description: 3 }, { code: "new-code" }, { status: "published" }, {}, [], "x"]) {
      expect((await h.req("PATCH", `/exams/${e.id}`, { cookie: t.cookie, body })).status, JSON.stringify(body)).toBe(400);
    }
    const [row] = await h.db.select().from(exams).where(eq(exams.id, e.id));
    expect(row).toMatchObject({ code: e.code, status: "draft" });
  });

  it("404 for unknown exam; works on a published exam too", async () => {
    expect((await h.req("PATCH", `/exams/${NIL}`, { cookie: t.cookie, body: { title: "x" } })).status).toBe(404);
    const e = await mk(code(), unflag);
    await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    expect((await h.req("PATCH", `/exams/${e.id}`, { cookie: t.cookie, body: { title: "sau publish" } })).status).toBe(200);
  });
});

describe("publish / unpublish", () => {
  it("blocks publishing with flagged questions (409 + count), force bypasses", async () => {
    const e = await mk();
    const res = await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    expect(res.status).toBe(409);
    expect(await j(res)).toEqual({ error: "has_flagged_questions", count: 1 });
    const [still] = await h.db.select().from(exams).where(eq(exams.id, e.id));
    expect(still!.status).toBe("draft");
    const forced = await h.req("POST", `/exams/${e.id}/publish?force=true`, { cookie: t.cookie });
    expect(forced.status).toBe(200);
    expect(await j(forced)).toEqual({ status: "published" });
  });

  it("counts every flagged question", async () => {
    const e = await mk(code(), (b) => (b.questions[0].tags = ["can-kiem-tra", "x"]));
    const res = await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    expect(await j(res)).toEqual({ error: "has_flagged_questions", count: 2 });
  });

  it("fixing the answer and removing the flag lets publish through; publishedAt is set", async () => {
    const e = await mk();
    const fix = await patchQ(e.id, 3, { answer: "5", tags: [] });
    expect(fix.status).toBe(200);
    h.clock.now = new Date("2026-12-20T01:02:03Z");
    const res = await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    expect(res.status).toBe(200);
    expect(await j(res)).toEqual({ status: "published" });
    const [row] = await h.db.select().from(exams).where(eq(exams.id, e.id));
    expect(row).toMatchObject({ status: "published", publishedAt: h.clock.now });
    const list = (await j(await h.req("GET", "/exams?status=published", { cookie: t.cookie }))).items.find((i: any) => i.id === e.id);
    expect(list.publishedAt).toBe("2026-12-20T01:02:03.000Z");
  });

  it("publishing twice is idempotent and keeps the first publishedAt", async () => {
    const e = await mk(code(), unflag);
    await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    const [a] = await h.db.select().from(exams).where(eq(exams.id, e.id));
    h.clock.now = new Date(h.clock.now.getTime() + 5000);
    const res = await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    expect(res.status).toBe(200);
    const [b] = await h.db.select().from(exams).where(eq(exams.id, e.id));
    expect(b!.publishedAt).toEqual(a!.publishedAt);
  });

  it("unpublish returns to draft and clears publishedAt; on a draft it is a no-op 200", async () => {
    const e = await mk(code(), unflag);
    await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    const res = await h.req("POST", `/exams/${e.id}/unpublish`, { cookie: t.cookie });
    expect(res.status).toBe(200);
    expect(await j(res)).toEqual({ status: "draft" });
    const [row] = await h.db.select().from(exams).where(eq(exams.id, e.id));
    expect(row).toMatchObject({ status: "draft", publishedAt: null });
    expect(await j(await h.req("POST", `/exams/${e.id}/unpublish`, { cookie: t.cookie }))).toEqual({ status: "draft" });
  });

  it("unpublish of an archived exam is 409 not_published", async () => {
    const e = await mk();
    await h.db.update(exams).set({ status: "archived" }).where(eq(exams.id, e.id));
    const res = await h.req("POST", `/exams/${e.id}/unpublish`, { cookie: t.cookie });
    expect(res.status).toBe(409);
    expect((await j(res)).error).toBe("not_published");
  });

  it("404 for unknown exams", async () => {
    expect((await h.req("POST", `/exams/${NIL}/publish`, { cookie: t.cookie })).status).toBe(404);
    expect((await h.req("POST", `/exams/${NIL}/unpublish`, { cookie: t.cookie })).status).toBe(404);
    expect((await h.req("POST", "/exams/xx/publish", { cookie: t.cookie })).status).toBe(404);
  });
});

describe("PATCH /exams/:id/questions/:number", () => {
  it("changes an mcq answer and returns the question", async () => {
    const e = await mk();
    const res = await patchQ(e.id, 1, { answer: "D" });
    expect(res.status).toBe(200);
    expect((await j(res)).question).toMatchObject({ number: 1, answer: "D", groupId: "g1", type: "mcq" });
    const body = await j(await get(e.id));
    expect(body.questions[0].answer).toBe("D");
    expect(body.questions[0].choices).toHaveLength(4);
  });

  it("rejects invalid answers per type with 400 and an issue path", async () => {
    const e = await mk();
    const bad: [number, unknown][] = [
      [1, "E"],
      [1, ""],
      [1, ["A"]],
      [1, 1],
      [2, [true, false, true]],
      [2, [true, false, true, "x"]],
      [2, "A"],
      [3, ""],
      [3, 5],
      [3, [1]],
      [3, null],
    ];
    for (const [num, answer] of bad) {
      const res = await patchQ(e.id, num, { answer });
      expect(res.status, `${num} ${JSON.stringify(answer)}`).toBe(400);
      const body = await j(res);
      expect(body.error).toBe("invalid_question");
      expect(body.issues[0].path).toMatch(/^answer/);
    }
    const body = await j(await get(e.id));
    expect(body.questions.map((q: any) => q.answer)).toEqual(["B", [true, false, true, false], "-3"]);
  });

  it("accepts valid true_false and short answers (Vietnamese styles) and sets/clears accept", async () => {
    const e = await mk();
    expect((await patchQ(e.id, 2, { answer: [false, false, false, true] })).status).toBe(200);
    const r = await patchQ(e.id, 3, { answer: "1,5", accept: ["3/2", "1.5"] });
    expect((await j(r)).question).toMatchObject({ answer: "1,5", accept: ["3/2", "1.5"] });
    const cleared = await j(await patchQ(e.id, 3, { accept: null }));
    expect(cleared.question).not.toHaveProperty("accept");
    expect((await patchQ(e.id, 3, { accept: "3/2" })).status).toBe(400);
    const stored = await h.db.select().from(questions).where(eq(questions.examId, e.id));
    expect(stored.find((q) => q.number === 3)!.accept).toBeNull();
  });

  it("an answer that looks like a number stays a string", async () => {
    const e = await mk();
    await patchQ(e.id, 3, { answer: "4" });
    const q = (await j(await get(e.id))).questions[2];
    expect(q.answer).toBe("4");
  });

  it("removes the can-kiem-tra tag via tags, which drops flaggedCount to 0", async () => {
    const e = await mk();
    const before = (await j(await h.req("GET", "/exams", { cookie: t.cookie }))).items.find((i: any) => i.id === e.id);
    expect(before.flaggedCount).toBe(1);
    expect((await patchQ(e.id, 3, { tags: [] })).status).toBe(200);
    const after = (await j(await h.req("GET", "/exams", { cookie: t.cookie }))).items.find((i: any) => i.id === e.id);
    expect(after.flaggedCount).toBe(0);
    expect((await patchQ(e.id, 3, { tags: "x" })).status).toBe(400);
    expect((await patchQ(e.id, 3, { tags: [1] })).status).toBe(400);
  });

  it("edits solution (blocks) and videoUrl; null clears them", async () => {
    const e = await mk();
    const sol = [{ type: "text", text: "Lời giải mới $x$" }];
    const r = await patchQ(e.id, 1, { solution: sol, videoUrl: "https://youtu.be/abc" });
    expect((await j(r)).question).toMatchObject({ solution: sol, videoUrl: "https://youtu.be/abc" });
    const c = await j(await patchQ(e.id, 1, { solution: null, videoUrl: null }));
    expect(c.question).not.toHaveProperty("solution");
    expect(c.question).not.toHaveProperty("videoUrl");
    expect((await patchQ(e.id, 1, { solution: [{ type: "nope" }] })).status).toBe(400);
    expect((await patchQ(e.id, 1, { solution: "text" })).status).toBe(400);
  });

  it("validates images in a new solution against existing assets", async () => {
    const e = await mk();
    const bad = await patchQ(e.id, 1, { solution: [{ type: "image", src: `asset:${NIL}` }] });
    expect(bad.status).toBe(400);
    expect((await j(bad)).issues[0]).toEqual({ path: "solution[0].src", message: "asset không tồn tại" });
    expect((await patchQ(e.id, 1, { solution: [{ type: "image", src: "images/a.webp" }] })).status).toBe(400);
    expect((await patchQ(e.id, 1, { solution: [{ type: "image", src: `asset:${imageId}` }] })).status).toBe(200);
  });

  it("edits stem, option texts, level and tags; keeps figures; refreshes search_text", async () => {
    const e = await mk();
    const content = [
      { type: "text", text: "Tìm giá trị cực đại của hàm số $y=x^3-3x$." },
      { type: "image", src: `asset:${imageId}`, alt: "Đồ thị" },
    ];
    const choices = ["-2", "0", "1", "2"].map((v) => [{ type: "text", text: `$y=${v}$` }]);
    const res = await patchQ(e.id, 1, { content, choices, level: "VD", tags: ["Hàm số", "Cực trị"] });
    expect(res.status).toBe(200);
    const body = await j(res);
    expect(body.regraded).toBe(0);
    expect(body.question).toMatchObject({ content, choices, level: "VD", tags: ["Hàm số", "Cực trị"], answer: "B", groupId: "g1" });
    expect((await j(await get(e.id))).questions[0]).toEqual(body.question);
    const [row] = (await h.db.select().from(questions).where(eq(questions.examId, e.id))).filter((q) => q.number === 1);
    expect(row!.searchText).toBe("tim gia tri cuc dai cua ham so y=x^3-3x . y=-2 y=0 y=1 y=2");
    const cleared = await j(await patchQ(e.id, 1, { level: null }));
    expect(cleared.question).not.toHaveProperty("level");
  });

  it("edits true/false statement texts (including table cells) without touching the answer", async () => {
    const e = await mk();
    const statements = [
      [{ type: "text", text: "Hàm số đạt cực đại tại $x=-1$." }],
      [{ type: "text", text: "Đồ thị đi qua $(1;2)$." }],
      [{ type: "table", rows: [[{ text: "x" }, { text: "-1" }]] }],
      [{ type: "text", text: "Cực tiểu bằng $-2$." }],
    ];
    const res = await patchQ(e.id, 2, { statements });
    expect(res.status).toBe(200);
    expect((await j(res)).question).toMatchObject({ statements, answer: [true, false, true, false] });
  });

  it("rejects blank texts, a changed number of options, fields of another type and bad images", async () => {
    const e = await mk();
    const before = (await j(await get(e.id))).questions;
    const txt = (text: string) => [{ type: "text", text }];
    const four = [txt("1"), txt("2"), txt("3"), txt("4")];
    const bad: [number, unknown, string][] = [
      [1, { content: [] }, "content"],
      [1, { content: txt("  \n ") }, "content"],
      [1, { content: null }, "content"],
      [1, { choices: four.slice(0, 3) }, "choices"],
      [1, { choices: [...four, txt("5")] }, "choices"],
      [1, { choices: [txt("1"), [], txt("3"), txt("4")] }, "choices[1]"],
      [2, { statements: [txt("a"), txt("b"), txt(" "), txt("d")] }, "statements[2]"],
      [2, { choices: four }, "choices"],
      [1, { statements: four }, "statements"],
      [1, { content: [{ type: "image", src: `asset:${NIL}` }] }, "content[0].src"],
      [1, { choices: [txt("1"), txt("2"), [{ type: "image", src: "a.png" }], txt("4")] }, "choices[2][0].src"],
      [1, { level: 3 }, "level"],
    ];
    for (const [num, body, path] of bad) {
      const res = await patchQ(e.id, num, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      const b = await j(res);
      expect(b.error).toBe("invalid_question");
      expect(b.issues[0].path, JSON.stringify(body)).toBe(path);
    }
    expect((await j(await get(e.id))).questions).toEqual(before);
  });

  it("writes only the columns present in the body (plus search_text)", async () => {
    const e = await mk();
    const where = and(eq(questions.examId, e.id), eq(questions.number, 1));
    // Khoá thừa sẽ mất nếu cột bị ghi lại sau khi đi qua schema.
    const solution = [{ type: "text", text: "giữ nguyên", extra: 1 }];
    const choices = ["1", "2", "3", "4"].map((text) => [{ type: "text", text, extra: 1 }]);
    await h.db.update(questions).set({ solution, choices, searchText: "cu" }).where(where);
    expect((await patchQ(e.id, 1, { level: "VD" })).status).toBe(200);
    const [row] = await h.db.select().from(questions).where(where);
    expect(row!.level).toBe("VD");
    expect(row!.solution).toEqual(solution);
    expect(row!.choices).toEqual(choices);
    expect(row!.searchText).toContain("1 2 3 4");
  });

  it("keeps both of two concurrent edits of different fields", async () => {
    const e = await mk();
    const content = [{ type: "text", text: "Đề mới" }];
    const both = await Promise.all([patchQ(e.id, 1, { content }), patchQ(e.id, 1, { level: "VDC" })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await j(await get(e.id))).questions[0]).toMatchObject({ content, level: "VDC" });
  });

  it("rejects a question body over the JSON limit with 413", async () => {
    const e = await mk();
    const res = await patchQ(e.id, 1, { content: [{ type: "text", text: "a".repeat(300 * 1024) }] });
    expect(res.status).toBe(413);
  });

  it("rejects immutable fields (number, type, points, groupId) and empty bodies", async () => {
    const e = await mk();
    for (const body of [{ number: 9 }, { type: "short_answer" }, { points: 2 }, { groupId: null }, {}, []]) {
      expect((await patchQ(e.id, 1, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("works on a question without a group and on a published exam", async () => {
    const e = await mk(code(), unflag);
    await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    const res = await patchQ(e.id, 2, { answer: [true, true, true, true] });
    expect(res.status).toBe(200);
    expect((await j(res)).question.groupId).toBeNull();
    expect((await j(await get(e.id))).exam.status).toBe("published");
  });

  it("404 for unknown exam, unknown number, malformed number", async () => {
    const e = await mk();
    expect((await patchQ(NIL, 1, { tags: [] })).status).toBe(404);
    expect((await patchQ(e.id, 99, { tags: [] })).status).toBe(404);
    expect((await patchQ(e.id, "abc", { tags: [] })).status).toBe(404);
    expect((await patchQ(e.id, 0, { tags: [] })).status).toBe(404);
    expect((await patchQ(e.id, "1.5", { tags: [] })).status).toBe(404);
  });
});

describe("DELETE /exams/:id", () => {
  it("deletes a draft (204) and cascades its questions and groups", async () => {
    const e = await mk();
    const res = await h.req("DELETE", `/exams/${e.id}`, { cookie: t.cookie });
    expect(res.status).toBe(204);
    expect(await h.db.select().from(exams).where(eq(exams.id, e.id))).toHaveLength(0);
    expect(await h.db.select().from(questions).where(eq(questions.examId, e.id))).toHaveLength(0);
    expect(await h.db.select().from(questionGroups).where(eq(questionGroups.examId, e.id))).toHaveLength(0);
    expect((await get(e.id)).status).toBe(404);
  });

  it("refuses published (and archived) exams with 409 not_draft", async () => {
    const e = await mk(code(), unflag);
    await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    const res = await h.req("DELETE", `/exams/${e.id}`, { cookie: t.cookie });
    expect(res.status).toBe(409);
    expect(await j(res)).toEqual({ error: "not_draft" });
    expect(await h.db.select().from(questions).where(eq(questions.examId, e.id))).toHaveLength(3);
    await h.db.update(exams).set({ status: "archived" }).where(eq(exams.id, e.id));
    expect((await h.req("DELETE", `/exams/${e.id}`, { cookie: t.cookie })).status).toBe(409);
  });

  it("after unpublish the exam can be deleted; the code is then free to import again", async () => {
    const e = await mk(code(), unflag);
    await h.req("POST", `/exams/${e.id}/publish`, { cookie: t.cookie });
    await h.req("POST", `/exams/${e.id}/unpublish`, { cookie: t.cookie });
    expect((await h.req("DELETE", `/exams/${e.id}`, { cookie: t.cookie })).status).toBe(204);
    expect((await h.req("POST", "/exams/import", { cookie: t.cookie, body: makeBundle(e.code) })).status).toBe(201);
  });

  it("404 for unknown exam", async () => {
    expect((await h.req("DELETE", `/exams/${NIL}`, { cookie: t.cookie })).status).toBe(404);
    expect((await h.req("DELETE", "/exams/xyz", { cookie: t.cookie })).status).toBe(404);
  });
});
