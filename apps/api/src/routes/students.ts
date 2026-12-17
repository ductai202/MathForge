import { and, asc, eq, ilike, inArray, or } from "drizzle-orm";
import { Hono } from "hono";
import { hashPassword } from "../auth/password";
import { requireUser, type AppEnv } from "../auth/middleware";
import { generateTempPassword } from "../auth/passwords-temp";
import { teacherOwnsStudent } from "../classes/access";
import { classMembers, classes, sessions, users } from "../db/schema";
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
