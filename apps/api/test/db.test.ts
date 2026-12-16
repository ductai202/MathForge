import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/db/client";
import { exams, questionGroups, questions, users } from "../src/db/schema";
import { createTestDb, seedUser } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});

async function mkExam(code: string) {
  const u = await seedUser(db);
  const [e] = await db
    .insert(exams)
    .values({ code, title: "T", source: "api", createdBy: u.id })
    .returning();
  return e!;
}
const q = (examId: string, number: number) => ({
  examId,
  number,
  type: "short_answer",
  content: [],
  answer: "1",
});

describe("db schema", () => {
  it("inserts and reads a user by username", async () => {
    const s = await seedUser(db, { username: "thay-long" });
    const [u] = await db.select().from(users).where(eq(users.username, "thay-long"));
    expect(u!.id).toBe(s.id);
    expect(u!.role).toBe("teacher");
    expect(u!.disabled).toBe(false);
    expect(u!.passwordHash).toMatch(/^pbkdf2\$100000\$/);
  });

  it("rejects duplicate usernames", async () => {
    await seedUser(db, { username: "dup" });
    await expect(seedUser(db, { username: "dup" })).rejects.toThrow();
  });

  it("rejects duplicate (exam_id, number)", async () => {
    const e = await mkExam("dup-number");
    await db.insert(questions).values(q(e.id, 1));
    await expect(db.insert(questions).values(q(e.id, 1))).rejects.toThrow();
  });

  it("enforces check constraints", async () => {
    const u = await seedUser(db);
    await expect(
      db.insert(exams).values({ code: "bad-status", title: "x", source: "api", status: "weird", createdBy: u.id }),
    ).rejects.toThrow();
    await expect(
      db.insert(exams).values({ code: "bad-source", title: "x", source: "ftp", createdBy: u.id }),
    ).rejects.toThrow();
    await expect(
      db.insert(users).values({ role: "admin", username: "r", displayName: "r", passwordHash: "x" }),
    ).rejects.toThrow();
  });

  it("enforces unique exam code and unique (exam_id, group key)", async () => {
    const e = await mkExam("uniq-code");
    await expect(mkExam("uniq-code")).rejects.toThrow();
    await db.insert(questionGroups).values({ examId: e.id, key: "g1", content: [] });
    await expect(
      db.insert(questionGroups).values({ examId: e.id, key: "g1", content: [] }),
    ).rejects.toThrow();
  });

  it("cascades questions and groups when an exam is deleted", async () => {
    const e = await mkExam("cascade");
    const [g] = await db.insert(questionGroups).values({ examId: e.id, key: "g", content: [] }).returning();
    await db.insert(questions).values({ ...q(e.id, 1), groupId: g!.id });
    await db.delete(exams).where(eq(exams.id, e.id));
    expect(await db.select().from(questions).where(eq(questions.examId, e.id))).toHaveLength(0);
    expect(await db.select().from(questionGroups).where(eq(questionGroups.examId, e.id))).toHaveLength(0);
  });

  it("defaults: draft status, points 1, empty tags", async () => {
    const e = await mkExam("defaults");
    expect(e.status).toBe("draft");
    expect(e.tags).toEqual([]);
    const [r] = await db.insert(questions).values(q(e.id, 1)).returning();
    expect(r!.points).toBe(1);
    expect(r!.tags).toEqual([]);
  });

  it("round-trips string jsonb answers without turning them into numbers/booleans", async () => {
    const e = await mkExam("jsonb-roundtrip");
    const answers = ["4", "-3", "1,5", "true", "null", "4/3", "−3", ""];
    let n = 0;
    for (const a of answers) await db.insert(questions).values({ ...q(e.id, ++n), answer: a });
    const rows = await db.select().from(questions).where(eq(questions.examId, e.id));
    expect(rows.sort((x, y) => x.number - y.number).map((r) => r.answer)).toEqual(answers);
    const [r] = await db
      .insert(questions)
      .values({ ...q(e.id, 99), type: "true_false", answer: [true, false, true, false], accept: ["1", "2"], choices: null })
      .returning();
    expect(r!.answer).toEqual([true, false, true, false]);
    expect(r!.accept).toEqual(["1", "2"]);
    expect(r!.choices).toBeNull();
  });
});
