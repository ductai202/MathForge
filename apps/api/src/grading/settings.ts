import { and, eq } from "drizzle-orm";
import { AI_PROVIDERS, DEFAULT_AI_MODELS, type AiProvider, type AiSettingsView } from "@ttc/core";
import type { Db } from "../db/client";
import { teacherAiKeys, teacherAiSettings } from "../db/schema";
import { keyAad, type AiSecrets } from "./secrets";

export async function loadAiSettings(db: Db, teacherId: string, configured: boolean): Promise<AiSettingsView> {
  const [s] = await db.select().from(teacherAiSettings).where(eq(teacherAiSettings.teacherId, teacherId));
  const keys = await db.select().from(teacherAiKeys).where(eq(teacherAiKeys.teacherId, teacherId));
  const providers = AI_PROVIDERS.map((p) => {
    const k = keys.find((x) => x.provider === p);
    return { provider: p, hasKey: !!k?.keyEnc, last4: k?.keyEnc ? (k.keyLast4 ?? null) : null, model: k?.model ?? DEFAULT_AI_MODELS[p] };
  });
  return { configured, enabled: s?.enabled ?? false, provider: (s?.provider as AiProvider | null) ?? null, providers };
}

export type ProviderConfigResult =
  | { ok: true; provider: AiProvider; apiKey: string; model: string }
  | { error: "ai_disabled" | "no_key" | "model_required" | "key_unreadable" };

/** Cấu hình để gọi nhà cung cấp đang bật; giải mã key tại đây và chỉ ở đây. */
export async function providerConfig(db: Db, secrets: AiSecrets, teacherId: string): Promise<ProviderConfigResult> {
  const [s] = await db.select().from(teacherAiSettings).where(eq(teacherAiSettings.teacherId, teacherId));
  if (!s?.enabled || !s.provider) return { error: "ai_disabled" };
  const provider = s.provider as AiProvider;
  const [k] = await db.select().from(teacherAiKeys).where(and(eq(teacherAiKeys.teacherId, teacherId), eq(teacherAiKeys.provider, provider)));
  if (!k?.keyEnc) return { error: "no_key" };
  const model = k.model ?? DEFAULT_AI_MODELS[provider];
  if (!model) return { error: "model_required" };
  const apiKey = await secrets.decryptKey(k.keyEnc, keyAad(teacherId, provider));
  if (apiKey == null) return { error: "key_unreadable" };
  return { ok: true, provider, apiKey, model };
}

/** Key đã lưu của một nhà cung cấp (cho nút "Thử kết nối"), không cần đang bật. */
export async function storedKey(db: Db, secrets: AiSecrets, teacherId: string, provider: AiProvider) {
  const [k] = await db.select().from(teacherAiKeys).where(and(eq(teacherAiKeys.teacherId, teacherId), eq(teacherAiKeys.provider, provider)));
  if (!k?.keyEnc) return { error: "no_key" as const };
  const model = k.model ?? DEFAULT_AI_MODELS[provider];
  if (!model) return { error: "model_required" as const };
  const apiKey = await secrets.decryptKey(k.keyEnc, keyAad(teacherId, provider));
  if (apiKey == null) return { error: "key_unreadable" as const };
  return { ok: true as const, apiKey, model };
}

/** AI dùng được cho giáo viên này: có secret, đã bật, nhà cung cấp có key và có model. Không giải mã key. */
export async function aiAvailable(db: Db, secrets: AiSecrets | null, teacherId: string): Promise<boolean> {
  if (!secrets) return false;
  const [s] = await db.select().from(teacherAiSettings).where(eq(teacherAiSettings.teacherId, teacherId));
  if (!s?.enabled || !s.provider) return false;
  const [k] = await db.select().from(teacherAiKeys).where(and(eq(teacherAiKeys.teacherId, teacherId), eq(teacherAiKeys.provider, s.provider)));
  return !!k?.keyEnc && !!(k.model ?? DEFAULT_AI_MODELS[s.provider as AiProvider]);
}
