/**
 * Cloudflare Turnstile ("Verify you are human") cho các form ai cũng gửi được.
 * Chỉ bật khi có đủ cả site key và secret; thiếu một trong hai thì bỏ qua (chạy local, test).
 */
import type { Context } from "hono";
import { clientIp } from "./throttle";
import type { AppEnv } from "./middleware";

export type TurnstileConfig = { siteKey: string; secret: string };

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Giới hạn độ dài token theo tài liệu Cloudflare. */
const MAX_TOKEN = 2048;

/**
 * `null` nếu được đi tiếp; ngược lại là response phải trả: 403 `captcha_failed`,
 * hoặc 503 `captcha_unavailable` khi không hỏi được Cloudflare (không cho qua).
 */
export async function requireHuman(c: Context<AppEnv>, token: unknown): Promise<Response | null> {
  const cfg = c.get("config").turnstile;
  if (!cfg) return null;
  const failed = () => c.json({ error: "captcha_failed" }, 403);
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN) return failed();
  const form = new URLSearchParams({ secret: cfg.secret, response: token });
  const ip = c.req.header("cf-connecting-ip") ? clientIp(c) : null;
  if (ip) form.set("remoteip", ip);
  try {
    const res = await fetch(VERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`siteverify ${res.status}`);
    const data = (await res.json()) as { success?: unknown };
    return data.success === true ? null : failed();
  } catch (e) {
    console.error("turnstile", e);
    return c.json({ error: "captcha_unavailable" }, 503);
  }
}
