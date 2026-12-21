import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/client";
import {
  assignments, attempts, essayImages, essayReviews, exams, questions, teacherAiKeys, teacherAiSettings,
} from "../src/db/schema";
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

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("R3 migration on an R2 database", () => {
  it("keeps questions and attempts, accepts essays and awaiting_review afterwards", async () => {
    const files = migrationFiles();
    const r3 = files.find((f) => f.includes("r3_essay"));
    if (!r3) throw new Error("missing r3_essay migration");
    const client = new PGlite();
    for (const f of files.filter((x) => x < r3)) await client.exec(readSql(f));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash) values ('${U(1)}', 'teacher', 'gv', 'Thầy', 'x'), ('${U(9)}', 'student', 'hs', 'Em', 'x');
      insert into exams (id, code, title, source, created_by, status) values ('${U(3)}', 'e1', 'Đề', 'api', '${U(1)}', 'published');
      insert into questions (exam_id, number, type, content, answer, points) values ('${U(3)}', 1, 'mcq', '[]', '"A"', 1);
      insert into assignments (id, exam_id, teacher_id, mode, opens_at) values ('${U(4)}', '${U(3)}', '${U(1)}', 'test', now());
      insert into attempts (id, assignment_id, student_id, attempt_no, status, started_at, question_order, max_score, score, submitted_at)
        values ('${U(5)}', '${U(4)}', '${U(9)}', 1, 'submitted', now(), '{1}', 1, 1, now());
    `);
    await client.exec(readSql(r3));
    expect((await client.query("select type, answer, rubric from questions")).rows).toEqual([{ type: "mcq", answer: "A", rubric: null }]);
    expect((await client.query("select status, score from attempts")).rows).toEqual([{ status: "submitted", score: "1" }]);
    await client.exec(`insert into questions (exam_id, number, type, content, answer, rubric, points) values ('${U(3)}', 2, 'essay', '[]', null, '[{"text":"b","points":1}]', 1)`);
    await client.exec(`update attempts set status = 'awaiting_review', score = null`);
    await expect(client.exec(`insert into questions (exam_id, number, type, content, answer, points) values ('${U(3)}', 3, 'mcq', '[]', null, 1)`)).rejects.toThrow(/questions_essay_fields_check/);
    await expect(client.exec(`insert into questions (exam_id, number, type, content, answer, rubric, points) values ('${U(3)}', 4, 'essay', '[]', '"A"', '[]', 1)`)).rejects.toThrow(/questions_essay_fields_check/);
    await client.close();
  });
});

describe("schema r3 constraints", () => {
  let db: Db;
  let teacherId: string;
  let attemptId: string;

  beforeEach(async () => {
    db = await createTestDb();
    teacherId = (await seedUser(db)).id;
    const studentId = (await seedUser(db, { role: "student" })).id;
    const [e] = await db.insert(exams).values({ code: "e1", title: "Đề", source: "api", status: "published", createdBy: teacherId }).returning({ id: exams.id });
    await db.insert(questions).values({ examId: e!.id, number: 1, type: "essay", content: [], answer: null, rubric: [{ text: "b", points: 1 }], points: 1 });
    const [a] = await db.insert(assignments).values({ examId: e!.id, teacherId, mode: "test", opensAt: new Date() }).returning({ id: assignments.id });
    const [t] = await db
      .insert(attempts)
      .values({ assignmentId: a!.id, studentId, attemptNo: 1, status: "awaiting_review", startedAt: new Date(), questionOrder: [1], maxScore: 1 })
      .returning({ id: attempts.id });
    attemptId = t!.id;
  });

  const image = (over: Partial<typeof essayImages.$inferInsert> = {}) =>
    db.insert(essayImages).values({ attemptId, questionNumber: 1, position: 1, r2Key: `essay/${attemptId}/${crypto.randomUUID()}.jpg`, bytes: 10, width: 100, height: 100, ...over });

  it("limits essay images to 4 positions, 1600 px and one key", async () => {
    await image();
    await rejectsWith(image({ position: 5 }), "essay_images_position_check");
    await rejectsWith(image({ position: 2, width: 1601 }), "essay_images_size_check");
    await rejectsWith(image({ position: 1 }), "essay_images_slot");
    await image({ position: 2, r2Key: "same" });
    await rejectsWith(image({ position: 3, r2Key: "same" }), "essay_images_r2_key_unique");
  });

  it("a confirmed review needs points and confirmed_at; a suggested AI state needs ai_steps", async () => {
    await rejectsWith(db.insert(essayReviews).values({ attemptId, questionNumber: 1, status: "confirmed" }), "essay_reviews_confirmed_check");
    await rejectsWith(db.insert(essayReviews).values({ attemptId, questionNumber: 1, aiStatus: "suggested" }), "essay_reviews_ai_check");
    await db.insert(essayReviews).values({ attemptId, questionNumber: 1 });
    await rejectsWith(db.insert(essayReviews).values({ attemptId, questionNumber: 1 }), "essay_reviews_attempt_id_question_number_pk");
    await db.update(essayReviews).set({ status: "confirmed", points: 1, confirmedAt: new Date(), steps: [1] }).where(eq(essayReviews.attemptId, attemptId));
    await db.update(essayReviews).set({ aiStatus: "suggested", aiSteps: [{ points: 1, reason: "ok", uncertain: false }] }).where(eq(essayReviews.attemptId, attemptId));
  });

  it("rejects unknown providers and a key without last4", async () => {
    await rejectsWith(db.insert(teacherAiSettings).values({ teacherId, provider: "mistral" }), "teacher_ai_settings_provider_check");
    await rejectsWith(db.insert(teacherAiKeys).values({ teacherId, provider: "mistral" }), "teacher_ai_keys_provider_check");
    await rejectsWith(db.insert(teacherAiKeys).values({ teacherId, provider: "claude", keyEnc: "x" }), "teacher_ai_keys_last4_check");
    await db.insert(teacherAiKeys).values({ teacherId, provider: "claude", keyEnc: "x", keyLast4: "abcd" });
  });

  it("deleting an attempt cascades its images and reviews", async () => {
    await image();
    await db.insert(essayReviews).values({ attemptId, questionNumber: 1 });
    await db.delete(attempts).where(eq(attempts.id, attemptId));
    expect(await db.select().from(essayImages)).toEqual([]);
    expect(await db.select().from(essayReviews)).toEqual([]);
  });
});
