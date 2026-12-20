import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import type { Db } from "../src/db/client";
import { classes, documents, exams, questions } from "../src/db/schema";
import { createTestDb, seedUser } from "./helpers";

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

describe("P4 migration on a P3 database", () => {
  it("keeps existing questions and adds search_text as null", async () => {
    const files = migrationFiles();
    const p4 = files.find((f) => f.includes("p4_documents_bank"));
    if (!p4) throw new Error("missing p4_documents_bank migration");
    const client = new PGlite();
    for (const f of files.filter((x) => x !== p4)) await client.exec(readSql(f));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash)
        values ('00000000-0000-0000-0000-000000000001', 'teacher', 'gv', 'Thầy', 'x');
      insert into exams (id, code, title, source, created_by)
        values ('00000000-0000-0000-0000-000000000003', 'E1', 'Đề', 'api', '00000000-0000-0000-0000-000000000001');
      insert into questions (exam_id, number, type, content, answer, tags)
        values ('00000000-0000-0000-0000-000000000003', 1, 'short_answer', '[]'::jsonb, '"1"'::jsonb, '{"Hàm số"}');
    `);
    await client.exec(readSql(p4));
    const r = await client.query<{ number: number; search_text: string | null; tags: string[] }>(
      "select number, search_text, tags from questions",
    );
    expect(r.rows).toEqual([{ number: 1, search_text: null, tags: ["Hàm số"] }]);
    await client.close();
  });
});

describe("schema p4", () => {
  let db: Db;
  let teacherId: string;
  let classId: string;
  let examId: string;

  beforeEach(async () => {
    db = await createTestDb();
    teacherId = (await seedUser(db)).id;
    const [c] = await db.insert(classes).values({ teacherId, name: "12A", code: "ABC123" }).returning({ id: classes.id });
    classId = c!.id;
    const [e] = await db
      .insert(exams)
      .values({ code: "E1", title: "E", source: "api", createdBy: teacherId })
      .returning({ id: exams.id });
    examId = e!.id;
  });

  const doc = (over: Partial<typeof documents.$inferInsert>) =>
    db.insert(documents).values({
      teacherId,
      title: "Tài liệu",
      category: "Chuyên đề ôn",
      kind: "pdf",
      r2Key: "documents/x.pdf",
      bytes: 10,
      visibility: "public",
      ...over,
    });

  it("rejects a pdf without r2Key", async () => {
    await rejectsWith(doc({ r2Key: null }), "documents_kind_fields_check");
  });

  it("rejects visibility class without classId, and public with classId", async () => {
    await rejectsWith(doc({ visibility: "class", classId: null }), "documents_visibility_class_check");
    await rejectsWith(doc({ visibility: "public", classId: classId }), "documents_visibility_class_check");
    await doc({ visibility: "class", classId });
  });

  it("rejects unknown kind and visibility", async () => {
    await rejectsWith(doc({ kind: "doc" }), "documents_kind_check");
    await rejectsWith(doc({ visibility: "everyone" }), "documents_visibility_check");
  });

  it("rejects a pdf with null bytes and a pdf with videoUrl", async () => {
    await rejectsWith(doc({ bytes: null }), "documents_kind_fields_check");
    await rejectsWith(doc({ videoUrl: "https://youtu.be/abc" }), "documents_kind_fields_check");
  });

  it("FK has no cascade: deleting a class or teacher that owns documents is rejected", async () => {
    await doc({ visibility: "class", classId });
    await rejectsWith(db.delete(classes).where(sql`id = ${classId}`), "documents_class_id_classes_id_fk");
    await rejectsWith(db.execute(sql`delete from users where id = ${teacherId}`), "foreign key");
    expect((await db.select().from(documents)).length).toBe(1);
  });

  it("accepts a video with videoUrl and no r2Key", async () => {
    await doc({ kind: "video", r2Key: null, bytes: null, videoUrl: "https://youtu.be/abc" });
    await rejectsWith(
      doc({ kind: "video", r2Key: null, bytes: null, videoUrl: null }),
      "documents_kind_fields_check",
    );
    const [row] = await db.select().from(documents);
    expect(row!.downloads).toBe(0);
  });

  it("questions.search_text accepts null", async () => {
    await db.insert(questions).values({ examId, number: 1, type: "short_answer", content: [], answer: "1" });
    const [q] = await db.select().from(questions);
    expect(q!.searchText).toBeNull();
    await db.update(questions).set({ searchText: "dao ham" });
    const [q2] = await db.select().from(questions);
    expect(q2!.searchText).toBe("dao ham");
  });

  it("has the GIN index on questions.tags", async () => {
    const r = await db.execute(sql`select indexname, indexdef from pg_indexes where indexname = 'questions_tags_gin'`);
    const rows = ((r as any).rows ?? r) as { indexdef: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.indexdef.toLowerCase()).toContain("gin");
  });
});
