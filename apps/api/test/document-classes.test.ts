import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalogItems, classMembers, documentClasses } from "../src/db/schema";
import { createHarness, type Harness } from "./harness";
import { j, minimalPdf, seedStudent } from "./helpers";
import { seedLibrary, type LibraryFx } from "./library-fixture";

let h: Harness;
let fx: LibraryFx;
let teacher1: string;
let teacher2: string;
let cookies: Record<keyof LibraryFx["users"], string>;

beforeEach(async () => {
  h = await createHarness();
  fx = await seedLibrary(h.db, h.blobs);
  teacher1 = await h.loginWith(fx.teacherUsername, fx.teacherPassword);
  teacher2 = await h.loginWith(fx.teacher2Username, fx.teacher2Password);
  cookies = {} as typeof cookies;
  for (const [k, u] of Object.entries(fx.users)) {
    cookies[k as keyof typeof cookies] = await h.loginWith(u.username, u.password);
  }
});

const open = (id: string, u: keyof LibraryFx["users"]) =>
  h.req("GET", `/documents/${id}/file`, { cookie: cookies[u] });

const patchDoc = (id: string, body: Record<string, unknown>, cookie = teacher1) =>
  h.req("PATCH", `/documents/${id}`, { cookie, body });

describe("multi-class documents", () => {
  it("one file, two classes: both read it, nobody else does", async () => {
    const blobsBefore = h.blobs.size();
    const res = await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c11, fx.c12] });
    expect(res.status).toBe(200);
    const body = await j(res);
    expect(body.classes).toEqual([
      { id: fx.c11, name: "Lớp L11" },
      { id: fx.c12, name: "Lớp L12" },
    ]);
    expect(h.blobs.size()).toBe(blobsBefore);

    for (const [u, status] of [
      ["s11", 200],
      ["s12", 200],
      ["sHsa", 404],
      ["sNull", 404],
      ["sT2", 404],
    ] as const) {
      expect((await open(fx.dA1, u)).status, u).toBe(status);
    }
    expect((await h.req("GET", `/documents/${fx.dA1}/file`)).status).toBe(404);
    expect((await h.req("GET", `/documents/${fx.dA1}/file`, { cookie: teacher2 })).status).toBe(404);
  });

  it("s10 still reads it through the library node opened for class 10", async () => {
    const res = await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c11, fx.c12] });
    expect(res.status).toBe(200);
    expect((await open(fx.dA1, "s10")).status).toBe(200);
  });

  it("direct access does not open the tree or search", async () => {
    const res = await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c11, fx.c12] });
    expect(res.status).toBe(200);

    const tree = await j(await h.req("GET", "/me/library", { cookie: cookies.s11 }));
    expect(tree.nodes.map((n: any) => n.id)).not.toContain(fx.A1);
    expect((await h.req("GET", `/me/library/nodes/${fx.A1}`, { cookie: cookies.s11 })).status).toBe(404);
    expect((await h.req("GET", `/me/library/items/${fx.items.dA1}`, { cookie: cookies.s11 })).status).toBe(404);
    const search = await j(await h.req("GET", "/me/library/search?q=vecto", { cookie: cookies.s11 }));
    expect(search.hits.some((hit: any) => hit.itemId === fx.items.dA1)).toBe(false);
  });

  it("an HSA document stays with the HSA class until the teacher adds another", async () => {
    const pdf = minimalPdf(1024, 1);
    const qs = new URLSearchParams({
      title: "Tài liệu HSA riêng",
      category: "Sách lý thuyết",
      visibility: "class",
      classIds: fx.cHsa,
    }).toString();
    const up = await h.req("POST", `/documents/pdf?${qs}`, {
      cookie: teacher1,
      raw: pdf as BodyInit,
      type: "application/pdf",
      headers: { "content-length": String(pdf.length) },
    });
    expect(up.status).toBe(201);
    const doc = await j(up);
    expect(doc.classes).toEqual([{ id: fx.cHsa, name: "Lớp LHSA" }]);

    await h.db.insert(catalogItems).values({
      nodeId: fx.H,
      documentId: doc.id,
      searchText: "tai lieu hsa rieng",
    });

    expect((await open(doc.id, "sHsa")).status).toBe(200);
    for (const u of ["s12", "s10"] as const) {
      expect((await open(doc.id, u)).status, `${u} file`).toBe(404);
      const mine = await j(await h.req("GET", "/me/documents", { cookie: cookies[u] }));
      expect(mine.some((d: any) => d.id === doc.id), `${u} /me/documents`).toBe(false);
      const tree = await j(await h.req("GET", "/me/library", { cookie: cookies[u] }));
      expect(tree.nodes.map((n: any) => n.id), `${u} tree`).not.toContain(fx.H);
      const search = await j(await h.req("GET", "/me/library/search?q=hsa", { cookie: cookies[u] }));
      expect(search.hits, `${u} search`).toEqual([]);
    }

    // Giáo viên thêm lớp c12 thì s12 đọc được, s10 vẫn 404
    const added = await patchDoc(doc.id, { visibility: "class", classIds: [fx.cHsa, fx.c12] });
    expect(added.status).toBe(200);
    expect((await open(doc.id, "s12")).status).toBe(200);
    expect((await open(doc.id, "s10")).status).toBe(404);
  });

  it("a student sees only their own class name", async () => {
    const res = await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c11, fx.c12] });
    expect(res.status).toBe(200);

    const mineRes = await h.req("GET", "/me/documents", { cookie: cookies.s11 });
    expect(mineRes.status).toBe(200);
    const list = await j(mineRes);
    const entry = list.find((d: any) => d.id === fx.dA1);
    expect(entry).toBeDefined();
    expect(entry.audience).toBe("Lớp L11");
    expect(JSON.stringify(list)).not.toContain("L12");
  });

  it("removing a class revokes it at once; switching to students clears the list", async () => {
    expect((await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c11, fx.c12] })).status).toBe(200);
    expect((await open(fx.dA1, "s11")).status).toBe(200);
    expect((await open(fx.dA1, "s12")).status).toBe(200);

    const shrunk = await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c12] });
    expect(shrunk.status).toBe(200);
    expect((await j(shrunk)).classes).toEqual([{ id: fx.c12, name: "Lớp L12" }]);
    expect((await open(fx.dA1, "s11")).status).toBe(404);
    expect((await open(fx.dA1, "s12")).status).toBe(200);

    const toStudents = await patchDoc(fx.dA1, { visibility: "students" });
    expect(toStudents.status).toBe(200);
    expect((await j(toStudents)).classes).toEqual([]);
    const links = await h.db.select().from(documentClasses).where(eq(documentClasses.documentId, fx.dA1));
    expect(links).toEqual([]);
    expect((await open(fx.dA1, "s11")).status).toBe(200);
  });

  it("pending and rejected members of an added class get 404", async () => {
    const sRej = await seedStudent(h.db);
    await h.db.insert(classMembers).values([
      { classId: fx.cNull, userId: sRej.id, status: "active" },
      { classId: fx.c11, userId: sRej.id, status: "rejected" },
    ]);
    const rejCookie = await h.loginWith(sRej.username, sRej.password);

    expect((await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c10, fx.c11] })).status).toBe(200);
    expect((await open(fx.dA1, "sPend")).status).toBe(404);
    expect((await h.req("GET", `/documents/${fx.dA1}/file`, { cookie: rejCookie })).status).toBe(404);

    const pendDocs = await j(await h.req("GET", "/me/documents", { cookie: cookies.sPend }));
    expect(pendDocs.some((d: any) => d.id === fx.dA1)).toBe(false);
    const rejDocs = await j(await h.req("GET", "/me/documents", { cookie: rejCookie }));
    expect(rejDocs.some((d: any) => d.id === fx.dA1)).toBe(false);
  });

  it("rejects another teacher's class, duplicates collapse, empty and 51 are 400", async () => {
    expect((await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c11] })).status).toBe(200);

    // Lớp của giáo viên khác → 400, danh sách cũ giữ nguyên
    const cross = await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c10, fx.cT2] });
    expect(cross.status).toBe(400);
    const listAfterCross = await j(await h.req("GET", "/documents", { cookie: teacher1 }));
    expect(listAfterCross.items.find((d: any) => d.id === fx.dA1).classes).toEqual([{ id: fx.c11, name: "Lớp L11" }]);

    // Trùng lặp được gộp thành 1
    const dup = await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c10, fx.c10] });
    expect(dup.status).toBe(200);
    expect((await j(dup)).classes).toEqual([{ id: fx.c10, name: "Lớp L10" }]);

    // Rỗng → 400
    expect((await patchDoc(fx.dA1, { visibility: "class", classIds: [] })).status).toBe(400);

    // 51 uuid → 400
    const fiftyOne = Array.from({ length: 51 }, (_, i) => `00000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`);
    expect((await patchDoc(fx.dA1, { visibility: "class", classIds: fiftyOne })).status).toBe(400);

    // Mức khác mà gửi lớp → 400
    expect((await patchDoc(fx.dA1, { visibility: "students", classIds: [fx.c10] })).status).toBe(400);
    expect((await patchDoc(fx.dA1, { visibility: "public", classIds: [fx.c10] })).status).toBe(400);
  });

  it("GET /documents?classId=c12 lists a document shared by c11 and c12 once", async () => {
    expect((await patchDoc(fx.dA1, { visibility: "class", classIds: [fx.c11, fx.c12] })).status).toBe(200);

    const by12 = await j(await h.req("GET", `/documents?classId=${fx.c12}`, { cookie: teacher1 }));
    const matches12 = by12.items.filter((d: any) => d.id === fx.dA1);
    expect(matches12).toHaveLength(1);
    expect(matches12[0].classes).toEqual([
      { id: fx.c11, name: "Lớp L11" },
      { id: fx.c12, name: "Lớp L12" },
    ]);

    const by11 = await j(await h.req("GET", `/documents?classId=${fx.c11}`, { cookie: teacher1 }));
    expect(by11.items.filter((d: any) => d.id === fx.dA1)).toHaveLength(1);

    const by10 = await j(await h.req("GET", `/documents?classId=${fx.c10}`, { cookie: teacher1 }));
    expect(by10.items.filter((d: any) => d.id === fx.dA1)).toHaveLength(0);
  });
});
