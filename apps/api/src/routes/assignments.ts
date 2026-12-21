import { type ScoreRow, type ScoresView } from "@ttc/core";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { summarize, targetedStudents } from "../assignments/access";
import { findExposure } from "../assignments/exposure";
import { finalizeAssignmentExpired, finalizeExpired } from "../attempts/finalize";
import { studentAudience } from "../attempts/ops";
import { loadQuestionStats } from "../stats/queries";
import { ownsClass, teacherOwnsStudent } from "../classes/access";
import type { Db } from "../db/client";
import { assignmentTargets, assignments, attemptAnswers, attempts, exams, questions, users } from "../db/schema";
import { parseSheetFormat, sheetResponse } from "../export/respond";
import { questionSheet, scoresSheet, ymdVn } from "../export/sheets";
import { saveWakeSchedule } from "../cron";
import { inDateRange, isObject, isUuid, readJson } from "../util";

export const assignmentRoutes = new Hono<AppEnv>();
assignmentRoutes.use("*", requireUser({ roles: ["teacher"] }));

/** Làm mới lịch đánh thức DB ở R2; lỗi chỉ ghi log, không làm hỏng request. */
async function refreshWake(c: Context<AppEnv>): Promise<void> {
  try {
    await saveWakeSchedule(c.get("db"), c.get("blobs"), c.get("now")());
  } catch (e) {
    console.error("wake schedule refresh failed", e);
  }
}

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
        studentAudience,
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
  return Number.isNaN(d.getTime()) || !inDateRange(d) ? undefined : d;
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

  // Cùng một đề không được phát qua kênh khác làm lộ đáp án / đề (link khách, luyện tập, bài kiểm tra) trừ khi `force: true`.
  if (body.force !== true) {
    const exposed = await findExposure(db, exam.id, now, mode);
    if (exposed) return c.json({ error: "exam_answers_exposed", reason: exposed }, 409);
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
  await refreshWake(c);
  return c.json((await summarize(db, [row]))[0], 201);
});

assignmentRoutes.get("/", async (c) => {
  const db = c.get("db");
  const classId = c.req.query("classId");
  if (classId && !(isUuid(classId) && (await ownsClass(db, c.get("user").id, classId)))) {
    return c.json({ error: "not_found" }, 404);
  }
  await finalizeExpired(db, { teacherId: c.get("user").id }, c.get("now")());
  return c.json(await listAssignments(db, c.get("user").id, classId));
});

/** Assignment của học sinh thuộc giáo viên này (assignment ẩn của link khách coi như không tồn tại). */
async function owned(db: Db, teacherId: string, id: string) {
  if (!isUuid(id)) return null;
  const [a] = await db
    .select()
    .from(assignments)
    .where(and(eq(assignments.id, id), eq(assignments.teacherId, teacherId), studentAudience))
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
  // Mở lại / kéo dài hạn của bài kiểm tra: cùng luật lộ đáp án như lúc tạo.
  const extends_ = a.mode === "test" && (dueAt === null ? a.dueAt !== null : a.dueAt !== null && dueAt > a.dueAt);
  if (extends_ && body.force !== true) {
    const exposed = await findExposure(db, a.examId, c.get("now")(), "test");
    if (exposed) return c.json({ error: "exam_answers_exposed", reason: exposed }, 409);
  }
  const [row] = await db.update(assignments).set({ opensAt, dueAt, reveal }).where(eq(assignments.id, a.id)).returning();
  await refreshWake(c);
  return c.json((await summarize(db, [row!]))[0]);
});

assignmentRoutes.delete("/:id", async (c) => {
  const db = c.get("db");
  const a = await owned(db, c.get("user").id, c.req.param("id"));
  if (!a) return c.json({ error: "not_found" }, 404);
  const [has] = await db.select({ id: attempts.id }).from(attempts).where(eq(attempts.assignmentId, a.id)).limit(1);
  if (has) return c.json({ error: "has_attempts" }, 409);
  await db.delete(assignments).where(eq(assignments.id, a.id));
  await refreshWake(c);
  return c.body(null, 204);
});

assignmentRoutes.get("/:id/question-stats", async (c) => {
  const db = c.get("db");
  const a = await owned(db, c.get("user").id, c.req.param("id"));
  if (!a) return c.json({ error: "not_found" }, 404);
  await finalizeAssignmentExpired(db, a.id, c.get("now")());
  c.header("Cache-Control", "no-store");
  return c.json(await loadQuestionStats(db, a));
});

type AssignmentRow = typeof assignments.$inferSelect;

/**
 * Bảng điểm của một bài giao (đã kiểm quyền): chốt bài quá hạn rồi mỗi học sinh được giao một dòng,
 * bài nộp điểm cao nhất, sắp điểm giảm dần, chưa làm xếp cuối.
 */
export async function buildScoresView(db: Db, a: AssignmentRow, now: Date): Promise<ScoresView> {
  await finalizeAssignmentExpired(db, a.id, now);
  const targeted = [...((await targetedStudents(db, [a.id])).get(a.id) ?? [])];
  const [people, best, awaiting, [summary]] = await Promise.all([
    targeted.length
      ? db
          .select({ id: users.id, name: users.displayName, username: users.username })
          .from(users)
          .where(inArray(users.id, targeted))
      : Promise.resolve([]),
    // Mỗi học sinh một dòng: bài nộp điểm cao nhất, bằng điểm thì bài nộp sớm hơn.
    db
      .selectDistinctOn([attempts.studentId], {
        studentId: attempts.studentId,
        id: attempts.id,
        score: attempts.score,
        startedAt: attempts.startedAt,
        submittedAt: attempts.submittedAt,
        autoSubmitted: attempts.autoSubmitted,
      })
      .from(attempts)
      .where(and(eq(attempts.assignmentId, a.id), eq(attempts.status, "submitted")))
      .orderBy(attempts.studentId, desc(attempts.score), attempts.submittedAt),
    // Bài đã nộp nhưng còn câu tự luận chờ chấm (mới nhất của mỗi học sinh): chưa có điểm, chưa tính vào thống kê.
    db
      .selectDistinctOn([attempts.studentId], {
        studentId: attempts.studentId,
        id: attempts.id,
        startedAt: attempts.startedAt,
        submittedAt: attempts.submittedAt,
        autoSubmitted: attempts.autoSubmitted,
      })
      .from(attempts)
      .where(and(eq(attempts.assignmentId, a.id), eq(attempts.status, "awaiting_review")))
      .orderBy(attempts.studentId, desc(attempts.submittedAt)),
    summarize(db, [a]),
  ]);
  const bestOf = new Map(best.map((b) => [b.studentId, b]));
  const awaitingOf = new Map(awaiting.map((b) => [b.studentId, b]));
  const rows: ScoreRow[] = people.map((p) => {
    const b = bestOf.get(p.id);
    const w = b ? undefined : awaitingOf.get(p.id);
    const shown = b ?? w;
    return {
      studentId: p.id,
      name: p.name,
      username: p.username,
      attemptId: shown?.id ?? null,
      score: b ? Number(b.score ?? 0) : null,
      durationMinutes: shown?.submittedAt ? Math.round((shown.submittedAt.getTime() - shown.startedAt.getTime()) / 60000) : null,
      submittedAt: shown?.submittedAt ? shown.submittedAt.toISOString() : null,
      autoSubmitted: shown?.autoSubmitted ?? false,
      pendingReview: w !== undefined,
    };
  });
  rows.sort(
    (x, y) =>
      (x.score == null ? 1 : 0) - (y.score == null ? 1 : 0) ||
      (y.score ?? 0) - (x.score ?? 0) ||
      x.name.localeCompare(y.name, "vi") ||
      x.username.localeCompare(y.username),
  );
  const done = rows.filter((r) => r.score != null);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
  const avgScore = avg(done.map((r) => r.score!));
  const avgDur = avg(done.map((r) => r.durationMinutes!));
  const view: ScoresView = {
    assignment: summary!,
    stats: {
      submitted: done.length,
      awaitingReview: rows.filter((r) => r.pendingReview).length,
      targeted: rows.length,
      avgScore: avgScore == null ? null : Math.round(avgScore * 100) / 100,
      topScore: done.length ? done[0]!.score : null,
      avgDurationMinutes: avgDur == null ? null : Math.round(avgDur * 10) / 10,
    },
    rows,
  };
  return view;
}

assignmentRoutes.get("/:id/scores", async (c) => {
  const db = c.get("db");
  const a = await owned(db, c.get("user").id, c.req.param("id"));
  if (!a) return c.json({ error: "not_found" }, 404);
  return c.json(await buildScoresView(db, a, c.get("now")()));
});

assignmentRoutes.get("/:id/export", async (c) => {
  const db = c.get("db");
  const a = await owned(db, c.get("user").id, c.req.param("id"));
  if (!a) return c.json({ error: "not_found" }, 404);
  const format = parseSheetFormat(c.req.query("format"));
  if (!format) return c.json({ error: "invalid_query" }, 400);
  const now = c.get("now")();
  // buildScoresView chốt bài quá hạn trước mọi truy vấn còn lại.
  const view = await buildScoresView(db, a, now);
  const attemptIds = view.rows.flatMap((r) => (r.attemptId ? [r.attemptId] : []));
  const [qstats, qnums, answerRows, [exam]] = await Promise.all([
    format === "xlsx" ? loadQuestionStats(db, a) : Promise.resolve(null),
    db.select({ number: questions.number }).from(questions).where(eq(questions.examId, a.examId)).orderBy(questions.number),
    attemptIds.length
      ? db
          .select({
            attemptId: attemptAnswers.attemptId,
            number: attemptAnswers.questionNumber,
            points: attemptAnswers.points,
            // Không tải jsonb `response` (300 bài x 60 câu): tính cờ "bỏ trống" trong SQL, cùng luật với isBlank() của core.
            blank: sql<boolean>`(case
              when ${attemptAnswers.response} is null or jsonb_typeof(${attemptAnswers.response}) <> 'object' then true
              when jsonb_exists(${attemptAnswers.response}, 'choice') then coalesce(${attemptAnswers.response}->>'choice', '') = ''
              when jsonb_exists(${attemptAnswers.response}, 'tf') then (
                jsonb_typeof(${attemptAnswers.response}->'tf') <> 'array'
                or not exists (
                  select 1 from jsonb_array_elements(${attemptAnswers.response}->'tf') e where jsonb_typeof(e) <> 'null'))
              when jsonb_exists(${attemptAnswers.response}, 'essay') then (
                jsonb_typeof(${attemptAnswers.response}->'essay') <> 'string'
                or (btrim(${attemptAnswers.response}->>'essay', E' \t\r\n') = '' and ${attemptAnswers.points} is null))
              when jsonb_exists(${attemptAnswers.response}, 'text') then (
                jsonb_typeof(${attemptAnswers.response}->'text') <> 'string'
                or btrim(${attemptAnswers.response}->>'text', E' \t\r\n') = '')
              else true end)`.as("blank"),
          })
          .from(attemptAnswers)
          .where(inArray(attemptAnswers.attemptId, attemptIds))
      : Promise.resolve([]),
    db.select({ code: exams.code }).from(exams).where(eq(exams.id, a.examId)).limit(1),
  ]);
  const perQuestion = new Map<string, Map<number, number | null>>();
  for (const r of answerRows) {
    let m = perQuestion.get(r.attemptId);
    if (!m) perQuestion.set(r.attemptId, (m = new Map()));
    m.set(r.number, r.blank ? null : Number(r.points ?? 0));
  }
  const sheets = [scoresSheet(view, perQuestion, qnums.map((q) => q.number))];
  if (qstats) sheets.push(questionSheet(qstats));
  return sheetResponse(format, `bang-diem-${exam?.code ?? "de"}-${ymdVn(now)}`, sheets);
});
