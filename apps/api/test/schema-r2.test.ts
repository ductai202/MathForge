import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/client";
import { assignments, catalogItems, catalogNodes, classCatalogAccess, classes, documents, exams } from "../src/db/schema";
import { createTestDb, seedClass, seedUser } from "./helpers";

async function rejectsWith(p: PromiseLike<unknown>, constraint: string): Promise<void> {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  expect(err, `expected violation of ${constraint}`).toBeDefined();
  const parts: string[] = [];
  for (let e: any = err; e; e = e.cause) parts.push(String(e.message ?? ""), String(e.constraint ?? ""), String(e.detail ?? ""));
  expect(parts.join(" | ")).toContain(constraint);
}

const drizzleDir = fileURLToPath(new URL("../drizzle", import.meta.url));
const migrationFiles = () => readdirSync(drizzleDir).filter((f) => f.endsWith(".sql")).sort();
const readSql = (f: string) => readFileSync(`${drizzleDir}/${f}`, "utf8").replaceAll("--> statement-breakpoint", "");

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("R2 migration on a P4 database", () => {
  it("keeps data, maps old document categories, leaves grade null, accepts library assignments", async () => {
    const files = migrationFiles();
    const r2 = files.find((f) => f.includes("r2_library"));
    if (!r2) throw new Error("missing r2_library migration");
    const client = new PGlite();
    for (const f of files.filter((x) => x < r2)) await client.exec(readSql(f));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash) values ('${U(1)}', 'teacher', 'gv', 'Thầy', 'x');
      insert into classes (id, teacher_id, name, code) values ('${U(2)}', '${U(1)}', '12A', 'ABC123');
      insert into exams (id, code, title, source, created_by, status) values ('${U(3)}', 'e1', 'Đề', 'api', '${U(1)}', 'published');
      insert into assignments (id, exam_id, teacher_id, mode, opens_at) values ('${U(4)}', '${U(3)}', '${U(1)}', 'test', now());
      insert into documents (teacher_id, title, category, kind, r2_key, bytes, visibility) values
        ('${U(1)}', 'a', 'Lý thuyết', 'pdf', 'k1', 1, 'public'), ('${U(1)}', 'b', 'Công thức', 'pdf', 'k2', 1, 'public'),
        ('${U(1)}', 'c', 'Đề + đáp án', 'pdf', 'k3', 1, 'public'), ('${U(1)}', 'd', 'Khác', 'pdf', 'k4', 1, 'public');
    `);
    await client.exec(readSql(r2));
    const cats = await client.query<{ title: string; category: string }>("select title, category from documents order by title");
    expect(cats.rows.map((r) => r.category)).toEqual(["Sách lý thuyết", "Sách tóm tắt", "Đề thi", "Chuyên đề ôn"]);
    expect((await client.query("select grade from classes")).rows).toEqual([{ grade: null }]);
    expect((await client.query("select audience from assignments")).rows).toEqual([{ audience: "students" }]);
    await client.exec(`insert into assignments (exam_id, teacher_id, mode, opens_at, audience) values ('${U(3)}', '${U(1)}', 'practice', now(), 'library')`);
    await expect(client.exec(`update classes set grade = '9'`)).rejects.toThrow(/classes_grade_check/);
    await client.close();
  });
});

describe("schema r2 constraints", () => {
  let db: Db;
  let teacherId: string;
  let classId: string;
  let examId: string;
  let documentId: string;
  let assignmentId: string;

  beforeEach(async () => {
    db = await createTestDb();
    teacherId = (await seedUser(db)).id;
    classId = (await seedClass(db, teacherId, { code: "ABC123" })).id;
    const [e] = await db
      .insert(exams)
      .values({ code: "e1", title: "Đề", source: "api", status: "published", createdBy: teacherId })
      .returning({ id: exams.id });
    examId = e!.id;
    const [d] = await db
      .insert(documents)
      .values({ teacherId, title: "Sách", category: "Sách lý thuyết", kind: "pdf", r2Key: "k", bytes: 1, visibility: "public" })
      .returning({ id: documents.id });
    documentId = d!.id;
    const [a] = await db
      .insert(assignments)
      .values({ examId, teacherId, mode: "practice", opensAt: new Date(), audience: "library" })
      .returning({ id: assignments.id });
    assignmentId = a!.id;
  });

  const node = async (over: Partial<typeof catalogNodes.$inferInsert> = {}) => {
    const [n] = await db
      .insert(catalogNodes)
      .values({ teacherId, track: "toan10", title: "Ôn tập", searchText: "on tap", ...over })
      .returning({ id: catalogNodes.id });
    return n!.id;
  };

  it("rejects a child node on a different track than its parent", async () => {
    const root = await node();
    await rejectsWith(node({ parentId: root, track: "toan12" }), "catalog_nodes_parent");
    await node({ parentId: root });
  });

  it("rejects duplicate sibling titles, also at the root", async () => {
    await node();
    await rejectsWith(node(), "catalog_nodes_sibling_title");
  });

  it("rejects an item that is both exam and document, a document with a purpose, practice without an assignment, graded with one", async () => {
    const nodeId = await node();
    const item = (over: Partial<typeof catalogItems.$inferInsert>) =>
      db.insert(catalogItems).values({ nodeId, searchText: "x", ...over });
    await rejectsWith(item({ examId, documentId, purpose: "graded" }), "catalog_items_one_check");
    await rejectsWith(item({ documentId, purpose: "graded" }), "catalog_items_kind_check");
    await rejectsWith(item({ examId, purpose: "practice" }), "catalog_items_kind_check");
    await rejectsWith(item({ examId, purpose: "graded", assignmentId }), "catalog_items_kind_check");
  });

  it("rejects placing the same exam twice in one node", async () => {
    const nodeId = await node();
    await db.insert(catalogItems).values({ nodeId, examId, purpose: "graded", searchText: "de" });
    await rejectsWith(
      db.insert(catalogItems).values({ nodeId, examId, purpose: "practice", assignmentId, searchText: "de" }),
      "catalog_items_node_exam",
    );
  });

  it("cascades class_catalog_access when the class is deleted, restricts deleting a node that has items", async () => {
    const nodeId = await node();
    await db.insert(classCatalogAccess).values({ classId, nodeId });
    await db.delete(classes).where(eq(classes.id, classId));
    expect(await db.select().from(classCatalogAccess)).toEqual([]);
    await db.insert(catalogItems).values({ nodeId, documentId, searchText: "sach" });
    await rejectsWith(db.delete(catalogNodes).where(eq(catalogNodes.id, nodeId)), "catalog_items_node_id");
  });
});
