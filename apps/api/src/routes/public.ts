import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../auth/middleware";
import { findJoinableClass } from "../classes/access";
import { users } from "../db/schema";
import { siteZaloUrl } from "../settings/load";

export const publicRoutes = new Hono<AppEnv>();

publicRoutes.get("/classes/:code", async (c) => {
  const db = c.get("db");
  const r = await findJoinableClass(db, c.req.param("code"));
  if (!r.ok) return c.json({ error: r.error }, r.status);
  const [t] = await db
    .select({ name: users.displayName })
    .from(users)
    .where(eq(users.id, r.cls.teacherId))
    .limit(1);
  return c.json({ name: r.cls.name, teacherName: t?.name ?? "" });
});

publicRoutes.get("/config", async (c) => c.json({ zaloUrl: await siteZaloUrl(c.get("db"), c.get("config")) }));
