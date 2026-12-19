import { and, desc, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { randomToken, sha256Hex } from "../auth/tokens";
import { apiKeys } from "../db/schema";
import { isObject, isUuid, readJson, stripInvisible } from "../util";

export const apiKeyRoutes = new Hono<AppEnv>();

// Chỉ giáo viên và chỉ qua phiên đăng nhập: khoá API không tự tạo/thu hồi khoá.
apiKeyRoutes.use("*", requireUser({ roles: ["teacher"] }));

apiKeyRoutes.post("/", async (c) => {
  const body = await readJson(c);
  const name = isObject(body) && typeof body.name === "string" ? stripInvisible(body.name) : "";
  if (!name || name.length > 100) return c.json({ error: "invalid_body" }, 400);
  const key = `ttc_${randomToken(32)}`;
  const [row] = await c
    .get("db")
    .insert(apiKeys)
    .values({
      userId: c.get("user").id,
      name,
      prefix: key.slice(0, 12),
      keyHash: await sha256Hex(key),
      createdAt: c.get("now")(),
    })
    .returning({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix });
  return c.json({ ...row!, key }, 201);
});

apiKeyRoutes.get("/", async (c) => {
  const rows = await c
    .get("db")
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.userId, c.get("user").id))
    .orderBy(desc(apiKeys.createdAt));
  return c.json({ items: rows });
});

apiKeyRoutes.delete("/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
  const db = c.get("db");
  const [own] = await db
    .select({ id: apiKeys.id })
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, c.get("user").id)));
  if (!own) return c.json({ error: "not_found" }, 404);
  await db
    .update(apiKeys)
    .set({ revokedAt: c.get("now")() })
    .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)));
  return c.body(null, 204);
});
