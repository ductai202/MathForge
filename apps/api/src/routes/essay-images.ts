import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { assignments, attempts, essayImages } from "../db/schema";
import { isUuid } from "../util";

export const essayImageRoutes = new Hono<AppEnv>();

const notFound = (c: { json: (b: unknown, s: 404) => Response }) => c.json({ error: "not_found" }, 404);

async function serve(c: { get: (k: "blobs") => import("../storage").BlobStore }, row: typeof essayImages.$inferSelect, extra: Record<string, string> = {}) {
  const blob = await c.get("blobs").get(row.r2Key);
  if (!blob) return null;
  return new Response(blob.body, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(row.bytes),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      ...extra,
    },
  });
}

/** Không cần phiên: chỉ để nhà cung cấp AI tải ảnh. Mọi lỗi (thiếu secret, hết hạn, sai chữ ký, không có ảnh) là 404. */
essayImageRoutes.get("/:id/signed", async (c) => {
  const id = c.req.param("id");
  const secrets = c.get("ai").secrets;
  if (!secrets || !isUuid(id)) return notFound(c);
  const ok = await secrets.verifyImage(id, c.req.query("exp") ?? "", c.req.query("sig") ?? "", c.get("now")());
  if (!ok) return notFound(c);
  const [row] = await c.get("db").select().from(essayImages).where(eq(essayImages.id, id)).limit(1);
  if (!row) return notFound(c);
  return (await serve(c, row, { "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" })) ?? notFound(c);
});

/** Học sinh chủ bài hoặc giáo viên sở hữu assignment. */
essayImageRoutes.get("/:id", requireUser({ roles: ["student", "teacher"] }), async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) return notFound(c);
  const user = c.get("user");
  const [r] = await c
    .get("db")
    .select({ img: essayImages, studentId: attempts.studentId, teacherId: assignments.teacherId })
    .from(essayImages)
    .innerJoin(attempts, eq(attempts.id, essayImages.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .where(eq(essayImages.id, id))
    .limit(1);
  if (!r) return notFound(c);
  const allowed = user.role === "student" ? r.studentId === user.id : r.teacherId === user.id;
  if (!allowed) return notFound(c);
  return (await serve(c, r.img)) ?? notFound(c);
});
