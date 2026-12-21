import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { assignments, catalogItems, classCatalogAccess, classes, exams } from "../src/db/schema";
import { createHarness, makeBundle, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedStudent } from "./helpers";
import { seedLibrary, type LibraryFx } from "./library-fixture";

let h: Harness;
let req: Harness["req"];
let fx: LibraryFx;
let cookie: string;

describe("library attempts re-check visibility", () => {
  beforeEach(async () => {
    h = await createHarness();
    req = h.req;
    fx = await seedLibrary(h.db, h.blobs);
    cookie = await h.loginWith(fx.users.s10.username, fx.users.s10.password);
  });
  const start = async (item = fx.items.eA1) =>
    (await j(await req("POST", `/me/library/items/${item}/attempts`, { cookie }))).attemptId as string;
  const all404 = async (id: string) => {
    for (const [m, p, body] of [
      ["GET", `/attempts/${id}`], ["PUT", `/attempts/${id}/answers`, { answers: [] }],
      ["POST", `/attempts/${id}/check`, { number: 1, response: { choice: "B" } }], ["POST", `/attempts/${id}/submit`],
    ] as [string, string, unknown?][]) {
      expect((await req(m, p, { cookie, body })).status, `${m} ${p}`).toBe(404);
    }
  };

  it("works while visible", async () => {
    const id = await start();
    expect((await req("GET", `/attempts/${id}`, { cookie })).status).toBe(200);
  });
  it("404 after the node is unopened", async () => {
    const id = await start();
    await h.db.delete(classCatalogAccess).where(eq(classCatalogAccess.classId, fx.c10));
    await all404(id);
  });
  it("404 after the class grade changes", async () => {
    const id = await start();
    await h.db.update(classes).set({ grade: "12" }).where(eq(classes.id, fx.c10));
    await all404(id);
  });
  it("404 after the class is archived", async () => {
    const id = await start();
    await h.db.update(classes).set({ archivedAt: new Date() }).where(eq(classes.id, fx.c10));
    await all404(id);
  });
  it("404 after the item is removed, but a submitted result stays readable", async () => {
    const id = await start();
    const done = await start(fx.items.eSelf);
    expect((await req("POST", `/attempts/${done}/submit`, { cookie })).status).toBe(200);
    await h.db.delete(catalogItems).where(eq(catalogItems.id, fx.items.eA1));
    await h.db.delete(catalogItems).where(eq(catalogItems.id, fx.items.eSelf));
    await all404(id);
    expect((await req("GET", `/attempts/${done}/result`, { cookie })).status).toBe(200);
  });
});

describe("teacher-side guards", () => {
  let t: Awaited<ReturnType<Harness["login"]>>;
  const newExam = async (code: string) => {
    const id = (await j(await req("POST", "/exams/import", { cookie: t.cookie, body: makeBundle(code) }))).examId as string;
    await req("POST", `/exams/${id}/publish?force=true`, { cookie: t.cookie });
    return id;
  };
  beforeEach(async () => {
    h = await createHarness();
    req = h.req;
    t = await h.login({ role: "teacher" });
  });

  it("hidden library assignments do not block unpublish; delete ends in a clean 409", async () => {
    const e = await newExam("e1");
    const node = (await j(await req("POST", "/catalog/nodes", { cookie: t.cookie, body: { track: "toan10", title: "A" } }))).id;
    const item = await j(await req("POST", "/catalog/items", { cookie: t.cookie, body: { nodeId: node, examId: e, purpose: "practice" } }));
    expect((await req("POST", `/exams/${e}/unpublish`, { cookie: t.cookie })).status).toBe(200);
    const del = await req("DELETE", `/exams/${e}`, { cookie: t.cookie });
    expect([del.status, (await j(del)).error]).toEqual([409, "exam_in_library"]);
    // item gỡ nhưng assignment ẩn còn lại vì đã có lượt làm
    const [row] = await h.db.select().from(catalogItems).where(eq(catalogItems.id, item.id));
    await h.db.delete(catalogItems).where(eq(catalogItems.id, item.id));
    const s = await seedStudent(h.db);
    await h.db.execute(
      (await import("drizzle-orm")).sql`insert into attempts (assignment_id, student_id, attempt_no, status, started_at, question_order, max_score) values (${row!.assignmentId}, ${s.id}, 1, 'in_progress', now(), '{1}', 1)`,
    );
    const del2 = await req("DELETE", `/exams/${e}`, { cookie: t.cookie });
    expect([del2.status, (await j(del2)).error]).toEqual([409, "exam_in_library"]);
  });

  it("extending a test's dueAt re-checks exposure unless forced", async () => {
    const e = await newExam("e1");
    const c = await seedClass(h.db, t.id, { code: "CLS001" });
    const a = await seedAssignment(h.db, { examId: e, teacherId: t.id, mode: "test", classId: c.id, dueAt: new Date("2026-12-10T00:00:00Z") });
    const node = (await j(await req("POST", "/catalog/nodes", { cookie: t.cookie, body: { track: "toan10", title: "A" } }))).id;
    await req("POST", "/catalog/items", { cookie: t.cookie, body: { nodeId: node, examId: e, purpose: "practice", force: true } });
    const patch = (body: unknown) => req("PATCH", `/assignments/${a.id}`, { cookie: t.cookie, body });
    expect((await patch({ dueAt: "2026-12-09T00:00:00Z" })).status).toBe(200); // rút ngắn: không kiểm
    const r = await patch({ dueAt: "2026-12-30T00:00:00Z" });
    expect([r.status, await j(r)]).toEqual([409, { error: "exam_answers_exposed", reason: "library" }]);
    expect((await patch({ dueAt: null })).status).toBe(409);
    expect((await patch({ dueAt: "2026-12-30T00:00:00Z", force: true })).status).toBe(200);
    expect((await patch({ reveal: "never" })).status).toBe(200);
  });

  it("only the exam's creator can place it", async () => {
    const e = await newExam("e1");
    const other = await h.login({ role: "teacher" });
    const node = (await j(await req("POST", "/catalog/nodes", { cookie: other.cookie, body: { track: "toan10", title: "A" } }))).id;
    expect((await req("POST", "/catalog/items", { cookie: other.cookie, body: { nodeId: node, examId: e, purpose: "practice" } })).status).toBe(404);
    expect(await h.db.select().from(exams).where(eq(exams.id, e))).toHaveLength(1);
    expect(await h.db.select().from(assignments).where(eq(assignments.audience, "library"))).toHaveLength(0);
  });
});
