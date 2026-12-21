export type Env = { DB_URL: string; BUCKET: R2Bucket; ZALO_URL?: string; TURNSTILE_SITE_KEY?: string; TURNSTILE_SECRET?: string;
  /** Secret Worker (≥ 32 ký tự) mã hoá key AI và ký URL ảnh tự luận; thiếu thì AI tắt hẳn. */
  AI_KEYS_SECRET?: string;
  /** Origin https công khai của site (vd https://ttc.example.com); dùng để dựng URL ảnh cho nhà cung cấp AI. */
  PUBLIC_ORIGIN?: string };
