import { DEFAULT_TF_SCALE, gradeQuestion, type AnswerResponse } from "@ttc/core";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { finalizeAttempt, finalizeExpired, isExpired } from "../attempts/finalize";
import { buildResult } from "../attempts/result";
import { buildAttemptView, loadExamQuestions, toReveal } from "../attempts/view";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, exams, questions } from "../db/schema";
import { rowToQuestion } from "../exams/mapping";
import { isObject, isUuid, readJson } from "../util";

export const attemptRoutes = new Hono<AppEnv>();
const studentOnly = requireUser({ roles: ["student"] });
const studentOrTeacher = requireUser({ roles: ["student", "teacher"] });

const bad = { error: "invalid_body" } as const;
const MAX_BATCH = 200;
const MAX_TEXT = 200;

/** Attempt của chính học sinh này, hoặc undefined (người khác hay không tồn tại đều là 404). */
async function ownAttempt(db: Db, id: string, studentId: string) {
  if (!isUuid(id)) return undefined;
  const [a] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, id), eq(attempts.studentId, studentId)))
    .limit(1);
  return a;
}

/** Response hợp lệ theo loại câu (hoặc null = xoá câu trả lời). */
function validResponse(type: string, r: unknown): boolean {
  if (r === null) return true;
  if (!isObject(r)) return false;
  const keys = Object.keys(r);
  if (keys.length !== 1) return false;
  switch (type) {
    case "mcq":
      return keys[0] === "choice" && ["A", "B", "C", "D"].includes(r.choice as string);
    case "true_false":
      return (
        keys[0] === "tf" &&
        Array.isArray(r.tf) &&
        r.tf.length === 4 &&
        r.tf.every((v) => v === null || typeof v === "boolean")
      );
    case "short_answer":
      return keys[0] === "text" && typeof r.text === "string" && r.text.length <= MAX_TEXT;
    default:
      return false;
  }
}

/** So sánh hai response đã qua `validResponse` (khoá duy nhất nên JSON ổn định). */
const sameResponse = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

attemptRoutes.get("/:id", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  const a = await ownAttempt(db, c.req.param("id"), studentId);
  if (!a) return c.json({ error: "not_found" }, 404);
  return c.json(await buildAttemptView(db, a, now));
});

type Entry = { number: number; response?: unknown; flagged?: boolean };

attemptRoutes.put("/:id/answers", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  const a = await ownAttempt(db, c.req.param("id"), studentId);
  if (!a) return c.json({ error: "not_found" }, 404);

  const body = await readJson(c);
  const list = isObject(body) ? body.answers : undefined;
  if (!Array.isArray(list) || list.length > MAX_BATCH) return c.json(bad, 400);
  const qRows = await db
    .select({ number: questions.number, type: questions.type })
    .from(questions)
    .innerJoin(assignments, eq(assignments.examId, questions.examId))
    .where(eq(assignments.id, a.assignmentId));
  const typeOf = new Map(qRows.map((q) => [q.number, q.type]));

  // Gộp theo số câu: phần tử sau ghi đè phần tử trước, theo từng khoá.
  const merged = new Map<number, Entry>();
  for (const e of list) {
    if (!isObject(e) || typeof e.number !== "number" || !typeOf.has(e.number)) return c.json(bad, 400);
    const cur: Entry = merged.get(e.number) ?? { number: e.number };
    if ("response" in e) {
      if (!validResponse(typeOf.get(e.number)!, e.response)) return c.json(bad, 400);
      cur.response = e.response;
    }
    if ("flagged" in e) {
      if (typeof e.flagged !== "boolean") return c.json(bad, 400);
      cur.flagged = e.flagged;
    }
    merged.set(e.number, cur);
  }
  const entries = [...merged.values()].filter((e) => "response" in e || "flagged" in e);

  const outcome = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(attempts).where(eq(attempts.id, a.id)).for("update");
    if (!cur || cur.status !== "in_progress") return "closed" as const;
    if (isExpired(cur.deadlineAt, now)) return "expired" as const;
    if (!entries.length) return "ok" as const;

    const [asg] = await tx.select({ mode: assignments.mode }).from(assignments).where(eq(assignments.id, cur.assignmentId));
    if (asg!.mode === "practice") {
      const withResp = entries.filter((e) => "response" in e).map((e) => e.number);
      if (withResp.length) {
        const existing = await tx
          .select()
          .from(attemptAnswers)
          .where(and(eq(attemptAnswers.attemptId, cur.id), inArray(attemptAnswers.questionNumber, withResp)));
        const resp = new Map(entries.map((e) => [e.number, e.response]));
        for (const r of existing) {
          if (r.checkedAt && !sameResponse(r.response, resp.get(r.questionNumber))) return "already_checked" as const;
        }
      }
    }

    const both = entries.filter((e) => "response" in e && "flagged" in e);
    const respOnly = entries.filter((e) => "response" in e && !("flagged" in e));
    const flagOnly = entries.filter((e) => !("response" in e) && "flagged" in e);
    const values = (es: Entry[]) =>
      es.map((e) => ({
        attemptId: cur.id,
        questionNumber: e.number,
        response: (e.response ?? null) as never,
        flagged: e.flagged ?? false,
        updatedAt: now,
      }));
    const target = [attemptAnswers.attemptId, attemptAnswers.questionNumber];
    const upd = { updatedAt: sql`excluded.updated_at` };
    if (both.length) {
      await tx.insert(attemptAnswers).values(values(both)).onConflictDoUpdate({
        target,
        set: { ...upd, response: sql`excluded.response`, flagged: sql`excluded.flagged` },
      });
    }
    if (respOnly.length) {
      await tx.insert(attemptAnswers).values(values(respOnly)).onConflictDoUpdate({
        target,
        set: { ...upd, response: sql`excluded.response` },
      });
    }
    if (flagOnly.length) {
      await tx.insert(attemptAnswers).values(values(flagOnly)).onConflictDoUpdate({
        target,
        set: { ...upd, flagged: sql`excluded.flagged` },
      });
    }
    return "ok" as const;
  });

  if (outcome === "expired") await finalizeAttempt(db, a.id, now, true);
  if (outcome === "closed" || outcome === "expired") return c.json({ error: "attempt_closed", attemptId: a.id }, 409);
  if (outcome === "already_checked") return c.json({ error: "already_checked" }, 409);
  return c.json({ savedAt: now.toISOString(), serverNow: now.toISOString() });
});

attemptRoutes.post("/:id/submit", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const a = await ownAttempt(db, c.req.param("id"), c.get("user").id);
  if (!a) return c.json({ error: "not_found" }, 404);
  if (a.status === "in_progress") await finalizeAttempt(db, a.id, now, isExpired(a.deadlineAt, now));
  const [done] = await db.select().from(attempts).where(eq(attempts.id, a.id));
  return c.json({
    attemptId: done!.id,
    status: "submitted" as const,
    score: done!.score ?? 0,
    maxScore: done!.maxScore,
    autoSubmitted: done!.autoSubmitted,
  });
});

attemptRoutes.post("/:id/check", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  const a = await ownAttempt(db, c.req.param("id"), studentId);
  if (!a) return c.json({ error: "not_found" }, 404);
  const [asg] = await db
    .select({ mode: assignments.mode, examId: assignments.examId, tfScale: exams.tfScale })
    .from(assignments)
    .innerJoin(exams, eq(exams.id, assignments.examId))
    .where(eq(assignments.id, a.assignmentId))
    .limit(1);
  if (asg!.mode !== "practice") return c.json({ error: "not_practice" }, 400);

  const body = await readJson(c);
  if (!isObject(body) || typeof body.number !== "number") return c.json(bad, 400);
  const { questions: qs, groupKeys } = await loadExamQuestions(db, asg!.examId);
  const q = qs.find((x) => x.number === body.number);
  if (!q) return c.json(bad, 400);
  if (body.response === null || !validResponse(q.type, body.response)) return c.json(bad, 400);
  const response = body.response as AnswerResponse;
  const tfScale = (asg!.tfScale as [number, number, number, number] | null) ?? DEFAULT_TF_SCALE;
  const g = gradeQuestion(rowToQuestion(q, q.groupId ? (groupKeys.get(q.groupId) ?? null) : null), response, tfScale);

  const outcome = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(attempts).where(eq(attempts.id, a.id)).for("update");
    if (!cur || cur.status !== "in_progress") return "closed" as const;
    if (isExpired(cur.deadlineAt, now)) return "expired" as const;
    const [ex] = await tx
      .select()
      .from(attemptAnswers)
      .where(and(eq(attemptAnswers.attemptId, cur.id), eq(attemptAnswers.questionNumber, q.number)));
    if (ex?.checkedAt) return "already_checked" as const;
    await tx
      .insert(attemptAnswers)
      .values({ attemptId: cur.id, questionNumber: q.number, response: response as never, checkedAt: now, correct: g.correct, points: g.points, updatedAt: now })
      .onConflictDoUpdate({
        target: [attemptAnswers.attemptId, attemptAnswers.questionNumber],
        set: { response: sql`excluded.response`, checkedAt: sql`excluded.checked_at`, correct: sql`excluded.correct`, points: sql`excluded.points`, updatedAt: sql`excluded.updated_at` },
      });
    return "ok" as const;
  });
  if (outcome === "expired") await finalizeAttempt(db, a.id, now, true);
  if (outcome === "closed" || outcome === "expired") return c.json({ error: "attempt_closed", attemptId: a.id }, 409);
  if (outcome === "already_checked") return c.json({ error: "already_checked" }, 409);
  return c.json(toReveal(q, g.correct, g.points));
});

attemptRoutes.get("/:id/result", studentOrTeacher, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const user = c.get("user");
  const id = c.req.param("id");
  if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
  if (user.role === "student") await finalizeExpired(db, { studentId: user.id }, now);
  else {
    const [r] = await db.select({ aid: attempts.assignmentId }).from(attempts).where(eq(attempts.id, id)).limit(1);
    if (r) await finalizeExpired(db, { assignmentId: r.aid }, now);
  }
  try {
    const res = await buildResult(db, id, { role: user.role as "teacher" | "student", id: user.id }, now);
    if (!res) return c.json({ error: "not_found" }, 404);
    return c.json(res);
  } catch (e) {
    if (e instanceof Error && e.message === "not_submitted") return c.json({ error: "not_submitted" }, 409);
    throw e;
  }
});
