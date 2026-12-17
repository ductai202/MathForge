import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "../src/db/client";
import { assignments, assignmentTargets, attempts, classMembers, exams } from "../src/db/schema";
import { createTestDb, seedClass, seedStudent, seedUser } from "./helpers";

let db: Db;
let teacherId: string;
let studentId: string;
let assignmentId: string;
let examId: string;

beforeEach(async () => {
  db = await createTestDb();
  teacherId = (await seedUser(db)).id;
  studentId = (await seedStudent(db)).id;
  const [e] = await db
    .insert(exams)
    .values({ code: "E1", title: "E", source: "api", createdBy: teacherId })
    .returning({ id: exams.id });
  examId = e!.id;
  const [a] = await db
    .insert(assignments)
    .values({ examId, teacherId, mode: "test", opensAt: new Date(), shuffleQuestions: false, shuffleChoices: false, reveal: "after_submit" })
    .returning({ id: assignments.id });
  assignmentId = a!.id;
});

const attempt = (status: string, no: number) =>
  db.insert(attempts).values({
    assignmentId, studentId, attemptNo: no, status, startedAt: new Date(), questionOrder: [1, 2, 3], maxScore: 3,
  });

describe("schema p2", () => {
  it("rejects two in_progress attempts", async () => {
    await attempt("in_progress", 1);
    await expect(attempt("in_progress", 2)).rejects.toThrow();
  });
  it("allows in_progress + submitted", async () => {
    await attempt("submitted", 1);
    await attempt("in_progress", 2);
  });
  it("rejects target with both class and student", async () => {
    const c = await seedClass(db, teacherId, { code: "LOP-1" });
    await expect(
      db.insert(assignmentTargets).values({ assignmentId, classId: c.id, studentId }),
    ).rejects.toThrow();
  });
  it("blocks exam delete when assigned", async () => {
    await expect(db.delete(exams).where(eq(exams.id, examId))).rejects.toThrow();
  });
  it("seedClass creates members", async () => {
    const s2 = await seedStudent(db);
    const c = await seedClass(db, teacherId, {
      code: "LOP-2",
      members: [{ userId: studentId, status: "active" }, { userId: s2.id, status: "pending" }],
    });
    const rows = await db.select().from(classMembers).where(eq(classMembers.classId, c.id));
    expect(rows).toHaveLength(2);
  });
});
