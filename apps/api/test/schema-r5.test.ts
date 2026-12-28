import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const drizzleDir = fileURLToPath(new URL("../drizzle", import.meta.url));
const migrationFiles = () => readdirSync(drizzleDir).filter((f) => f.endsWith(".sql")).sort();
const readSql = (f: string) => readFileSync(`${drizzleDir}/${f}`, "utf8").replaceAll("--> statement-breakpoint", "");
const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("R5a migration on existing database", () => {
  it("r5_shuffle_choices copies existing default_shuffle into default_shuffle_choices", async () => {
    const files = migrationFiles();
    const mig = files.find((f) => f.includes("r5_shuffle_choices"));
    if (!mig) throw new Error("missing r5_shuffle_choices migration");
    const client = new PGlite();
    for (const f of files.filter((x) => x < mig)) await client.exec(readSql(f));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash)
        values ('${U(1)}', 'teacher', 'gv1', 'Thầy 1', 'x'), ('${U(2)}', 'teacher', 'gv2', 'Thầy 2', 'x');
      insert into teacher_settings (teacher_id, default_shuffle)
        values ('${U(1)}', false), ('${U(2)}', true);
    `);
    await client.exec(readSql(mig));
    const rows = (
      await client.query("select teacher_id, default_shuffle, default_shuffle_choices from teacher_settings order by teacher_id")
    ).rows;
    expect(rows).toEqual([
      { teacher_id: U(1), default_shuffle: false, default_shuffle_choices: false },
      { teacher_id: U(2), default_shuffle: true, default_shuffle_choices: true },
    ]);
    await client.close();
  });
});

describe("R5b migration: question_revisions on existing database", () => {
  it("adds revision columns with default 1 and creates question_revisions table", async () => {
    const files = migrationFiles();
    const mig = files.find((f) => f.includes("r5_question_revisions"));
    if (!mig) throw new Error("missing r5_question_revisions migration");
    const client = new PGlite();
    for (const f of files.filter((x) => x < mig)) await client.exec(readSql(f));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash)
        values ('${U(1)}', 'teacher', 'gv', 'Thầy', 'x'), ('${U(9)}', 'student', 'hs', 'Em', 'x');
      insert into exams (id, code, title, source, created_by, status)
        values ('${U(3)}', 'e1', 'Đề', 'api', '${U(1)}', 'published');
      insert into questions (id, exam_id, number, type, content, answer, points)
        values ('${U(6)}', '${U(3)}', 1, 'mcq', '[]', '"A"', 1);
      insert into assignments (id, exam_id, teacher_id, mode, opens_at)
        values ('${U(4)}', '${U(3)}', '${U(1)}', 'test', now());
      insert into attempts (id, assignment_id, student_id, attempt_no, status, started_at, question_order, max_score, score, submitted_at)
        values ('${U(5)}', '${U(4)}', '${U(9)}', 1, 'submitted', now(), '{1}', 1, 1, now());
    `);
    await client.exec(readSql(mig));
    expect((await client.query("select revision from exams")).rows).toEqual([{ revision: 1 }]);
    expect((await client.query("select status, score, exam_revision from attempts")).rows).toEqual([
      { status: "submitted", score: "1", exam_revision: 1 },
    ]);
    expect((await client.query("select count(*)::int as n from question_revisions")).rows).toEqual([{ n: 0 }]);
    await expect(
      client.exec(`insert into question_revisions (question_id, last_revision, content) values ('${U(6)}', 0, '[]')`),
    ).rejects.toThrow(/question_revisions_last_check/);
    await client.close();
  });
});

describe("R5b migration: document_classes on existing database", () => {
  it("backfills visibility='class' documents into document_classes and drops the old check", async () => {
    const files = migrationFiles();
    const mig = files.find((f) => f.includes("r5_document_classes"));
    if (!mig) throw new Error("missing r5_document_classes migration");
    const client = new PGlite();
    for (const f of files.filter((x) => x < mig)) await client.exec(readSql(f));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash)
        values ('${U(1)}', 'teacher', 'gv', 'Thầy', 'x');
      insert into classes (id, teacher_id, name, code)
        values ('${U(10)}', '${U(1)}', 'Lớp 10A', 'L10A');
      insert into documents (id, teacher_id, title, category, kind, r2_key, bytes, visibility, class_id)
        values
          ('${U(20)}', '${U(1)}', 'TL lớp', 'Sách lý thuyết', 'pdf', 'documents/a.pdf', 100, 'class', '${U(10)}'),
          ('${U(21)}', '${U(1)}', 'TL chung', 'Sách lý thuyết', 'pdf', 'documents/b.pdf', 100, 'students', null);
    `);
    await client.exec(readSql(mig));
    const rows = (await client.query("select document_id, class_id from document_classes order by document_id")).rows;
    expect(rows).toEqual([{ document_id: U(20), class_id: U(10) }]);
    // Cột cũ vẫn còn (expand-only), check documents_visibility_class_check đã bỏ nên class_id = null hợp lệ
    await client.exec(`
      insert into documents (id, teacher_id, title, category, kind, r2_key, bytes, visibility, class_id)
        values ('${U(22)}', '${U(1)}', 'TL mới', 'Sách lý thuyết', 'pdf', 'documents/c.pdf', 100, 'class', null);
    `);
    await client.close();
  });
});
