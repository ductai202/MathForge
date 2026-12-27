import type { TeacherSettings } from "@ttc/core";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { assets, assignments, teacherSettings, users } from "../db/schema";
import { loadSettings, normalizeUrl } from "../settings/load";
import { isObject, isUuid, readJson } from "../util";

export const settingsRoutes = new Hono<AppEnv>();
settingsRoutes.use("*", requireUser({ roles: ["teacher"] }));

const LOGO_MIMES = ["image/png", "image/jpeg", "image/webp"];
const bad = { error: "invalid_body" } as const;
const OTHER_CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
/** Một dòng (tên, tiêu đề): xuống dòng/tab thành 1 khoảng trắng, bỏ ký tự điều khiển khác. */
const clean = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(OTHER_CTRL, "").replace(/ {2,}/g, " ").normalize("NFC").trim();
/** Nhiều dòng (nội dung CTA): giữ \n, \r\n/\r thành \n, tab thành khoảng trắng. */
const cleanBody = (s: string) => s.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(OTHER_CTRL, "").normalize("NFC").trim();

async function build(c: import("hono").Context<AppEnv>): Promise<TeacherSettings> {
  const db = c.get("db");
  const me = c.get("user").id;
  const [u] = await db.select({ displayName: users.displayName, username: users.username }).from(users).where(eq(users.id, me)).limit(1);
  const s = await loadSettings(db, me, c.get("config"));
  return { displayName: u!.displayName, username: u!.username, ...s };
}

settingsRoutes.get("/", async (c) => c.json(await build(c)));

settingsRoutes.put("/", async (c) => {
  const body = await readJson(c);
  if (!isObject(body) || !isObject(body.cta) || !isObject(body.defaults)) return c.json(bad, 400);
  const { cta, defaults } = body;
  if (typeof body.displayName !== "string") return c.json(bad, 400);
  const displayName = clean(body.displayName);
  if (displayName.length < 1 || displayName.length > 60) return c.json(bad, 400);
  for (const k of ["title", "body", "zaloUrl", "facebookUrl"]) {
    if (cta[k] !== undefined && cta[k] !== null && typeof cta[k] !== "string") return c.json(bad, 400);
  }
  const title = clean(String(cta.title ?? ""));
  const text = cleanBody(String(cta.body ?? ""));
  if (title.length > 120 || text.length > 500) return c.json(bad, 400);
  const zalo = normalizeUrl(String(cta.zaloUrl ?? ""));
  const fb = normalizeUrl(String(cta.facebookUrl ?? ""));
  if (zalo === "invalid" || fb === "invalid") return c.json({ error: "invalid_url" }, 400);
  if (
    typeof defaults.shuffle !== "boolean" ||
    (defaults.shuffleChoices !== undefined && typeof defaults.shuffleChoices !== "boolean") ||
    typeof defaults.revealAfterDue !== "boolean" ||
    typeof defaults.autoApprove !== "boolean"
  )
    return c.json(bad, 400);

  // Tab cũ chưa tải lại chỉ gửi `shuffle`: hiểu như trước đây, một công tắc cho cả câu và phương án.
  const shuffleChoices = (defaults.shuffleChoices as boolean | undefined) ?? defaults.shuffle;

  const db = c.get("db");
  const me = c.get("user").id;
  let logo: { set: boolean; id: string | null } = { set: false, id: null };
  if (body.logoAssetId !== undefined) {
    if (body.logoAssetId === null) logo = { set: true, id: null };
    else {
      if (typeof body.logoAssetId !== "string" || !isUuid(body.logoAssetId)) return c.json(bad, 400);
      const [a] = await db.select({ mime: assets.mime }).from(assets).where(eq(assets.id, body.logoAssetId)).limit(1);
      if (!a || !LOGO_MIMES.includes(a.mime)) return c.json({ error: "invalid_logo" }, 400);
      logo = { set: true, id: body.logoAssetId };
    }
  }

  const values = {
    ctaTitle: title || null,
    ctaBody: text || null,
    zaloUrl: zalo,
    facebookUrl: fb,
    defaultShuffle: defaults.shuffle,
    defaultShuffleChoices: shuffleChoices,
    defaultRevealAfterDue: defaults.revealAfterDue,
    defaultAutoApprove: defaults.autoApprove,
    ...(logo.set ? { logoAssetId: logo.id } : {}),
    updatedAt: c.get("now")(),
  };
  await db.transaction(async (tx) => {
    await tx.insert(teacherSettings).values({ teacherId: me, ...values }).onConflictDoUpdate({ target: teacherSettings.teacherId, set: values });
    await tx.update(users).set({ displayName }).where(eq(users.id, me));
    // Đề thi thử trong thư viện theo cài đặt này; chỉ lượt làm bắt đầu từ giờ đổi, lượt cũ giữ thứ tự đã lưu.
    await tx
      .update(assignments)
      .set({ shuffleQuestions: values.defaultShuffle, shuffleChoices })
      .where(and(eq(assignments.teacherId, me), eq(assignments.audience, "library"), eq(assignments.mode, "test")));
  });
  return c.json(await build(c));
});
