import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { catalogItems, classCatalogAccess, exams } from "../src/db/schema";
import { createHarness, type Harness } from "./harness";
import { j, seedClass } from "./helpers";

let h: Harness;
let req: Harness["req"];
let t: Awaited<ReturnType<Harness["login"]>>;

beforeEach(async () => {
  h = await createHarness();
  req = h.req;
  t = await h.login({ role: "teacher" });
});

const node = async (body: Record<string, unknown>) => {
  const r = await req("POST", "/catalog/nodes", { cookie: t.cookie, body });
  expect(r.status).toBe(201);
  return j(r);
};
const mkClass = async (name: string, code: string, grade: string | null) => {
  const r = await req("POST", "/classes", { cookie: t.cookie, body: { name, code, grade } });
  expect(r.status).toBe(201);
  return (await j(r)).id as string;
};

describe("catalog nodes", () => {
  it("creates a root and a child that inherits the track; rejects a mismatched track", async () => {
    const root = await node({ track: "toan10", title: "Ôn tập" });
    expect(root).toMatchObject({ track: "toan10", parentId: null, title: "Ôn tập", itemCount: 0, openClassIds: [] });
    const child = await node({ parentId: root.id, title: "Chương 4. Vectơ" });
    expect(child).toMatchObject({ track: "toan10", parentId: root.id });
    const bad = await req("POST", "/catalog/nodes", { cookie: t.cookie, body: { parentId: root.id, track: "toan12", title: "x" } });
    expect(bad.status).toBe(400);
  });

  it("rejects duplicate sibling titles ignoring diacritics", async () => {
    await node({ track: "toan10", title: "Ôn tập" });
    const dup = await req("POST", "/catalog/nodes", { cookie: t.cookie, body: { track: "toan10", title: "on tap" } });
    expect(dup.status).toBe(409);
    expect(await j(dup)).toEqual({ error: "node_title_exists" });
  });

  it("refuses to move a node under its own descendant or to another track", async () => {
    const root = await node({ track: "toan10", title: "A" });
    const child = await node({ parentId: root.id, title: "B" });
    const grand = await node({ parentId: child.id, title: "C" });
    const other = await node({ track: "toan12", title: "D" });
    for (const parentId of [root.id, grand.id, other.id]) {
      const r = await req("PATCH", `/catalog/nodes/${root.id}`, { cookie: t.cookie, body: { parentId } });
      expect([r.status, (await j(r)).error]).toEqual([400, "invalid_parent"]);
    }
    const moved = await req("PATCH", `/catalog/nodes/${grand.id}`, { cookie: t.cookie, body: { parentId: null, title: "C2" } });
    expect(await j(moved)).toMatchObject({ parentId: null, title: "C2" });
  });

  it("refuses to delete a node with children or items, deletes an empty one", async () => {
    const root = await node({ track: "toan10", title: "A" });
    const child = await node({ parentId: root.id, title: "B" });
    const del = (id: string) => req("DELETE", `/catalog/nodes/${id}`, { cookie: t.cookie });
    expect((await j(await del(root.id))).error).toBe("node_not_empty");
    const [e] = await h.db.insert(exams).values({ code: "e1", title: "Đề", source: "api", createdBy: t.id }).returning({ id: exams.id });
    await h.db.insert(catalogItems).values({ nodeId: child.id, examId: e!.id, purpose: "graded", searchText: "de" });
    expect((await del(child.id)).status).toBe(409);
    await h.db.delete(catalogItems);
    expect((await del(child.id)).status).toBe(204);
    expect((await del(root.id)).status).toBe(204);
  });

  it("hides other teachers' nodes behind 404 on every route", async () => {
    const root = await node({ track: "toan10", title: "A" });
    const b = await h.login({ role: "teacher" });
    const cls = (await seedClass(h.db, b.id, { code: "TBCLS1" })).id;
    expect(await j(await req("GET", "/catalog", { cookie: b.cookie }))).toEqual([]);
    const calls: [string, string, unknown?][] = [
      ["PATCH", `/catalog/nodes/${root.id}`, { title: "x" }],
      ["DELETE", `/catalog/nodes/${root.id}`],
      ["GET", `/catalog/nodes/${root.id}/classes`],
      ["PUT", `/catalog/nodes/${root.id}/classes/${cls}`],
      ["DELETE", `/catalog/nodes/${root.id}/classes/${cls}`],
      ["POST", "/catalog/nodes", { parentId: root.id, title: "x" }],
    ];
    for (const [m, p, body] of calls) {
      expect((await req(m, p, { cookie: b.cookie, body })).status, `${m} ${p}`).toBe(404);
    }
    // Lớp của giáo viên khác trên mục của mình cũng 404.
    expect((await req("PUT", `/catalog/nodes/${root.id}/classes/${cls}`, { cookie: t.cookie })).status).toBe(404);
  });

  it("rejects depth beyond CATALOG_MAX_DEPTH", async () => {
    let parent = await node({ track: "toan10", title: "1" });
    const root = parent;
    for (let i = 2; i <= 6; i++) parent = await node({ parentId: parent.id, title: String(i) });
    const r = await req("POST", "/catalog/nodes", { cookie: t.cookie, body: { parentId: parent.id, title: "7" } });
    expect([r.status, (await j(r)).error]).toEqual([400, "too_deep"]);
    // Chuyển cả cây con xuống quá sâu cũng bị chặn.
    const other = await node({ track: "toan10", title: "khác" });
    const moved = await req("PATCH", `/catalog/nodes/${root.id}`, { cookie: t.cookie, body: { parentId: other.id } });
    expect([moved.status, (await j(moved)).error]).toEqual([400, "too_deep"]);
  });
});

describe("class grade and openings", () => {
  it("stores grade on create and patch, rejects unknown grades", async () => {
    const c = await j(await req("POST", "/classes", { cookie: t.cookie, body: { name: "10A1", code: "TENA01", grade: "10" } }));
    expect(c.grade).toBe("10");
    expect((await req("PATCH", `/classes/${c.id}`, { cookie: t.cookie, body: { grade: "9" } })).status).toBe(400);
    expect((await j(await req("PATCH", `/classes/${c.id}`, { cookie: t.cookie, body: { grade: "hsa" } }))).grade).toBe("hsa");
  });

  it("opens a node only for classes whose grade covers its track", async () => {
    const n10 = (await node({ track: "toan10", title: "Ôn tập" })).id;
    const c10 = await mkClass("Lớp 10A", "CLS10A", "10");
    await mkClass("Lớp 11B", "CLS11B", "11");
    const c12 = await mkClass("Lớp 12C", "CLS12C", "12");
    await mkClass("Lớp chưa khối", "CLSNUL", null);
    const list = await j(await req("GET", `/catalog/nodes/${n10}/classes`, { cookie: t.cookie }));
    expect(list.map((x: any) => x.name).sort()).toEqual(["Lớp 10A", "Lớp 11B"]);
    expect((await req("PUT", `/catalog/nodes/${n10}/classes/${c12}`, { cookie: t.cookie })).status).toBe(409);
    expect((await req("PUT", `/catalog/nodes/${n10}/classes/${c10}`, { cookie: t.cookie })).status).toBe(204);
    expect((await req("PUT", `/catalog/nodes/${n10}/classes/${c10}`, { cookie: t.cookie })).status).toBe(204);
    expect((await j(await req("GET", "/catalog", { cookie: t.cookie })))[0].openClassIds).toEqual([c10]);
    expect((await req("DELETE", `/catalog/nodes/${n10}/classes/${c10}`, { cookie: t.cookie })).status).toBe(204);
    expect((await req("DELETE", `/catalog/nodes/${n10}/classes/${c10}`, { cookie: t.cookie })).status).toBe(204);
    expect((await j(await req("GET", "/catalog", { cookie: t.cookie })))[0].openClassIds).toEqual([]);
  });

  it("changing a class grade closes openings it no longer covers", async () => {
    const n10 = (await node({ track: "toan10", title: "A" })).id;
    const n11 = (await node({ track: "toan11", title: "B" })).id;
    const cls = await mkClass("Lớp 11B", "CLS11B", "11");
    for (const n of [n10, n11]) await req("PUT", `/catalog/nodes/${n}/classes/${cls}`, { cookie: t.cookie });
    const rows = () => h.db.select().from(classCatalogAccess).where(eq(classCatalogAccess.classId, cls));
    await req("PATCH", `/classes/${cls}`, { cookie: t.cookie, body: { grade: "12" } });
    expect((await rows()).map((r) => r.nodeId)).toEqual([n11]);
    expect((await j(await req("GET", `/classes/${cls}/catalog`, { cookie: t.cookie }))).map((e: any) => e.nodeId)).toEqual([n11]);
    await req("PATCH", `/classes/${cls}`, { cookie: t.cookie, body: { grade: null } });
    expect(await rows()).toEqual([]);
    expect(await j(await req("GET", `/classes/${cls}/catalog`, { cookie: t.cookie }))).toEqual([]);
  });

  it("lists the class catalog with full paths", async () => {
    const root = (await node({ track: "toan10", title: "Ôn tập" })).id;
    const child = (await node({ parentId: root, title: "Chương 4. Vectơ" })).id;
    const c10 = await mkClass("Lớp 10A", "CLS10A", "10");
    await req("PUT", `/catalog/nodes/${child}/classes/${c10}`, { cookie: t.cookie });
    const entries = await j(await req("GET", `/classes/${c10}/catalog`, { cookie: t.cookie }));
    expect(entries).toContainEqual({ nodeId: child, track: "toan10", path: ["Toán 10", "Ôn tập", "Chương 4. Vectơ"], depth: 2, opened: true });
    expect(entries.map((e: any) => e.nodeId)).toEqual([root, child]);
    const b = await h.login({ role: "teacher" });
    expect((await req("GET", `/classes/${c10}/catalog`, { cookie: b.cookie })).status).toBe(404);
  });
});
