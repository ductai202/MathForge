import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { AI_ERROR_MESSAGES, AI_MODEL_RE, AI_PROVIDERS, DEFAULT_AI_MODELS, type AiProvider } from "@ttc/core";
import { requireUser, type AppEnv } from "../auth/middleware";
import { teacherAiKeys, teacherAiSettings } from "../db/schema";
import { keyAad } from "../grading/secrets";
import { PROVIDERS } from "../grading/providers";
import { TIMEOUT_MS } from "../grading/providers/types";
import { loadAiSettings, storedKey } from "../grading/settings";
import { isObject, readJson } from "../util";

export const aiSettingsRoutes = new Hono<AppEnv>();
aiSettingsRoutes.use("*", requireUser({ roles: ["teacher"] }));
aiSettingsRoutes.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

const bad = (message: string) => ({ error: "invalid_body", message });
const providerOf = (s: string): AiProvider | null => ((AI_PROVIDERS as readonly string[]).includes(s) ? (s as AiProvider) : null);

aiSettingsRoutes.get("/", async (c) => c.json(await loadAiSettings(c.get("db"), c.get("user").id, c.get("ai").secrets != null)));

aiSettingsRoutes.put("/", async (c) => {
  const db = c.get("db");
  const me = c.get("user").id;
  const b = await readJson(c);
  if (!isObject(b) || typeof b.enabled !== "boolean") return c.json(bad("Thiếu trường enabled."), 400);
  const provider = b.provider === null ? null : typeof b.provider === "string" ? providerOf(b.provider) : null;
  if (b.provider !== null && !provider) return c.json(bad("Nhà cung cấp không hợp lệ."), 400);
  if (b.enabled) {
    if (!provider) return c.json(bad("Chọn nhà cung cấp trước khi bật."), 400);
    const [k] = await db.select().from(teacherAiKeys).where(and(eq(teacherAiKeys.teacherId, me), eq(teacherAiKeys.provider, provider)));
    if (!k?.keyEnc) return c.json({ error: "no_key" }, 409);
    if (!(k.model ?? DEFAULT_AI_MODELS[provider])) return c.json({ error: "model_required" }, 409);
  }
  const now = c.get("now")();
  await db
    .insert(teacherAiSettings)
    .values({ teacherId: me, enabled: b.enabled, provider, updatedAt: now })
    .onConflictDoUpdate({ target: teacherAiSettings.teacherId, set: { enabled: b.enabled, provider, updatedAt: now } });
  return c.json(await loadAiSettings(db, me, c.get("ai").secrets != null));
});

aiSettingsRoutes.put("/providers/:provider", async (c) => {
  const provider = providerOf(c.req.param("provider"));
  if (!provider) return c.json({ error: "not_found" }, 404);
  const db = c.get("db");
  const me = c.get("user").id;
  const secrets = c.get("ai").secrets;
  const b = await readJson(c);
  if (!isObject(b)) return c.json(bad("Thiếu nội dung."), 400);
  const set: Partial<typeof teacherAiKeys.$inferInsert> = {};
  if (b.apiKey !== undefined) {
    if (typeof b.apiKey !== "string") return c.json(bad("Key không hợp lệ."), 400);
    const apiKey = b.apiKey.trim();
    if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) return c.json(bad("Key phải dài 20–300 ký tự, không có khoảng trắng."), 400);
    if (!secrets) return c.json({ error: "ai_not_configured" }, 503);
    set.keyEnc = await secrets.encryptKey(apiKey, keyAad(me, provider));
    set.keyLast4 = apiKey.slice(-4);
  }
  if (b.model !== undefined) {
    if (b.model !== null && (typeof b.model !== "string" || !AI_MODEL_RE.test(b.model.trim()))) return c.json(bad("Tên model không hợp lệ."), 400);
    set.model = typeof b.model === "string" ? b.model.trim() : null;
  }
  if (Object.keys(set).length > 0) {
    const now = c.get("now")();
    await db
      .insert(teacherAiKeys)
      .values({ teacherId: me, provider, ...set, updatedAt: now })
      .onConflictDoUpdate({ target: [teacherAiKeys.teacherId, teacherAiKeys.provider], set: { ...set, updatedAt: now } });
  }
  return c.json(await loadAiSettings(db, me, secrets != null));
});

aiSettingsRoutes.delete("/providers/:provider/key", async (c) => {
  const provider = providerOf(c.req.param("provider"));
  if (!provider) return c.json({ error: "not_found" }, 404);
  const db = c.get("db");
  const me = c.get("user").id;
  await db
    .update(teacherAiKeys)
    .set({ keyEnc: null, keyLast4: null, updatedAt: c.get("now")() })
    .where(and(eq(teacherAiKeys.teacherId, me), eq(teacherAiKeys.provider, provider)));
  // Xoá key của nhà cung cấp đang bật thì tắt AI.
  await db
    .update(teacherAiSettings)
    .set({ enabled: false, updatedAt: c.get("now")() })
    .where(and(eq(teacherAiSettings.teacherId, me), eq(teacherAiSettings.provider, provider), sql`${teacherAiSettings.enabled}`));
  return c.json(await loadAiSettings(db, me, c.get("ai").secrets != null));
});

aiSettingsRoutes.post("/providers/:provider/test", async (c) => {
  const provider = providerOf(c.req.param("provider"));
  if (!provider) return c.json({ error: "not_found" }, 404);
  const ai = c.get("ai");
  if (!ai.secrets) return c.json({ error: "ai_not_configured" }, 503);
  const k = await storedKey(c.get("db"), ai.secrets, c.get("user").id, provider);
  if ("error" in k) {
    if (k.error === "key_unreadable") return c.json({ ok: false, error: { code: "key_unreadable", message: AI_ERROR_MESSAGES.key_unreadable } });
    return c.json({ error: k.error }, 409);
  }
  const r = await PROVIDERS[provider].ping({ apiKey: k.apiKey, model: k.model, fetch: ai.fetch, maxRetries: 0, timeoutMs: Math.min(TIMEOUT_MS, 20_000) });
  if (!r.ok) console.warn("ai_ping_failed", { provider, code: r.error.code, status: r.error.status });
  return c.json(r.ok ? { ok: true } : { ok: false, error: { code: r.error.code, message: r.error.message } });
});
