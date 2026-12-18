import type { HistoryItem, TeacherStudentStats } from "@ttc/core";
import { and, asc, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { Hono } from "hono";
import { hashPassword } from "../auth/password";
import { requireUser, type AppEnv } from "../auth/middleware";
import { generateTempPassword } from "../auth/passwords-temp";
import { teacherOwnsStudent } from "../classes/access";
import { finalizeExpired } from "../attempts/finalize";
import { studentAudience } from "../attempts/ops";
import { assignments, attempts, classMembers, classes, exams, sessions, users } from "../db/schema";
import { loadStudentStats } from "../stats/queries";
import { isUuid } from "../util";

export const studentRoutes = new Hono<AppEnv>();
studentRoutes.use("*", requireUser({ roles: ["teacher"] }));

studentRoutes.post("/:id/reset-password", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!isUuid(id) || !(await teacherOwnsStudent(db, c.get("user").id, id))) {
    return c.json({ error: "not_found" }, 404);
  }
  const tempPassword = generateTempPassword();
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(tempPassword), mustChangePassword: true, resetRequestedAt: null })
    .where(and(eq(users.id, id), eq(users.role, "student")));
  await db.delete(sessions).where(eq(sessions.userId, id));
  c.header("Cache-Control", "no-store");
  return c.json({ tempPassword });
});

studentRoutes.get("/", async (c) => {
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const q = (c.req.query("q") ?? "").trim();
  if (!q) return c.json([]);
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const found = await db
    .selectDistinct({ userId: users.id, name: users.displayName, username: users.username })
    .from(users)
    .innerJoin(classMembers, eq(classMembers.userId, users.id))
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(
      and(
        eq(classes.teacherId, teacherId),
        eq(classMembers.status, "active"),
        or(ilike(users.displayName, like), ilike(users.username, like), ilike(users.phone, like)),
      ),
    )
    .orderBy(asc(users.displayName), asc(users.username))
    .limit(20);
  if (!found.length) return c.json([]);
  const names = await db
    .select({ userId: classMembers.userId, name: classes.name })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(
      and(
        inArray(classMembers.userId, found.map((f) => f.userId)),
        eq(classes.teacherId, teacherId),
        eq(classMembers.status, "active"),
      ),
    )
    .orderBy(asc(classes.name));
  return c.json(
    found.map((f) => ({ ...f, classNames: names.filter((n) => n.userId === f.userId).map((n) => n.name) })),
  );
});

studentRoutes.get("/:id/stats", async (c) => {
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const id = c.req.param("id");
  if (!isUuid(id) || !(await teacherOwnsStudent(db, teacherId, id))) return c.json({ error: "not_found" }, 404);
  const now = c.get("now")();
  await finalizeExpired(db, { studentId: id, teacherId }, now);
  const [stats, [u], classRows, rows] = await Promise.all([
    loadStudentStats(db, id, now, { teacherId }),
    db.select({ id: users.id, name: users.displayName, username: users.username, phone: users.phone }).from(users).where(eq(users.id, id)).limit(1),
    db
      .select({ name: classes.name })
      .from(classMembers)
      .innerJoin(classes, eq(classes.id, classMembers.classId))
      .where(and(eq(classMembers.userId, id), eq(classMembers.status, "active"), eq(classes.teacherId, teacherId)))
      .orderBy(asc(classes.name)),
    db
      .select({
        attemptId: attempts.id,
        examTitle: exams.title,
        mode: assignments.mode,
        score: attempts.score,
        maxScore: attempts.maxScore,
        submittedAt: attempts.submittedAt,
        startedAt: attempts.startedAt,
        scale: exams.scale,
      })
      .from(attempts)
      .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
      .innerJoin(exams, eq(exams.id, assignments.examId))
      .where(and(eq(attempts.studentId, id), eq(attempts.status, "submitted"), eq(assignments.teacherId, teacherId), studentAudience))
      .orderBy(desc(attempts.submittedAt), desc(attempts.startedAt))
      .limit(100),
  ]);
  if (!u) return c.json({ error: "not_found" }, 404);
  const history: HistoryItem[] = rows.map((r) => ({
    attemptId: r.attemptId,
    examTitle: r.examTitle,
    mode: r.mode as HistoryItem["mode"],
    score: r.score ?? 0,
    maxScore: r.maxScore,
    submittedAt: (r.submittedAt ?? new Date(0)).toISOString(),
    durationMinutes: r.submittedAt ? Math.max(0, Math.round((r.submittedAt.getTime() - r.startedAt.getTime()) / 60000)) : 0,
    scale: r.scale ?? null,
  }));
  const out: TeacherStudentStats = { ...stats, student: { ...u, classNames: classRows.map((r) => r.name) }, history };
  c.header("Cache-Control", "no-store");
  return c.json(out);
});
