import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { summarize } from "../assignments/access";
import { ownsClass, teacherOwnsStudent } from "../classes/access";
import type { Db } from "../db/client";
import { assignmentTargets, assignments, attempts, exams } from "../db/schema";
import { isObject, isUuid, readJson } from "../util";

export const assignmentRoutes = new Hono<AppEnv>();
assignmentRoutes.use("*", requireUser({ roles: ["teacher"] }));

const REVEALS = ["after_submit", "after_due", "never"] as const;
type RevealT = (typeof REVEALS)[number];
const bad = { error: "invalid_body" } as const;

/** Danh sách assignment của giáo viên (mới nhất trước), có thể lọc theo lớp. */
export async function listAssignments(db: Db, teacherId: string, classId?: string) {
  const rows = await db
    .select()
    .from(assignments)
    .where(
      and(
        eq(assignments.teacherId, teacherId),
        classId
          ? sql`${assignments.id} in (select assignment_id from ${assignmentTargets} where class_id = ${classId})`
          : undefined,
      ),
    )
    .orderBy(desc(assignments.createdAt), desc(assignments.id));
  return summarize(db, rows);
}

function parseDate(v: unknown): Date | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const uuidList = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === "string") ? [...new Set(v as string[])] : null;

assignmentRoutes.post("/", async (c) => {
  const body = await readJson(c);
  if (!isObject(body)) return c.json(bad, 400);
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const now = c.get("now")();

  if (typeof body.examId !== "string" || !isUuid(body.examId)) return c.json(bad, 400);
  if (body.mode !== "test" && body.mode !== "practice") return c.json(bad, 400);
  const mode = body.mode;
  const t = body.targets;
  if (!isObject(t)) return c.json({ error: "invalid_target" }, 400);
  const classIds = uuidList(t.classIds ?? []);
  const studentIds = uuidList(t.studentIds ?? []);
  if (!classIds || !studentIds) return c.json({ error: "invalid_target" }, 400);

  let duration: number | null = null;
  if (body.durationMinutes !== undefined && body.durationMinutes !== null) {
    const d = body.durationMinutes;
    if (typeof d !== "number" || !Number.isInteger(d) || d < 1 || d > 1000) return c.json(bad, 400);
    duration = d;
  }
  const opensAt = body.opensAt === undefined ? now : parseDate(body.opensAt);
  const dueAt = body.dueAt === undefined ? null : parseDate(body.dueAt);
  if (!opensAt || dueAt === undefined) return c.json(bad, 400);
  if (dueAt && dueAt <= opensAt) return c.json(bad, 400);
  const reveal = body.reveal === undefined ? "after_submit" : body.reveal;
  if (!(REVEALS as readonly unknown[]).includes(reveal)) return c.json(bad, 400);
  if (reveal === "after_due" && !dueAt) return c.json(bad, 400);
  const ma = body.maxAttempts === undefined ? null : body.maxAttempts;
  if (ma !== null && (typeof ma !== "number" || !Number.isInteger(ma) || ma < 1 || ma > 20)) return c.json(bad, 400);
  for (const k of ["shuffleQuestions", "shuffleChoices"] as const) {
    if (body[k] !== undefined && typeof body[k] !== "boolean") return c.json(bad, 400);
  }

  const [exam] = await db.select().from(exams).where(eq(exams.id, body.examId)).limit(1);
  if (!exam) return c.json({ error: "not_found" }, 404);
  if (exam.status !== "published") return c.json({ error: "exam_not_published" }, 409);

  if (classIds.length + studentIds.length === 0) return c.json({ error: "invalid_target" }, 400);
  for (const id of classIds) if (!isUuid(id) || !(await ownsClass(db, teacherId, id))) return c.json({ error: "invalid_target" }, 400);
  for (const id of studentIds) {
    if (!isUuid(id) || !(await teacherOwnsStudent(db, teacherId, id))) return c.json({ error: "invalid_target" }, 400);
  }

  let finalDuration: number | null = null;
  if (mode === "test") {
    finalDuration = duration ?? exam.durationMinutes;
    if (finalDuration == null) return c.json(bad, 400);
  }

  const row = await db.transaction(async (tx) => {
    const [a] = await tx
      .insert(assignments)
      .values({
        examId: exam.id,
        teacherId,
        mode,
        durationMinutes: finalDuration,
        opensAt,
        dueAt,
        maxAttempts: ma,
        shuffleQuestions: (body.shuffleQuestions as boolean | undefined) ?? false,
        shuffleChoices: (body.shuffleChoices as boolean | undefined) ?? false,
        reveal: reveal as RevealT,
        createdAt: now,
      })
      .returning();
    await tx.insert(assignmentTargets).values([
      ...classIds.map((classId) => ({ assignmentId: a!.id, classId })),
      ...studentIds.map((studentId) => ({ assignmentId: a!.id, studentId })),
    ]);
    return a!;
  });
  return c.json((await summarize(db, [row]))[0], 201);
});

assignmentRoutes.get("/", async (c) => {
  const db = c.get("db");
  const classId = c.req.query("classId");
  if (classId && !(isUuid(classId) && (await ownsClass(db, c.get("user").id, classId)))) {
    return c.json({ error: "not_found" }, 404);
  }
  return c.json(await listAssignments(db, c.get("user").id, classId));
});

async function owned(db: Db, teacherId: string, id: string) {
  if (!isUuid(id)) return null;
  const [a] = await db
    .select()
    .from(assignments)
    .where(and(eq(assignments.id, id), eq(assignments.teacherId, teacherId)))
    .limit(1);
  return a ?? null;
}

assignmentRoutes.patch("/:id", async (c) => {
  const db = c.get("db");
  const a = await owned(db, c.get("user").id, c.req.param("id"));
  if (!a) return c.json({ error: "not_found" }, 404);
  const body = await readJson(c);
  if (!isObject(body)) return c.json(bad, 400);
  let opensAt = a.opensAt;
  let dueAt = a.dueAt;
  let reveal = a.reveal as RevealT;
  if ("opensAt" in body) {
    const d = parseDate(body.opensAt);
    if (!d) return c.json(bad, 400);
    opensAt = d;
  }
  if ("dueAt" in body) {
    const d = parseDate(body.dueAt);
    if (d === undefined) return c.json(bad, 400);
    dueAt = d;
  }
  if ("reveal" in body) {
    if (!(REVEALS as readonly unknown[]).includes(body.reveal)) return c.json(bad, 400);
    reveal = body.reveal as RevealT;
  }
  if (dueAt && dueAt <= opensAt) return c.json(bad, 400);
  if (reveal === "after_due" && !dueAt) return c.json(bad, 400);
  const [row] = await db.update(assignments).set({ opensAt, dueAt, reveal }).where(eq(assignments.id, a.id)).returning();
  return c.json((await summarize(db, [row!]))[0]);
});

assignmentRoutes.delete("/:id", async (c) => {
  const db = c.get("db");
  const a = await owned(db, c.get("user").id, c.req.param("id"));
  if (!a) return c.json({ error: "not_found" }, 404);
  const [has] = await db.select({ id: attempts.id }).from(attempts).where(eq(attempts.assignmentId, a.id)).limit(1);
  if (has) return c.json({ error: "has_attempts" }, 409);
  await db.delete(assignments).where(eq(assignments.id, a.id));
  return c.body(null, 204);
});
