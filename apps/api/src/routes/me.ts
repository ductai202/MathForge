import { TRACK_LABELS, type HistoryItem, type StudentAssignment, type Track } from "@ttc/core";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { canAccessAssignment } from "../assignments/access";
import { buildStudentAssignments, visibleToStudent } from "../assignments/student-view";
import { finalizeExpired } from "../attempts/finalize";
import { createAttempt, studentAudience } from "../attempts/ops";
import { findJoinableClass } from "../classes/access";
import { toHistoryItem } from "../stats/history";
import { studentDocumentsWhere } from "../documents/access";
import { docColumns, toStudentDocument } from "../documents/view";
import { loadStudentStats } from "../stats/queries";
import { loadSettings } from "../settings/load";
import type { Db } from "../db/client";
import { assignments, attempts, catalogItems, catalogNodes, classMembers, classes, documentClasses, documents, exams, users } from "../db/schema";
import { isObject, isUniqueViolation, isUuid, readJson } from "../util";
import { libraryRoutes } from "./library";

export const meRoutes = new Hono<AppEnv>();
meRoutes.use("*", requireUser({ roles: ["student"] }));

meRoutes.route("/library", libraryRoutes);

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
  const status = (await loadSettings(db, r.cls.teacherId, c.get("config"))).defaults.autoApprove ? "active" : "pending";
  const decidedAt = status === "active" ? now : null;
  if (m) {
    await db
      .update(classMembers)
      .set({ status, requestedAt: now, decidedAt })
      .where(and(eq(classMembers.classId, r.cls.id), eq(classMembers.userId, userId)));
  } else {
    await db
      .insert(classMembers)
      .values({ classId: r.cls.id, userId, status, requestedAt: now, decidedAt })
      .onConflictDoNothing();
  }
  return c.json({ status }, 201);
});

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
  return c.json(out.map(({ description: _d, reveal: _r, shuffleQuestions: _sq, shuffleChoices: _sc, hasEssay: _he, ...a }) => a));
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
  const [asg] = await db.select().from(assignments).where(and(eq(assignments.id, id), studentAudience)).limit(1);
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

  try {
    const attemptId = await createAttempt(db, asg, { studentId }, n + 1, now, c.get("rand"));
    return c.json({ attemptId, mode }, 201);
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
      assignmentId: attempts.assignmentId,
      examId: assignments.examId,
      examTitle: exams.title,
      examCode: exams.code,
      mode: assignments.mode,
      audience: assignments.audience,
      score: attempts.score,
      maxScore: attempts.maxScore,
      submittedAt: attempts.submittedAt,
      startedAt: attempts.startedAt,
      scale: exams.scale,
      status: attempts.status,
      hasEssay: sql<boolean>`exists (select 1 from questions q where q.exam_id = ${assignments.examId} and q.type = 'essay')`,
    })
    .from(attempts)
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .where(and(eq(attempts.studentId, c.get("user").id), inArray(attempts.status, ["submitted", "awaiting_review"])))
    .orderBy(sql`${attempts.submittedAt} desc`, sql`${attempts.startedAt} desc`);

  // Ghép đường dẫn thư viện (nếu đề nằm trong cây danh mục) để học sinh phân biệt đề cùng tên.
  const byAssignment = new Map<string, string>();
  const byExam = new Map<string, string>();
  if (rows.length) {
    const asgIds = [...new Set(rows.map((r) => r.assignmentId))];
    const examIds = [...new Set(rows.map((r) => r.examId))];
    const links = await db
      .select({
        assignmentId: catalogItems.assignmentId,
        examId: catalogItems.examId,
        nodeId: catalogItems.nodeId,
        track: catalogNodes.track,
        teacherId: catalogNodes.teacherId,
      })
      .from(catalogItems)
      .innerJoin(catalogNodes, eq(catalogNodes.id, catalogItems.nodeId))
      .where(or(inArray(catalogItems.assignmentId, asgIds), inArray(catalogItems.examId, examIds)));
    if (links.length) {
      const teacherIds = [...new Set(links.map((l) => l.teacherId))];
      const nodes = await db
        .select({ id: catalogNodes.id, parentId: catalogNodes.parentId, title: catalogNodes.title, track: catalogNodes.track })
        .from(catalogNodes)
        .where(inArray(catalogNodes.teacherId, teacherIds));
      const nodeMap = new Map(nodes.map((n) => [n.id, n]));
      const buildPath = (nodeId: string, track: string): string => {
        const parts: string[] = [];
        let cur = nodeMap.get(nodeId);
        let guard = 0;
        while (cur && guard++ < 12) {
          parts.unshift(cur.title);
          cur = cur.parentId ? nodeMap.get(cur.parentId) : undefined;
        }
        const label = TRACK_LABELS[track as Track] ?? track;
        return parts.length ? `${label} › ${parts.join(" › ")}` : label;
      };
      for (const l of links) {
        const p = buildPath(l.nodeId, l.track);
        if (l.assignmentId && !byAssignment.has(l.assignmentId)) byAssignment.set(l.assignmentId, p);
        if (l.examId && !byExam.has(l.examId)) byExam.set(l.examId, p);
      }
    }
  }

  const out = rows.map((r) =>
    toHistoryItem({
      ...r,
      audience: r.audience as HistoryItem["audience"],
      catalogPath: byAssignment.get(r.assignmentId) ?? byExam.get(r.examId) ?? null,
    }),
  );
  return c.json(out);
});

meRoutes.get("/stats", async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  c.header("Cache-Control", "no-store");
  return c.json(await loadStudentStats(db, studentId, now));
});

export const STUDENT_DOCUMENTS_LIMIT = 200;

meRoutes.get("/documents", async (c) => {
  const studentId = c.get("user").id;
  const rows = await c
    .get("db")
    .select({
      ...docColumns,
      className: sql<string | null>`(
        select c.name from ${documentClasses} dc
        join ${classMembers} cm on cm.class_id = dc.class_id
        join ${classes} c on c.id = dc.class_id
        where dc.document_id = documents.id and cm.user_id = ${studentId} and cm.status = 'active'
        order by c.name asc, c.id asc
        limit 1
      )`,
    })
    .from(documents)
    .where(studentDocumentsWhere(studentId))
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(STUDENT_DOCUMENTS_LIMIT);
  c.header("Cache-Control", "private, no-store");
  return c.json(rows.map(toStudentDocument));
});
