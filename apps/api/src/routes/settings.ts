import type { TeacherSettings } from "@ttc/core";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../auth/middleware";
import { assets, teacherSettings, users } from "../db/schema";
import { loadSettings, normalizeUrl } from "../settings/load";
import { isObject, isUuid, readJson } from "../util";

export const settingsRoutes = new Hono<AppEnv>();
settingsRoutes.use("*", requireUser({ roles: ["teacher"] }));

const LOGO_MIMES = ["image/png", "image/jpeg", "image/webp"];
const bad = { error: "invalid_body" } as const;
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "").normalize("NFC").trim();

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
  const text = clean(String(cta.body ?? ""));
  if (title.length > 120 || text.length > 500) return c.json(bad, 400);
  const zalo = normalizeUrl(String(cta.zaloUrl ?? ""));
  const fb = normalizeUrl(String(cta.facebookUrl ?? ""));
  if (zalo === "invalid" || fb === "invalid") return c.json({ error: "invalid_url" }, 400);
  if (
    typeof defaults.shuffle !== "boolean" ||
    typeof defaults.revealAfterDue !== "boolean" ||
    typeof defaults.autoApprove !== "boolean"
  )
    return c.json(bad, 400);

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
    defaultRevealAfterDue: defaults.revealAfterDue,
    defaultAutoApprove: defaults.autoApprove,
    ...(logo.set ? { logoAssetId: logo.id } : {}),
    updatedAt: c.get("now")(),
  };
  await db.transaction(async (tx) => {
    await tx.insert(teacherSettings).values({ teacherId: me, ...values }).onConflictDoUpdate({ target: teacherSettings.teacherId, set: values });
    await tx.update(users).set({ displayName }).where(eq(users.id, me));
  });
  return c.json(await build(c));
});
