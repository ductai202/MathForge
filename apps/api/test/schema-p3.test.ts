import { beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Db } from "../src/db/client";
import {
  assignments,
  assignmentTargets,
  attempts,
  exams,
  guestLinks,
  guests,
} from "../src/db/schema";
import { createTestDb, seedGuestLink, seedStudent, seedUser } from "./helpers";

const drizzleDir = fileURLToPath(new URL("../drizzle", import.meta.url));

function migrationSql(prefix: string): string {
  const file = readdirSync(drizzleDir).find((f) => f.startsWith(`${prefix}_`) && f.endsWith(".sql"));
  if (!file) throw new Error(`missing migration ${prefix}`);
  return readFileSync(`${drizzleDir}/${file}`, "utf8").replaceAll("--> statement-breakpoint", "");
}

describe("migration 0004 on a P2 database", () => {
  it("keeps existing attempts and assignments valid", async () => {
    const client = new PGlite();
    for (const p of ["0000", "0001", "0002", "0003"]) await client.exec(migrationSql(p));
    await client.exec(`
      insert into users (id, role, username, display_name, password_hash)
        values ('00000000-0000-0000-0000-000000000001', 'teacher', 'gv', 'Thầy', 'x'),
               ('00000000-0000-0000-0000-000000000002', 'student', 'TTC-0001', 'Học sinh', 'x');
      insert into exams (id, code, title, source, created_by)
        values ('00000000-0000-0000-0000-000000000003', 'E1', 'Đề', 'api', '00000000-0000-0000-0000-000000000001');
      insert into assignments (id, exam_id, teacher_id, mode, opens_at)
        values ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003',
                '00000000-0000-0000-0000-000000000001', 'test', now());
      insert into attempts (id, assignment_id, student_id, attempt_no, status, started_at, submitted_at, question_order, score, max_score)
        values ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000004',
                '00000000-0000-0000-0000-000000000002', 1, 'submitted', now(), now(), '{1,2,3}', 2, 3);
    `);
    await client.exec(migrationSql("0004"));
    const at = await client.query<{ student_id: string; guest_id: string | null; status: string }>(
      "select student_id, guest_id, status from attempts",
    );
    expect(at.rows).toEqual([
      { student_id: "00000000-0000-0000-0000-000000000002", guest_id: null, status: "submitted" },
    ]);
    const as = await client.query<{ audience: string }>("select audience from assignments");
    expect(as.rows).toEqual([{ audience: "students" }]);
    await client.close();
  });
});

describe("schema p3", () => {
  let db: Db;
  let teacherId: string;
  let studentId: string;
  let examId: string;

  beforeEach(async () => {
    db = await createTestDb();
    teacherId = (await seedUser(db)).id;
    studentId = (await seedStudent(db)).id;
    const [e] = await db
      .insert(exams)
      .values({ code: "E1", title: "E", source: "api", createdBy: teacherId, status: "published" })
      .returning({ id: exams.id });
    examId = e!.id;
  });

  let tokenSeq = 0;
  const addGuest = async (linkId: string, phone: string) => {
    const [g] = await db
      .insert(guests)
      .values({
        linkId,
        teacherId,
        name: "Khách",
        phone,
        consentAt: new Date(),
        consentText: "Thông tin chỉ dùng để thầy liên hệ tư vấn.",
        resumeTokenHash: `hash-${++tokenSeq}-${Math.random()}`,
      })
      .returning({ id: guests.id });
    return g!.id;
  };

  const guestAttempt = (assignmentId: string, owner: { studentId?: string | null; guestId?: string | null }) =>
    db.insert(attempts).values({
      assignmentId,
      studentId: owner.studentId ?? null,
      guestId: owner.guestId ?? null,
      attemptNo: 1,
      status: "in_progress",
      startedAt: new Date(),
      questionOrder: [1, 2, 3],
      maxScore: 3,
    });

  it("rejects attempt with both student and guest, and with neither", async () => {
    const link = await seedGuestLink(db, teacherId, { examId });
    const guestId = await addGuest(link.id, "0987654321");
    await expect(guestAttempt(link.assignmentId, { studentId, guestId })).rejects.toThrow();
    await expect(guestAttempt(link.assignmentId, {})).rejects.toThrow();
    await guestAttempt(link.assignmentId, { guestId });
  });

  it("allows only one attempt per guest", async () => {
    const link = await seedGuestLink(db, teacherId, { examId });
    const guestId = await addGuest(link.id, "0987654321");
    await guestAttempt(link.assignmentId, { guestId });
    await expect(
      db.insert(attempts).values({
        assignmentId: link.assignmentId,
        guestId,
        attemptNo: 2,
        status: "submitted",
        startedAt: new Date(),
        questionOrder: [1],
        maxScore: 1,
      }),
    ).rejects.toThrow();
  });

  it("unique (link, phone); same phone on another link is fine", async () => {
    const l1 = await seedGuestLink(db, teacherId, { examId });
    const l2 = await seedGuestLink(db, teacherId, { examId });
    await addGuest(l1.id, "0987654321");
    await expect(addGuest(l1.id, "0987654321")).rejects.toThrow();
    await addGuest(l2.id, "0987654321");
  });

  it("deleting a link cascades to guests and their attempts", async () => {
    const link = await seedGuestLink(db, teacherId, { examId });
    const guestId = await addGuest(link.id, "0987654321");
    await guestAttempt(link.assignmentId, { guestId });
    await db.delete(guestLinks).where(eq(guestLinks.id, link.id));
    expect(await db.select().from(guests)).toHaveLength(0);
    expect(await db.select().from(attempts)).toHaveLength(0);
  });

  it("blocks exam delete while a link exists", async () => {
    await seedGuestLink(db, teacherId, { examId });
    await expect(db.delete(exams).where(eq(exams.id, examId))).rejects.toThrow();
  });

  it("blocks assignment delete while a link references it", async () => {
    const link = await seedGuestLink(db, teacherId, { examId });
    await expect(db.delete(assignments).where(eq(assignments.id, link.assignmentId))).rejects.toThrow();
  });

  it("rejects unknown link kind, audience and guest status", async () => {
    const link = await seedGuestLink(db, teacherId, { examId });
    await expect(db.update(guestLinks).set({ kind: "other" }).where(eq(guestLinks.id, link.id))).rejects.toThrow();
    await expect(
      db.update(assignments).set({ audience: "others" }).where(eq(assignments.id, link.assignmentId)),
    ).rejects.toThrow();
    const guestId = await addGuest(link.id, "0987654321");
    await expect(db.update(guests).set({ status: "bogus" }).where(eq(guests.id, guestId))).rejects.toThrow();
  });

  it("seedGuestLink creates a hidden guests-audience assignment without targets", async () => {
    const link = await seedGuestLink(db, teacherId, { examId, showAnswers: true, durationMinutes: 45 });
    expect(link.code).toMatch(/^[A-Za-z0-9-]{4,48}$/);
    const [a] = await db.select().from(assignments).where(eq(assignments.id, link.assignmentId));
    expect(a).toMatchObject({ audience: "guests", mode: "test", reveal: "after_submit", durationMinutes: 45, dueAt: null });
    expect(await db.select().from(assignmentTargets).where(eq(assignmentTargets.assignmentId, link.assignmentId))).toHaveLength(0);
    const [l] = await db.select().from(guestLinks).where(eq(guestLinks.id, link.id));
    expect(l).toMatchObject({ teacherId, kind: "public", showAnswers: true, openCount: 0, lockedAt: null });

    const hidden = await seedGuestLink(db, teacherId, { examId, kind: "invite", showAnswers: false });
    const [b] = await db.select().from(assignments).where(eq(assignments.id, hidden.assignmentId));
    expect(b!.reveal).toBe("never");
  });

  it("student assignments default to audience students", async () => {
    const [a] = await db
      .insert(assignments)
      .values({ examId, teacherId, mode: "test", opensAt: new Date() })
      .returning();
    expect(a!.audience).toBe("students");
  });
});
