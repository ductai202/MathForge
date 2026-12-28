import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { assignmentTargets, catalogItems, documentClasses, documents } from "../src/db/schema";
import { createHarness, type Harness } from "./harness";
import { j, seedAssignment } from "./helpers";
import { seedLibrary, type LibraryFx } from "./library-fixture";

let h: Harness;
let req: Harness["req"];
let fx: LibraryFx;
let c: Record<keyof LibraryFx["users"], string>;

beforeEach(async () => {
  h = await createHarness();
  req = h.req;
  fx = await seedLibrary(h.db, h.blobs);
  c = {} as typeof c;
  for (const [k, u] of Object.entries(fx.users)) c[k as keyof typeof c] = await h.loginWith(u.username, u.password);
});

const get = async (path: string, cookie: string) => j(await req("GET", path, { cookie }));

const deny = async (cookie: string, method: string, path: string) => {
  const r = await req(method, path, { cookie });
  expect(r.status, `${method} ${path}`).toBe(404);
  expect(await j(r)).toEqual({ error: "not_found" });
};

describe("library tree", () => {
  it("shows five tracks, locks the ones the grade cannot see, returns opened nodes plus ancestors", async () => {
    const res = await req("GET", "/me/library", { cookie: c.s10 });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const tree = await j(res);
    expect(tree.tracks.map((t: any) => [t.track, t.unlocked])).toEqual([["toan10", true], ["toan11", false], ["toan12", false], ["thptqg", false], ["hsa", false]]);
    expect(tree.nodes.map((n: any) => [n.title, n.opened])).toEqual(expect.arrayContaining([["Ôn tập", false], ["Chương 4. Vectơ", true], ["Bài 1. Các khái niệm mở đầu", true]]));
    expect(tree.nodes).toHaveLength(3);
    expect(tree.nodes.map((n: any) => n.id)).not.toContain(fx.B);
    expect(tree.nodes.find((n: any) => n.id === fx.A1).counts).toEqual({ documents: 1, practice: 0, selftest: 1 }); // eDraft not counted
  });

  it("other grade, HSA, no grade, cross-teacher: nothing of toan10/T", async () => {
    for (const s of [c.s12, c.sHsa, c.sNull, c.sArch, c.sPend]) {
      const ids = (await get("/me/library", s)).nodes.map((n: any) => n.id);
      expect(ids).not.toContain(fx.A1);
      expect(ids).not.toContain(fx.B);
    }
    expect((await get("/me/library", c.sT2)).nodes.map((n: any) => n.id)).toEqual([fx.X]);
  });

  it("is for students only", async () => {
    const t = await h.loginWith(fx.teacherUsername, fx.teacherPassword);
    expect((await req("GET", "/me/library", { cookie: t })).status).toBe(403);
    expect((await req("GET", "/me/library")).status).toBe(401);
  });
});

describe("every student route goes through the same rule", () => {
  it("node: not opened, ancestor (direct link), other grade, HSA, cross-class, cross-teacher → 404", async () => {
    await deny(c.s10, "GET", `/me/library/nodes/${fx.B}`);
    await deny(c.s10, "GET", `/me/library/nodes/${fx.A}`);
    await deny(c.s12, "GET", `/me/library/nodes/${fx.A1}`);
    await deny(c.sHsa, "GET", `/me/library/nodes/${fx.A1a}`);
    await deny(c.s11, "GET", `/me/library/nodes/${fx.A1}`);
    await deny(c.sT2, "GET", `/me/library/nodes/${fx.B}`);
    await deny(c.sPend, "GET", `/me/library/nodes/${fx.A1}`);
    await deny(c.sArch, "GET", `/me/library/nodes/${fx.B}`);
    await deny(c.s10, "GET", "/me/library/nodes/not-a-uuid");
    expect((await req("GET", `/me/library/nodes/${fx.A1a}`, { cookie: c.s10 })).status).toBe(200);
  });

  it("node page lists children, documents and exams", async () => {
    const node = await get(`/me/library/nodes/${fx.A1}`, c.s10);
    expect(node.node.path).toEqual(["Toán 10", "Ôn tập", "Chương 4. Vectơ"]);
    expect(node.children.map((n: any) => [n.id, n.counts.practice])).toEqual([[fx.A1a, 1]]);
    expect(node.documents).toEqual([expect.objectContaining({
      documentId: fx.dA1, badge: "LÝ THUYẾT", pageCount: 3, fileUrl: `/api/v1/documents/${fx.dA1}/file`,
    })]);
    expect(node.selftest).toEqual([expect.objectContaining({
      itemId: fx.items.eSelf, badge: "THI THỬ", questionCount: 1, durationMinutes: 90, current: null, best: null,
    })]);
    expect([node.practice, node.graded]).toEqual([[], []]);
  });

  it("item by direct link and attempt start: same denials, plus draft exams", async () => {
    for (const m of ["GET", "POST"]) {
      const path = (item: string) => `/me/library/items/${item}${m === "POST" ? "/attempts" : ""}`;
      await deny(c.s12, m, path(fx.items.eA1));
      await deny(c.sHsa, m, path(fx.items.eA1));
      await deny(c.s10, m, path(fx.items.eB));
      await deny(c.s10, m, path(fx.items.eDraft));
      await deny(c.sT2, m, path(fx.items.eA1));
      await deny(c.sPend, m, path(fx.items.eA1));
      await deny(c.s10, m, path("not-a-uuid"));
    }
    await deny(c.s10, "POST", `/me/library/items/${fx.items.dA1}/attempts`);
    expect(await get(`/me/library/items/${fx.items.dA1}`, c.s10)).toMatchObject({
      kind: "document", nodeId: fx.A1, path: ["Toán 10", "Ôn tập", "Chương 4. Vectơ"],
    });
    expect(await get(`/me/library/items/${fx.items.eA1}`, c.s10)).toMatchObject({ kind: "exam", exam: { title: "Luyện vectơ" } });
  });

  it("search never returns what the rule hides, and filters only narrow", async () => {
    const all = await get("/me/library/search?q=vecto", c.s10);
    expect(all.hits.length).toBeGreaterThan(0);
    for (const s of [c.s12, c.sHsa, c.sT2, c.sPend]) {
      expect((await get("/me/library/search?q=vecto", s)).hits).toEqual([]);
      expect((await get("/me/library/search?q=vecto&track=toan10&filter=de-thi", s)).hits).toEqual([]);
    }
    const narrowed = await get("/me/library/search?q=vecto&filter=de-thi", c.s10);
    expect(narrowed.hits.map((x: any) => x.itemId)).toEqual([fx.items.eSelf]);
    for (const hit of narrowed.hits) expect(all.hits).toContainEqual(hit);
    expect((await get("/me/library/search?q=vecto&track=toan12", c.s10)).hits).toEqual([]);
    expect((await req("GET", "/me/library/search?q=vecto&filter=xyz", { cookie: c.s10 })).status).toBe(400);
  });

  it("search matches with or without diacritics and escapes LIKE wildcards", async () => {
    const a = await get(`/me/library/search?q=${encodeURIComponent("Vectơ")}`, c.s10);
    const b = await get("/me/library/search?q=vecto", c.s10);
    expect(a.hits).toEqual(b.hits);
    expect(b.hits[0]).toMatchObject({ type: "node", title: "Chương 4. Vectơ", path: ["Toán 10", "Ôn tập"], badge: "CHUYÊN ĐỀ" });
    expect((await get("/me/library/search?q=%25%25", c.s10)).hits).toEqual([]);
    expect((await get("/me/library/search?q=v", c.s10)).hits).toEqual([]);
  });

  it("file download follows the library rule on top of the document rule", async () => {
    // sBoth (khối 10) không thuộc lớp của tài liệu (c12): chỉ tải được nhờ thư viện.
    expect((await req("GET", `/documents/${fx.dA1}/file`, { cookie: c.s10 })).status).toBe(200);
    expect((await req("GET", `/documents/${fx.dA1}/file`, { cookie: c.sBoth })).status).toBe(200);
    await deny(c.s11, "GET", `/documents/${fx.dA1}/file`);
    await deny(c.sT2, "GET", `/documents/${fx.dA1}/file`);
    await h.db.update(documents).set({ visibility: "students" }).where(eq(documents.id, fx.dA1));
    await h.db.delete(documentClasses).where(eq(documentClasses.documentId, fx.dA1));
    await deny(c.sT2, "GET", `/documents/${fx.dA1}/file`);
    await h.db.update(documents).set({ visibility: "class" }).where(eq(documents.id, fx.dA1));
    await h.db.insert(documentClasses).values({ documentId: fx.dA1, classId: fx.c12 });
    await h.db.delete(catalogItems).where(eq(catalogItems.id, fx.items.dA1));
    await deny(c.s10, "GET", `/documents/${fx.dA1}/file`);
  });
});

describe("taking library exams", () => {
  it("practice: start, reuse, check, submit; never counted in stats or class averages", async () => {
    const first = await req("POST", `/me/library/items/${fx.items.eA1}/attempts`, { cookie: c.s10 });
    expect(first.status).toBe(201);
    const { attemptId, mode } = await j(first);
    expect(mode).toBe("practice");
    const again = await req("POST", `/me/library/items/${fx.items.eA1}/attempts`, { cookie: c.s10 });
    expect([again.status, (await j(again)).attemptId]).toEqual([200, attemptId]);
    expect((await req("POST", `/attempts/${attemptId}/check`, { cookie: c.s10, body: { number: 1, response: { choice: "B" } } })).status).toBe(200);
    expect((await get(`/me/library/nodes/${fx.A1a}`, c.s10)).practice[0].current).toEqual({ attemptId, answered: 1 });
    expect((await req("POST", `/attempts/${attemptId}/submit`, { cookie: c.s10 })).status).toBe(200);
    expect((await get(`/attempts/${attemptId}/result`, c.s10)).reveal).toBe("full");
    const node = await get(`/me/library/nodes/${fx.A1a}`, c.s10);
    expect(node.practice[0].best).toMatchObject({ attemptId, score: 1, maxScore: 1 });
    expect(await get("/me/assignments", c.s10)).toEqual([]);
    const stats = await get("/me/stats", c.s10);
    expect([stats.avg10, stats.doneCount]).toEqual([null, 0]);
    const t = await h.loginWith(fx.teacherUsername, fx.teacherPassword);
    expect((await get("/classes", t)).find((x: any) => x.id === fx.c10).avg10).toBeNull();
  });

  it("selftest: mode test with a deadline from the exam duration", async () => {
    const r = await j(await req("POST", `/me/library/items/${fx.items.eSelf}/attempts`, { cookie: c.s10 }));
    expect(r.mode).toBe("test");
    const view = await get(`/attempts/${r.attemptId}`, c.s10);
    expect(view.attempt.deadlineAt).toBe("2026-12-16T11:30:00.000Z");
  });

  it("graded shortcut appears only for students who were assigned that exam", async () => {
    await h.db.insert(catalogItems).values({ nodeId: fx.A1a, examId: fx.eG, purpose: "graded", searchText: "kiem tra vecto" });
    const graded = async (s: string) => (await get(`/me/library/nodes/${fx.A1a}`, s)).graded.map((a: any) => a.id);
    expect(await graded(c.s10)).toEqual([]);
    const asg = await seedAssignment(h.db, { examId: fx.eG, teacherId: fx.T, mode: "test", classId: fx.c10 });
    expect(await graded(c.s10)).toEqual([asg.id]);
    expect(await graded(c.sBoth)).toEqual([asg.id]);
    expect((await get("/me/library", c.s10)).nodes.find((n: any) => n.id === fx.A1a).counts).toEqual({ documents: 0, practice: 1, selftest: 0 });
    expect((await get("/me/library/search?q=kiem", c.s10)).hits).toEqual([]);
    await h.db.delete(assignmentTargets).where(eq(assignmentTargets.assignmentId, asg.id));
    expect(await graded(c.s10)).toEqual([]);
  });
});
