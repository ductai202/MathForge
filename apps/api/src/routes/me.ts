import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { findJoinableClass } from "../classes/access";
import { classMembers, classes, users } from "../db/schema";
import { isObject, readJson } from "../util";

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
