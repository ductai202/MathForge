import { eq } from "drizzle-orm";
import { STORAGE_QUOTA_BYTES } from "@ttc/core";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { sha256HexOfBuffer } from "../auth/tokens";
import { assets } from "../db/schema";
import { usedBytes } from "../documents/upload";
import { isUuid } from "../util";

export const MAX_ASSET_BYTES = 15 * 1024 * 1024;
export const ALLOWED_MIME = new Set([
  "image/webp",
  "image/png",
  "image/jpeg",
  "image/svg+xml",
  "application/pdf",
]);

export const assetRoutes = new Hono<AppEnv>();

assetRoutes.put("/", requireUser({ roles: ["teacher"], allowApiKey: true }), async (c) => {
  const mime = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!ALLOWED_MIME.has(mime)) return c.json({ error: "unsupported_type" }, 415);
  const declared = Number(c.req.header("content-length"));
  if (Number.isFinite(declared) && declared > MAX_ASSET_BYTES) return c.json({ error: "too_large" }, 413);

  const body = await c.req.arrayBuffer();
  if (body.byteLength > MAX_ASSET_BYTES) return c.json({ error: "too_large" }, 413);
  if (body.byteLength === 0) return c.json({ error: "empty_body" }, 400);

  const db = c.get("db");
  const blobs = c.get("blobs");
  const sha256 = await sha256HexOfBuffer(body);
  const r2Key = `assets/${sha256}`;
  const respond = (id: string, status: 200 | 201) =>
    c.json({ id, url: `/api/v1/assets/${id}`, sha256 }, status);

  const [existing] = await db.select({ id: assets.id }).from(assets).where(eq(assets.sha256, sha256));
  if (existing) {
    if (!(await blobs.has(r2Key))) await blobs.put(r2Key, body, mime); // tự chữa nếu blob bị mất
    return respond(existing.id, 200);
  }
  if ((await usedBytes(db)) + body.byteLength > Math.floor((STORAGE_QUOTA_BYTES * 95) / 100))
    return c.json({ error: "storage_full" }, 507);
  await blobs.put(r2Key, body, mime);
  const [row] = await db
    .insert(assets)
    .values({
      sha256,
      r2Key,
      mime,
      bytes: body.byteLength,
      createdBy: c.get("user").id,
      createdAt: c.get("now")(),
    })
    .onConflictDoNothing({ target: assets.sha256 })
    .returning({ id: assets.id });
  if (row) return respond(row.id, 201);
  // Hai request upload cùng file chạy song song: request kia thắng.
  const [winner] = await db.select({ id: assets.id }).from(assets).where(eq(assets.sha256, sha256));
  return respond(winner!.id, 200);
});

assetRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
  const [a] = await c.get("db").select().from(assets).where(eq(assets.id, id));
  if (!a) return c.json({ error: "not_found" }, 404);
  const blob = await c.get("blobs").get(a.r2Key);
  if (!blob) return c.json({ error: "not_found" }, 404);
  const headers: Record<string, string> = {
    "Content-Type": a.mime,
    "Content-Length": String(a.bytes),
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  // SVG mở trực tiếp trên cùng origin không được chạy script.
  if (a.mime === "image/svg+xml") {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  }
  return new Response(blob.body, { status: 200, headers });
});
