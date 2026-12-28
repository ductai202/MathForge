import { DEFAULT_TF_SCALE, gradeQuestion, type AnswerResponse } from "@ttc/core";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { finalizeAssignmentExpired, finalizeAttempt, finalizeExpired, isExpired } from "../attempts/finalize";
import { visibleItemsWhere } from "../catalog/access";
import { saveAnswers, submitAttempt, validResponse } from "../attempts/ops";
import { buildResult } from "../attempts/result";
import { buildAttemptView, loadExamQuestions, toReveal } from "../attempts/view";
import type { Db } from "../db/client";
import { assignments, attemptAnswers, attempts, essayImages, exams } from "../db/schema";
import { essayImageUrl, receiveEssayImage } from "../essays/images";
import { rowToQuestion } from "../exams/mapping";
import { isObject, isUuid, readJson } from "../util";

export const attemptRoutes = new Hono<AppEnv>();
const studentOnly = requireUser({ roles: ["student"] });
const studentOrTeacher = requireUser({ roles: ["student", "teacher"] });

const bad = { error: "invalid_body" } as const;

/** Attempt của chính học sinh này, hoặc undefined (người khác hay không tồn tại đều là 404). */
async function ownAttempt(db: Db, id: string, studentId: string) {
  if (!isUuid(id)) return undefined;
  const [a] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, id), eq(attempts.studentId, studentId)))
    .limit(1);
  if (!a || a.status !== "in_progress") return a;
  // Lượt đang làm trong thư viện chỉ tiếp tục được khi em còn thấy mục chứa đề (bài đã nộp thì vẫn xem lại được).
  const [lib] = await db
    .select({
      visible: sql<boolean>`exists (select 1 from catalog_items where catalog_items.assignment_id = ${a.assignmentId} and ${visibleItemsWhere(studentId)})`,
    })
    .from(assignments)
    .where(and(eq(assignments.id, a.assignmentId), eq(assignments.audience, "library")))
    .limit(1);
  return lib && !lib.visible ? undefined : a;
}

attemptRoutes.get("/:id", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  const a = await ownAttempt(db, c.req.param("id"), studentId);
  if (!a) return c.json({ error: "not_found" }, 404);
  return c.json(await buildAttemptView(db, a, now));
});

attemptRoutes.put("/:id/answers", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  const a = await ownAttempt(db, c.req.param("id"), studentId);
  if (!a) return c.json({ error: "not_found" }, 404);

  const r = await saveAnswers(db, a, await readJson(c), now);
  if ("ok" in r) return c.json({ savedAt: r.savedAt, serverNow: now.toISOString() });
  if (r.error === "invalid_body") return c.json(bad, 400);
  if (r.error === "attempt_closed") return c.json({ error: "attempt_closed", attemptId: a.id }, 409);
  return c.json({ error: "already_checked" }, 409);
});

attemptRoutes.post("/:id/submit", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const a = await ownAttempt(db, c.req.param("id"), c.get("user").id);
  if (!a) return c.json({ error: "not_found" }, 404);
  return c.json(await submitAttempt(db, a, now));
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
  const { questions: qs, groupKeys } = await loadExamQuestions(db, asg!.examId, a.examRevision);
  const q = qs.find((x) => x.number === body.number);
  if (!q) return c.json(bad, 400);
  if (q.type === "essay") return c.json({ error: "not_checkable" }, 400);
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

attemptRoutes.put("/:id/essay-images", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  const a = await ownAttempt(db, c.req.param("id"), studentId);
  if (!a) return c.json({ error: "not_found" }, 404);
  const r = await receiveEssayImage(c, a, c.req.query("number"), now);
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ id: r.id, url: essayImageUrl(r.id), position: r.position }, 201);
});

attemptRoutes.delete("/:id/essay-images/:imageId", studentOnly, async (c) => {
  const db = c.get("db");
  const now = c.get("now")();
  const studentId = c.get("user").id;
  await finalizeExpired(db, { studentId }, now);
  const a = await ownAttempt(db, c.req.param("id"), studentId);
  const imageId = c.req.param("imageId");
  if (!a || !isUuid(imageId)) return c.json({ error: "not_found" }, 404);
  // Khoá dòng attempt như lúc tải lên: nộp bài song song không thể chen vào giữa kiểm trạng thái và xoá.
  const out = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(attempts).where(eq(attempts.id, a.id)).for("update");
    if (!cur) return { status: 404 as const };
    const [row] = await tx.select().from(essayImages).where(and(eq(essayImages.id, imageId), eq(essayImages.attemptId, a.id))).limit(1);
    if (!row) return { status: 404 as const };
    if (cur.status !== "in_progress") return { status: 409 as const };
    await tx.delete(essayImages).where(eq(essayImages.id, row.id));
    return { status: 204 as const, key: row.r2Key, id: row.id };
  });
  if (out.status === 404) return c.json({ error: "not_found" }, 404);
  if (out.status === 409) return c.json({ error: "attempt_closed", attemptId: a.id }, 409);
  await c.get("blobs").delete(out.key).catch((e) => console.warn("essay_image_blob_delete_failed", out.id, e));
  return c.body(null, 204);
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
    if (r) await finalizeAssignmentExpired(db, r.aid, now);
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
