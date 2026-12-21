import type { AssignmentSummary, TeacherOverview } from "@ttc/core";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { summarize } from "../assignments/access";
import { requireUser, type AppEnv } from "../auth/middleware";
import { finalizeExpired } from "../attempts/finalize";
import { studentAudience } from "../attempts/ops";
import { classStats } from "../classes/stats";
import { assignments, attempts, classMembers, classes, essayReviews, exams, guests, questions, users } from "../db/schema";
import { FLAG_TAG } from "../exams/mapping";
import { linkSummaries } from "../guests/links";

export const teacherRoutes = new Hono<AppEnv>();
teacherRoutes.use("*", requireUser({ roles: ["teacher"] }));

const DAY = 86_400_000;

teacherRoutes.get("/overview", async (c) => {
  const db = c.get("db");
  const me = c.get("user").id;
  const now = c.get("now")();
  await finalizeExpired(db, { teacherId: me }, now);
  const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

  const live = and(eq(classes.teacherId, me), sql`${classes.archivedAt} is null`);
  const [openClasses, students, pending, resets, subs, flagged, open, classRows, guestStats, links, pendingEssays] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(classes).where(live),
    db
      .select({ n: sql<number>`count(distinct ${classMembers.userId})::int` })
      .from(classMembers)
      .innerJoin(classes, eq(classes.id, classMembers.classId))
      .where(and(live, eq(classMembers.status, "active"))),
    db
      .select({ classId: classMembers.classId, n: sql<number>`count(*)::int` })
      .from(classMembers)
      .innerJoin(classes, eq(classes.id, classMembers.classId))
      .where(and(live, eq(classMembers.status, "pending")))
      .groupBy(classMembers.classId)
      .orderBy(desc(sql`count(*)`), asc(classMembers.classId)),
    db
      .select({ n: sql<number>`count(distinct ${users.id})::int` })
      .from(classMembers)
      .innerJoin(classes, eq(classes.id, classMembers.classId))
      .innerJoin(users, eq(users.id, classMembers.userId))
      .where(and(live, eq(classMembers.status, "active"), sql`${users.resetRequestedAt} is not null`)),
    db
      .select({
        cur: sql<number>`count(*) filter (where ${attempts.submittedAt} >= ${ts(new Date(now.getTime() - 7 * DAY))} and ${attempts.submittedAt} < ${ts(now)})::int`,
        prev: sql<number>`count(*) filter (where ${attempts.submittedAt} >= ${ts(new Date(now.getTime() - 14 * DAY))} and ${attempts.submittedAt} < ${ts(new Date(now.getTime() - 7 * DAY))})::int`,
      })
      .from(attempts)
      .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
      .where(and(eq(assignments.teacherId, me), studentAudience, eq(attempts.status, "submitted"))),
    db
      .select({
        exams: sql<number>`count(distinct ${exams.id})::int`,
        qs: sql<number>`count(${questions.id})::int`,
      })
      .from(questions)
      .innerJoin(exams, eq(exams.id, questions.examId))
      .where(and(eq(exams.status, "draft"), sql`${FLAG_TAG} = any(${questions.tags})`)),
    db
      .select()
      .from(assignments)
      .where(and(eq(assignments.teacherId, me), studentAudience, sql`(${assignments.dueAt} is null or ${assignments.dueAt} > ${ts(now)})`))
      .orderBy(desc(assignments.createdAt), desc(assignments.id))
      .limit(5),
    db.select().from(classes).where(live),
    db
      .select({
        new7d: sql<number>`count(*) filter (where ${guests.createdAt} >= ${ts(new Date(now.getTime() - 7 * DAY))} and ${guests.createdAt} < ${ts(now)})::int`,
        uncontacted: sql<number>`count(*) filter (where ${guests.status} in ('new','wants_callback'))::int`,
      })
      .from(guests)
      .where(eq(guests.teacherId, me)),
    linkSummaries(db, me, now),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(essayReviews)
      .innerJoin(attempts, eq(attempts.id, essayReviews.attemptId))
      .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
      .where(and(eq(assignments.teacherId, me), sql`${assignments.audience} <> 'guests'`, eq(essayReviews.status, "pending"))),
  ]);

  // Lớp đông học sinh nhất; điểm TB chỉ có khi lớp có bài nộp.
  const stats = await classStats(db, classRows.map((r) => r.id), now);
  const top = classRows
    .map((r) => ({ name: r.name, id: r.id, s: stats.get(r.id)! }))
    .sort((a, b) => b.s.studentCount - a.s.studentCount || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))[0];

  const openAssignments: AssignmentSummary[] = await summarize(db, open);
  const out: TeacherOverview = {
    students: students[0]!.n,
    openClasses: openClasses[0]!.n,
    submissions7d: subs[0]!.cur,
    submissionsPrev7d: subs[0]!.prev,
    topClass: top && top.s.avg10 != null ? { name: top.name, avg10: top.s.avg10 } : null,
    todos: {
      pendingMembers: pending.reduce((a, r) => a + r.n, 0),
      pendingClassId: pending[0]?.classId ?? null,
      flaggedExams: flagged[0]!.exams,
      flaggedQuestions: flagged[0]!.qs,
      resetRequests: resets[0]!.n,
      pendingEssays: pendingEssays[0]!.n,
    },
    openAssignments,
    guests: { new7d: guestStats[0]!.new7d, uncontacted: guestStats[0]!.uncontacted },
    openGuestLinks: links.filter((l) => l.status === "open").slice(0, 2),
  };
  return c.json(out);
});
