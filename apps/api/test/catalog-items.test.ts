import { foldVi } from "@ttc/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { assignments, catalogItems } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedStudent, seedSubmittedAttempt } from "./helpers";

let h: Harness;
let req: Harness["req"];
let t: Awaited<ReturnType<Harness["login"]>>;
let n: string;
let e1: string;

async function newExam(code: string, publish = true, extra: Record<string, unknown> = {}) {
  const r = await req("POST", "/exams/import", { cookie: t.cookie, body: makeBundle(code, undefined, extra) });
  expect(r.status).toBe(201);
  const id = (await j(r)).examId as string;
  if (publish) expect((await req("POST", `/exams/${id}/publish?force=true`, { cookie: t.cookie })).status).toBe(200);
  return id;
}
const newNode = async (title: string, track = "toan10") =>
  (await j(await req("POST", "/catalog/nodes", { cookie: t.cookie, body: { track, title } }))).id as string;
const place = (body: Record<string, unknown>) => req("POST", "/catalog/items", { cookie: t.cookie, body });
const placed = async (body: Record<string, unknown>) => {
  const r = await place(body);
  expect(r.status).toBe(201);
  return j(r);
};
const itemRow = async (id: string) => (await h.db.select().from(catalogItems).where(eq(catalogItems.id, id)))[0]!;
const asgRow = async (id: string) => (await h.db.select().from(assignments).where(eq(assignments.id, id)))[0];
const get = async (path: string) => j(await req("GET", path, { cookie: t.cookie }));
const newDoc = async (title: string) =>
  (await j(await req("POST", "/documents/video", {
    cookie: t.cookie,
    body: { title, category: "Sách lý thuyết", visibility: "public", videoUrl: "https://youtu.be/abc" },
  }))).id as string;
const attempt = (assignmentId: string, studentId: string, score: number) =>
  seedSubmittedAttempt(h.db, {
    assignmentId, studentId, score, maxScore: 10, submittedAt: new Date("2026-12-16T09:00:00Z"),
    answers: [1, 2, 3].map((number) => ({ number, response: null, correct: false, points: 0 })),
  });

beforeEach(async () => {
  h = await createHarness();
  req = h.req;
  t = await h.login({ role: "teacher" });
  n = await newNode("Ôn tập");
  e1 = await newExam("e1");
});

describe("catalog items", () => {
  it("places a practice exam with a hidden library assignment that teacher lists never show", async () => {
    const item = await placed({ nodeId: n, examId: e1, purpose: "practice" });
    expect(item).toMatchObject({ kind: "exam", examId: e1, purpose: "practice", badge: "ÔN TẬP", title: "Đề e1" });
    const asgId = (await itemRow(item.id)).assignmentId!;
    expect(await asgRow(asgId)).toMatchObject({ audience: "library", mode: "practice", maxAttempts: null, dueAt: null, reveal: "after_submit" });
    expect((await get(`/catalog/nodes/${n}/items`)).map((x: any) => x.id)).toEqual([item.id]);
    expect((await get("/catalog"))[0].itemCount).toBe(1);

    const s = await seedStudent(h.db);
    const c = await seedClass(h.db, t.id, { code: "CLS001", members: [{ userId: s.id, status: "active" }] });
    await attempt(asgId, s.id, 7);
    expect(await get("/assignments")).toEqual([]);
    expect(await get(`/classes/${c.id}/assignments`)).toEqual([]);
    const overview = await get("/teacher/overview");
    expect([overview.openAssignments, overview.submissions7d]).toEqual([[], 0]);
    const stats = await get(`/students/${s.id}/stats`);
    expect([stats.history, stats.avg10, stats.doneCount]).toEqual([[], null, 0]);
    const detail = await get(`/classes/${c.id}`);
    expect([detail.class.avg10, detail.members[0].avg10, detail.members[0].submittedCount]).toEqual([null, null, 0]);
    expect((await req("GET", `/assignments/${asgId}/scores`, { cookie: t.cookie })).status).toBe(404);
    expect((await req("GET", `/assignments/${asgId}/export?format=csv`, { cookie: t.cookie })).status).toBe(404);
  });

  it("selftest copies the exam duration and follows later duration edits", async () => {
    const item = await placed({ nodeId: n, examId: e1, purpose: "selftest" });
    const asgId = (await itemRow(item.id)).assignmentId!;
    expect(await asgRow(asgId)).toMatchObject({ mode: "test", durationMinutes: 90, shuffleQuestions: true, shuffleChoices: true });
    expect((await req("PATCH", `/exams/${e1}`, { cookie: t.cookie, body: { durationMinutes: 45 } })).status).toBe(200);
    expect((await asgRow(asgId))!.durationMinutes).toBe(45);
  });

  it("refuses drafts, duplicates, a document with a purpose", async () => {
    const draft = await newExam("d1", false);
    const r1 = await place({ nodeId: n, examId: draft, purpose: "practice" });
    expect([r1.status, (await j(r1)).error]).toEqual([409, "exam_not_published"]);
    await placed({ nodeId: n, examId: e1, purpose: "practice" });
    const before = (await h.db.select().from(assignments)).length;
    const r2 = await place({ nodeId: n, examId: e1, purpose: "selftest" });
    expect([r2.status, (await j(r2)).error]).toEqual([409, "already_placed"]);
    expect((await h.db.select().from(assignments)).length).toBe(before);
    const d = await newDoc("Sách");
    expect((await place({ nodeId: n, documentId: d, purpose: "practice" })).status).toBe(400);
    expect((await place({ nodeId: n, examId: e1 })).status).toBe(400);
    expect((await place({ nodeId: n })).status).toBe(400);
    const doc = await placed({ nodeId: n, documentId: d });
    expect(doc).toMatchObject({ kind: "document", documentId: d, purpose: null, badge: "LÝ THUYẾT", category: "Sách lý thuyết" });
    const other = await h.login({ role: "teacher" });
    const theirs = await j(await req("POST", "/catalog/nodes", { cookie: other.cookie, body: { track: "toan10", title: "x" } }));
    expect((await req("POST", "/catalog/items", { cookie: other.cookie, body: { nodeId: n, examId: e1, purpose: "practice" } })).status).toBe(404);
    expect((await req("POST", "/catalog/items", { cookie: other.cookie, body: { nodeId: theirs.id, documentId: d } })).status).toBe(404);
    expect((await req("PATCH", `/catalog/items/${doc.id}`, { cookie: other.cookie, body: { sortOrder: 1 } })).status).toBe(404);
    expect((await req("DELETE", `/catalog/items/${doc.id}`, { cookie: other.cookie })).status).toBe(404);
    expect((await req("GET", `/catalog/nodes/${n}/items`, { cookie: other.cookie })).status).toBe(404);
    expect((await req("PATCH", `/catalog/items/${doc.id}`, { cookie: t.cookie, body: { purpose: "practice" } })).status).toBe(400);
  });

  it("blocks library placement while a test is running and blocks a new test while the exam is in the library", async () => {
    const c = await seedClass(h.db, t.id, { code: "CLS001" });
    const test = (examId: string, force?: boolean) =>
      req("POST", "/assignments", { cookie: t.cookie, body: { examId, mode: "test", targets: { classIds: [c.id] }, force } });
    expect((await test(e1)).status).toBe(201);
    const blocked = await place({ nodeId: n, examId: e1, purpose: "practice" });
    expect([blocked.status, await j(blocked)]).toEqual([409, { error: "exam_answers_exposed", reason: "test" }]);
    const graded = await placed({ nodeId: n, examId: e1, purpose: "graded" });
    const flip = await req("PATCH", `/catalog/items/${graded.id}`, { cookie: t.cookie, body: { purpose: "selftest" } });
    expect(flip.status).toBe(409);
    expect((await req("PATCH", `/catalog/items/${graded.id}`, { cookie: t.cookie, body: { purpose: "selftest", force: true } })).status).toBe(200);
    expect((await place({ nodeId: await newNode("khác"), examId: e1, purpose: "practice", force: true })).status).toBe(201);

    const e2 = await newExam("e2");
    await placed({ nodeId: n, examId: e2, purpose: "practice" });
    const r = await test(e2);
    expect([r.status, await j(r)]).toEqual([409, { error: "exam_answers_exposed", reason: "library" }]);
    expect((await test(e2, true)).status).toBe(201);
  });

  it("graded items have no hidden assignment, and the exam cannot be deleted while placed", async () => {
    const item = await placed({ nodeId: n, examId: e1, purpose: "graded" });
    expect(item).toMatchObject({ purpose: "graded", badge: "KIỂM TRA" });
    expect((await itemRow(item.id)).assignmentId).toBeNull();
    expect((await req("POST", `/exams/${e1}/unpublish`, { cookie: t.cookie })).status).toBe(200);
    const del = await req("DELETE", `/exams/${e1}`, { cookie: t.cookie });
    expect([del.status, (await j(del)).error]).toEqual([409, "exam_in_library"]);
  });

  it("moving keeps the assignment, changing purpose replaces it, removing drops it unless attempts exist", async () => {
    const item = await placed({ nodeId: n, examId: e1, purpose: "practice" });
    const first = (await itemRow(item.id)).assignmentId!;
    const n2 = await newNode("Cuối kỳ");
    const moved = await j(await req("PATCH", `/catalog/items/${item.id}`, { cookie: t.cookie, body: { nodeId: n2 } }));
    expect(moved.nodeId).toBe(n2);
    expect((await itemRow(item.id)).assignmentId).toBe(first);
    await req("PATCH", `/catalog/items/${item.id}`, { cookie: t.cookie, body: { purpose: "selftest" } });
    const second = (await itemRow(item.id)).assignmentId!;
    expect(second).not.toBe(first);
    expect((await asgRow(second))!.mode).toBe("test");
    expect(await asgRow(first)).toBeUndefined();

    const s = await h.login({ role: "student" });
    const a = await attempt(second, s.id, 5);
    expect((await req("DELETE", `/catalog/items/${item.id}`, { cookie: t.cookie })).status).toBe(204);
    expect(await asgRow(second)).toBeDefined();
    expect((await req("GET", `/attempts/${a.id}/result`, { cookie: s.cookie })).status).toBe(200);

    const unused = await placed({ nodeId: n, examId: e1, purpose: "practice" });
    const third = (await itemRow(unused.id)).assignmentId!;
    expect((await req("DELETE", `/catalog/items/${unused.id}`, { cookie: t.cookie })).status).toBe(204);
    expect(await asgRow(third)).toBeUndefined();
  });

  it("places by path, creating missing nodes once", async () => {
    const e2 = await newExam("e2");
    const path = { track: "toan11", titles: ["Ôn tập", "Chương 4. Vectơ"] };
    const a = await placed({ path, examId: e1, purpose: "practice" });
    const b = await placed({ path, examId: e2, purpose: "practice" });
    expect(a.nodeId).toBe(b.nodeId);
    expect((await get("/catalog")).filter((x: any) => x.track === "toan11")).toHaveLength(2);
    // Xếp trùng thì không để lại mục mới.
    const dup = await place({ path, examId: e1, purpose: "practice" });
    expect(dup.status).toBe(409);
    expect(await get("/catalog")).toHaveLength(3);
  });

  it("import stores exam.catalog as a suggestion only", async () => {
    const id = await newExam("e9", false, { catalog: ["Toán 10", "Ôn tập"] });
    expect((await get(`/exams/${id}`)).exam.catalogPath).toEqual(["Toán 10", "Ôn tập"]);
    expect((await get(`/exams/${e1}`)).exam.catalogPath).toBeNull();
    expect((await get("/catalog")).map((x: any) => x.id)).toEqual([n]);
    const bad = await req("POST", "/exams/import", { cookie: t.cookie, body: makeBundle("e10", undefined, { catalog: ["Toán 9", "x"] }) });
    expect(bad.status).toBe(400);
    expect((await j(bad)).issues.map((i: any) => i.path)).toContain("exam.catalog[0]");
  });

  it("renaming an exam or a document updates search text", async () => {
    const d = await newDoc("Sách");
    const exam = await placed({ nodeId: n, examId: e1, purpose: "practice" });
    const doc = await placed({ nodeId: n, documentId: d });
    await req("PATCH", `/exams/${e1}`, { cookie: t.cookie, body: { title: "Đường thẳng" } });
    await req("PATCH", `/documents/${d}`, { cookie: t.cookie, body: { title: "Lượng giác" } });
    expect((await itemRow(exam.id)).searchText).toBe(foldVi("Đường thẳng"));
    expect((await itemRow(doc.id)).searchText).toBe(foldVi("Lượng giác"));
  });

  it("class and member averages count graded tests only", async () => {
    const s = await seedStudent(h.db);
    const c = await seedClass(h.db, t.id, { code: "CLS001", members: [{ userId: s.id, status: "active" }] });
    const practice = await seedAssignment(h.db, { examId: e1, teacherId: t.id, mode: "practice", classId: c.id });
    const test = await seedAssignment(h.db, { examId: e1, teacherId: t.id, mode: "test", classId: c.id });
    await attempt(practice.id, s.id, 2);
    await attempt(test.id, s.id, 8);
    expect((await get("/classes"))[0].avg10).toBe(8);
    const member = (await get(`/classes/${c.id}`)).members[0];
    expect([member.avg10, member.submittedCount]).toEqual([8, 2]);
  });
});
