import { isBlank, type HistoryItem, type StudentAssignment, type StudentAssignmentDetail } from "@ttc/core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { canAccessAssignment, examMaxScores, studentAssignmentIds } from "../assignments/access";
import { finalizeExpired } from "../attempts/finalize";
import { buildChoiceOrders, buildQuestionOrder } from "../attempts/shuffle";
import { findJoinableClass } from "../classes/access";
import type { Db } from "../db/client";
import { assignmentTargets, assignments, attemptAnswers, attempts, classMembers, classes, exams, questionGroups, questions, users } from "../db/schema";
import { isObject, isUniqueViolation, isUuid, readJson } from "../util";

export const meRoutes = new Hono<AppEnv>();
meRoutes.use("*", requireUser({ roles: ["student"] }));

meRoutes.get("/classes", async (c) => {
  const db = c.get("db");
  const mine = await db
    .select({
      id: classes.id,
      name: classes.name,
      teacherName: users.displayName,
      status: classMembers.status,
    })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .innerJoin(users, eq(users.id, classes.teacherId))
    .where(eq(classMembers.userId, c.get("user").id))
    .orderBy(asc(classes.name));
  const counts = mine.length
    ? await db
        .select({ classId: classMembers.classId, n: sql<number>`count(*)::int` })
        .from(classMembers)
        .where(and(inArray(classMembers.classId, mine.map((m) => m.id)), eq(classMembers.status, "active")))
        .groupBy(classMembers.classId)
    : [];
  const byClass = new Map(counts.map((r) => [r.classId, r.n]));
  return c.json(mine.map((m) => ({ ...m, studentCount: byClass.get(m.id) ?? 0 })));
});

meRoutes.post("/classes/join", async (c) => {
  const body = await readJson(c);
  const code = isObject(body) && typeof body.code === "string" ? body.code : "";
  if (!code.trim()) return c.json({ error: "invalid_body" }, 400);
  const db = c.get("db");
  const r = await findJoinableClass(db, code);
  if (!r.ok) return c.json({ error: r.error }, r.status);
  const userId = c.get("user").id;
  const now = c.get("now")();
  const [m] = await db
    .select({ status: classMembers.status })
    .from(classMembers)
    .where(and(eq(classMembers.classId, r.cls.id), eq(classMembers.userId, userId)))
    .limit(1);
  if (m && m.status !== "rejected") return c.json({ error: "already_member" }, 409);
  if (m) {
    await db
      .update(classMembers)
      .set({ status: "pending", requestedAt: now, decidedAt: null })
      .where(and(eq(classMembers.classId, r.cls.id), eq(classMembers.userId, userId)));
  } else {
    await db
      .insert(classMembers)
      .values({ classId: r.cls.id, userId, status: "pending", requestedAt: now })
      .onConflictDoNothing();
  }
  return c.json({ status: "pending" }, 201);
});

type AsgRow = typeof assignments.$inferSelect;

/** Dựng StudentAssignment cho một tập assignment đã lọc quyền, bằng các truy vấn gộp. */
async function buildStudentAssignments(db: Db, studentId: string, rows: AsgRow[], now: Date) {
  const ids = rows.map((r) => r.id);
  const examIds = [...new Set(rows.map((r) => r.examId))];
  const [exs, qs, myClasses, mine] = await Promise.all([
    db.select().from(exams).where(inArray(exams.id, examIds)),
    db
      .select({ examId: questions.examId, tags: questions.tags })
      .from(questions)
      .where(inArray(questions.examId, examIds))
      .orderBy(asc(questions.examId), asc(questions.number)),
    db
      .select({ a: assignmentTargets.assignmentId, name: classes.name })
      .from(assignmentTargets)
      .innerJoin(classMembers, and(eq(classMembers.classId, assignmentTargets.classId), eq(classMembers.userId, studentId), eq(classMembers.status, "active")))
      .innerJoin(classes, eq(classes.id, assignmentTargets.classId))
      .where(inArray(assignmentTargets.assignmentId, ids))
      .orderBy(asc(classes.name)),
    db.select().from(attempts).where(and(eq(attempts.studentId, studentId), inArray(attempts.assignmentId, ids))),
  ]);
  const open = mine.filter((a) => a.status === "in_progress");
  const answers = open.length
    ? await db
        .select({ attemptId: attemptAnswers.attemptId, response: attemptAnswers.response })
        .from(attemptAnswers)
        .where(inArray(attemptAnswers.attemptId, open.map((a) => a.id)))
    : [];
  const answered = new Map<string, number>();
  for (const r of answers) if (!isBlank(r.response as never)) answered.set(r.attemptId, (answered.get(r.attemptId) ?? 0) + 1);

  const exById = new Map(exs.map((e) => [e.id, e]));
  const qCount = new Map<string, number>();
  const topics = new Map<string, string[]>();
  for (const q of qs) {
    qCount.set(q.examId, (qCount.get(q.examId) ?? 0) + 1);
    const t = topics.get(q.examId) ?? [];
    for (const tag of q.tags) if (!t.includes(tag)) t.push(tag);
    topics.set(q.examId, t);
  }
  const className = new Map<string, string>();
  for (const c of myClasses) if (!className.has(c.a)) className.set(c.a, c.name);
  const byAsg = new Map<string, (typeof mine)[number][]>();
  for (const a of mine) byAsg.set(a.assignmentId, [...(byAsg.get(a.assignmentId) ?? []), a]);

  return rows.map((r) => {
    const ex = exById.get(r.examId)!;
    const att = byAsg.get(r.id) ?? [];
    const cur = att.find((a) => a.status === "in_progress") ?? null;
    const subs = att.filter((a) => a.status === "submitted" && a.submittedAt);
    const best = subs.reduce<(typeof subs)[number] | null>(
      (b, a) => (!b || (a.score ?? 0) > (b.score ?? 0) ? a : b),
      null,
    );
    const pastDue = r.dueAt != null && r.dueAt <= now;
    const exhausted = r.maxAttempts != null && att.length >= r.maxAttempts;
    const state: StudentAssignment["state"] = cur
      ? "in_progress"
      : subs.length > 0 && (exhausted || pastDue)
        ? "done"
        : subs.length === 0 && pastDue && att.length === 0
          ? "closed"
          : "not_started";
    const base: StudentAssignment = {
      id: r.id,
      examTitle: ex.title,
      mode: r.mode as StudentAssignment["mode"],
      className: className.get(r.id) ?? null,
      questionCount: qCount.get(r.examId) ?? 0,
      durationMinutes: r.durationMinutes,
      opensAt: r.opensAt.toISOString(),
      dueAt: r.dueAt ? r.dueAt.toISOString() : null,
      maxAttempts: r.maxAttempts,
      attemptsUsed: att.length,
      tags: ex.tags,
      state,
      current: cur
        ? { attemptId: cur.id, answered: answered.get(cur.id) ?? 0, deadlineAt: cur.deadlineAt ? cur.deadlineAt.toISOString() : null }
        : null,
      best: best
        ? {
            attemptId: best.id,
            score: best.score ?? 0,
            maxScore: best.maxScore,
            submittedAt: best.submittedAt!.toISOString(),
            durationMinutes: Math.round((best.submittedAt!.getTime() - best.startedAt.getTime()) / 60000),
          }
        : null,
    };
    const detail: StudentAssignmentDetail = {
      ...base,
      description: ex.description,
      reveal: r.reveal as StudentAssignmentDetail["reveal"],
      shuffleQuestions: r.shuffleQuestions,
      shuffleChoices: r.shuffleChoices,
      topics: topics.get(r.examId) ?? [],
    };
    return detail;
  });
}

const visibleToStudent = (studentId: string, now: Date, db: Db) =>
  and(sql`${assignments.id} in ${studentAssignmentIds(db, studentId)}`, sql`${assignments.opensAt} <= ${now.toISOString()}::timestamptz`);

meRoutes.get("/assignments", async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  await finalizeExpired(db, { studentId: c.get("user").id }, now);
  const rows = await db
    .select()
    .from(assignments)
    .where(visibleToStudent(c.get("user").id, now, db))
    .orderBy(sql`${assignments.dueAt} asc nulls last`, asc(assignments.createdAt), asc(assignments.id));
  if (!rows.length) return c.json([]);
  const out = await buildStudentAssignments(db, c.get("user").id, rows, now);
  // Danh sách không kèm trường chi tiết.
  return c.json(out.map(({ description: _d, reveal: _r, shuffleQuestions: _sq, shuffleChoices: _sc, topics: _t, ...a }) => a));
});

meRoutes.get("/assignments/:id", async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const id = c.req.param("id");
  if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
  await finalizeExpired(db, { studentId: c.get("user").id }, now);
  const [row] = await db
    .select()
    .from(assignments)
    .where(and(eq(assignments.id, id), visibleToStudent(c.get("user").id, now, db)))
    .limit(1);
  if (!row) return c.json({ error: "not_found" }, 404);
  return c.json((await buildStudentAssignments(db, c.get("user").id, [row], now))[0]);
});

const openAttempt = async (db: Db, assignmentId: string, studentId: string) =>
  (
    await db
      .select({ id: attempts.id })
      .from(attempts)
      .where(and(eq(attempts.assignmentId, assignmentId), eq(attempts.studentId, studentId), eq(attempts.status, "in_progress")))
      .limit(1)
  )[0];

meRoutes.post("/assignments/:id/attempts", async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  const id = c.req.param("id");
  if (!(await canAccessAssignment(db, id, studentId))) return c.json({ error: "not_found" }, 404);
  await finalizeExpired(db, { studentId, assignmentId: id }, now);
  const [asg] = await db.select().from(assignments).where(eq(assignments.id, id)).limit(1);
  if (!asg) return c.json({ error: "not_found" }, 404);
  const mode = asg.mode as StudentAssignment["mode"];

  const open = await openAttempt(db, id, studentId);
  if (open) return c.json({ attemptId: open.id, mode }, 200);
  if (asg.opensAt > now) return c.json({ error: "not_opened" }, 409);
  if (asg.dueAt && asg.dueAt <= now) return c.json({ error: "past_due" }, 409);
  const [{ n }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(attempts)
    .where(and(eq(attempts.assignmentId, id), eq(attempts.studentId, studentId)))) as [{ n: number }];
  if (asg.maxAttempts != null && n >= asg.maxAttempts) return c.json({ error: "max_attempts_reached" }, 409);

  const rand = c.get("rand");
  const [qs, groups, maxes] = await Promise.all([
    db.select({ number: questions.number, type: questions.type, groupId: questions.groupId }).from(questions).where(eq(questions.examId, asg.examId)),
    db.select({ id: questionGroups.id, key: questionGroups.key }).from(questionGroups).where(eq(questionGroups.examId, asg.examId)),
    examMaxScores(db, [asg.examId]),
  ]);
  const groupKey = new Map(groups.map((g) => [g.id, g.key]));
  const questionOrder = buildQuestionOrder(
    qs.map((q) => ({ number: q.number, groupKey: q.groupId ? (groupKey.get(q.groupId) ?? null) : null })),
    asg.shuffleQuestions,
    rand,
  );
  const choiceOrders = buildChoiceOrders(
    qs.filter((q) => q.type === "mcq").map((q) => q.number).sort((a, b) => a - b),
    asg.shuffleChoices,
    rand,
  );
  // Test: min(bắt đầu + thời lượng, hạn nộp). Ôn tập: đóng đúng hạn nộp (null nếu không có hạn).
  let deadlineAt: Date | null = asg.dueAt ?? null;
  if (mode === "test" && asg.durationMinutes != null) {
    const byDuration = new Date(now.getTime() + asg.durationMinutes * 60_000);
    deadlineAt = asg.dueAt && asg.dueAt < byDuration ? asg.dueAt : byDuration;
  }
  try {
    const [row] = await db
      .insert(attempts)
      .values({
        assignmentId: id,
        studentId,
        attemptNo: n + 1,
        status: "in_progress",
        startedAt: now,
        deadlineAt,
        questionOrder,
        choiceOrders,
        maxScore: maxes.get(asg.examId) ?? 0,
      })
      .returning({ id: attempts.id });
    return c.json({ attemptId: row!.id, mode }, 201);
  } catch (e) {
    // Hai request bắt đầu đồng thời: request thua trả attempt đang mở của request thắng.
    if (!isUniqueViolation(e)) throw e;
    const winner = await openAttempt(db, id, studentId);
    if (!winner) throw e;
    return c.json({ attemptId: winner.id, mode }, 200);
  }
});

meRoutes.get("/attempts", async (c) => {
  const db = c.get("db");
  await finalizeExpired(db, { studentId: c.get("user").id }, c.get("now")());
  const rows = await db
    .select({
      attemptId: attempts.id,
      examTitle: exams.title,
      mode: assignments.mode,
      score: attempts.score,
      maxScore: attempts.maxScore,
      submittedAt: attempts.submittedAt,
    })
    .from(attempts)
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .where(and(eq(attempts.studentId, c.get("user").id), eq(attempts.status, "submitted")))
    .orderBy(sql`${attempts.submittedAt} desc`, sql`${attempts.startedAt} desc`);
  const out: HistoryItem[] = rows.map((r) => ({
    attemptId: r.attemptId,
    examTitle: r.examTitle,
    mode: r.mode as HistoryItem["mode"],
    score: r.score ?? 0,
    maxScore: r.maxScore,
    submittedAt: (r.submittedAt ?? new Date(0)).toISOString(),
  }));
  return c.json(out);
});
