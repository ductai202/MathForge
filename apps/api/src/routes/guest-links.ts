import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { findExposure } from "../assignments/exposure";
import { finalizeExpired } from "../attempts/finalize";
import { assignments, exams, guestLinks, questions, teacherSettings } from "../db/schema";
import { inviteCode, publicCode } from "../guests/codes";
import { linkSummaries } from "../guests/links";
import { isObject, isUniqueViolation, isUuid, readJson, stripInvisible } from "../util";

export const guestLinkRoutes = new Hono<AppEnv>();
guestLinkRoutes.use("*", requireUser({ roles: ["teacher"] }));

const bad = { error: "invalid_body" } as const;
const ISO_RE = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/;
const DAY = 86_400_000;

guestLinkRoutes.post("/", async (c) => {
  const body = await readJson(c);
  if (!isObject(body)) return c.json(bad, 400);
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const now = c.get("now")();
  const rand = c.get("rand");

  if (typeof body.examId !== "string" || !isUuid(body.examId)) return c.json(bad, 400);
  if (typeof body.name !== "string") return c.json(bad, 400);
  const name = stripInvisible(body.name);
  if (name.length < 1 || name.length > 80) return c.json(bad, 400);
  if (body.kind !== "invite" && body.kind !== "public") return c.json(bad, 400);
  const kind = body.kind;
  if (typeof body.showAnswers !== "boolean") return c.json(bad, 400);
  if (typeof body.expiresAt !== "string" || !ISO_RE.test(body.expiresAt)) return c.json(bad, 400);
  const expiresAt = new Date(body.expiresAt);
  if (Number.isNaN(expiresAt.getTime())) return c.json(bad, 400);
  if (expiresAt.getTime() <= now.getTime() || expiresAt.getTime() > now.getTime() + 365 * DAY) return c.json(bad, 400);

  const [exam] = await db
    .select()
    .from(exams)
    .where(and(eq(exams.id, body.examId), eq(exams.createdBy, teacherId)))
    .limit(1);
  if (!exam) return c.json({ error: "not_found" }, 404);
  if (exam.status !== "published") return c.json({ error: "exam_not_published" }, 409);
  if (exam.durationMinutes == null) return c.json({ error: "exam_no_duration" }, 409);
  // Khách không có luồng chấm tay nên không làm được đề có câu tự luận.
  const [essay] = await db.select({ id: questions.id }).from(questions).where(and(eq(questions.examId, exam.id), eq(questions.type, "essay"))).limit(1);
  if (essay) return c.json({ error: "exam_has_essay" }, 409);

  if (body.force !== true) {
    const exposed = await findExposure(db, exam.id, now, "guest_link");
    if (exposed) return c.json({ error: "exam_answers_exposed", reason: exposed }, 409);
  }

  await finalizeExpired(db, { teacherId }, now);

  const [settings] = await db.select().from(teacherSettings).where(eq(teacherSettings.teacherId, teacherId)).limit(1);
  const shuffleQuestions = settings?.defaultShuffle ?? true;
  const shuffleChoices = settings?.defaultShuffleChoices ?? true;
  const showAnswers = body.showAnswers;

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = kind === "invite" ? inviteCode(rand) : publicCode(name, rand);
    try {
      const id = await db.transaction(async (tx) => {
        const [a] = await tx
          .insert(assignments)
          .values({
            examId: exam.id,
            teacherId,
            mode: "test",
            durationMinutes: exam.durationMinutes,
            opensAt: now,
            dueAt: null,
            maxAttempts: null,
            shuffleQuestions,
            shuffleChoices,
            reveal: showAnswers ? "after_submit" : "never",
            audience: "guests",
          })
          .returning({ id: assignments.id });
        const [l] = await tx
          .insert(guestLinks)
          .values({ teacherId, assignmentId: a!.id, name, code, kind, showAnswers, expiresAt, createdAt: now })
          .returning({ id: guestLinks.id });
        return l!.id;
      });
      const [summary] = await linkSummaries(db, teacherId, now, [id]);
      return c.json(summary, 201);
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  return c.json({ error: "code_collision" }, 500);
});

guestLinkRoutes.get("/", async (c) => {
  const teacherId = c.get("user").id;
  const now = c.get("now")();
  await finalizeExpired(c.get("db"), { teacherId }, now);
  return c.json(await linkSummaries(c.get("db"), teacherId, now));
});

guestLinkRoutes.post("/:id/lock", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
  const db = c.get("db");
  const teacherId = c.get("user").id;
  const [l] = await db
    .select({ id: guestLinks.id })
    .from(guestLinks)
    .where(and(eq(guestLinks.id, id), eq(guestLinks.teacherId, teacherId)))
    .limit(1);
  if (!l) return c.json({ error: "not_found" }, 404);
  await db
    .update(guestLinks)
    .set({ lockedAt: sql`coalesce(${guestLinks.lockedAt}, ${c.get("now")().toISOString()}::timestamptz)` })
    .where(eq(guestLinks.id, id));
  return c.body(null, 204);
});
