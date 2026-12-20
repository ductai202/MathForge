import { connectNeon } from "./db/client";
import type { Env } from "./env";
import { r2Store } from "./storage";
import { createWorker } from "./worker";

export default createWorker<Env>({
  connect: (env) => connectNeon(env.DB_URL),
  store: (env) => r2Store(env.BUCKET),
  config: (env) => ({
    zaloUrl: env.ZALO_URL || null,
    turnstile:
      env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET ? { siteKey: env.TURNSTILE_SITE_KEY, secret: env.TURNSTILE_SECRET } : null,
  }),
});
