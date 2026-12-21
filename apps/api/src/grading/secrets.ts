import type { AiProvider } from "@ttc/core";

/**
 * Bí mật của Worker cho tính năng AI chấm bài. Một secret `AI_KEYS_SECRET` (≥ 32 ký tự) sinh ra hai khoá con
 * bằng HKDF-SHA256: AES-256-GCM cho key nhà cung cấp, HMAC-SHA256 cho URL ảnh ký sẵn. Chỉ dùng WebCrypto.
 */
export type AiSecrets = {
  encryptKey(plain: string, aad: string): Promise<string>;
  /** Trả null (không ném) khi sai định dạng, sai AAD hoặc sai secret. */
  decryptKey(enc: string, aad: string): Promise<string | null>;
  signImage(id: string, now: Date): Promise<{ exp: number; sig: string }>;
  verifyImage(id: string, exp: string, sig: string, now: Date): Promise<boolean>;
};

/** Ngữ cảnh AI trong request (`c.get("ai")`). `secrets` null = AI và URL ký tắt hẳn. */
export type AiContext = { secrets: AiSecrets | null; publicOrigin: string | null; fetch: typeof fetch; maxRetries: number };

export const AI_SECRET_MIN_LENGTH = 32;
export const IMAGE_URL_TTL_S = 900;
export const IMAGE_URL_SKEW_S = 60;

const enc = new TextEncoder();
const dec = new TextDecoder();
const SALT = enc.encode("ttc-ai-v1");
const INFO_KEY = enc.encode("ttc/ai-keys/v1");
const INFO_URL = enc.encode("ttc/essay-image-url/v1");

export const keyAad = (teacherId: string, provider: AiProvider) => `${teacherId}:${provider}`;

function b64u(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64u(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const cache = new Map<string, AiSecrets>();

export function aiSecrets(secret: string | null | undefined): AiSecrets | null {
  if (!secret || secret.length < AI_SECRET_MIN_LENGTH) return null;
  const hit = cache.get(secret);
  if (hit) return hit;

  const base = crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"]);
  const aes = base.then((k) =>
    crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: SALT, info: INFO_KEY }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
  );
  const hmac = base.then((k) =>
    crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: SALT, info: INFO_URL }, k, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]),
  );
  const message = (id: string, exp: number | string) => enc.encode(`essay-image:v1:${id}:${exp}`);

  const api: AiSecrets = {
    async encryptKey(plain, aad) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, await aes, enc.encode(plain));
      return `v1.${b64u(iv)}.${b64u(new Uint8Array(ct))}`;
    },
    async decryptKey(value, aad) {
      const parts = value.split(".");
      if (parts.length !== 3 || parts[0] !== "v1") return null;
      const iv = unb64u(parts[1]!);
      const ct = unb64u(parts[2]!);
      if (!iv || iv.length !== 12 || !ct || ct.length < 16) return null;
      try {
        const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, await aes, ct);
        return dec.decode(pt);
      } catch {
        return null;
      }
    },
    async signImage(id, now) {
      const exp = Math.floor(now.getTime() / 1000) + IMAGE_URL_TTL_S;
      const sig = await crypto.subtle.sign("HMAC", await hmac, message(id, exp));
      return { exp, sig: b64u(new Uint8Array(sig)) };
    },
    async verifyImage(id, exp, sig, now) {
      if (!/^\d{1,12}$/.test(exp)) return false;
      const nowS = Math.floor(now.getTime() / 1000);
      const expN = Number(exp);
      if (nowS > expN || expN - nowS > IMAGE_URL_TTL_S + IMAGE_URL_SKEW_S) return false;
      const raw = unb64u(sig);
      if (!raw || raw.length !== 32) return false;
      try {
        return await crypto.subtle.verify("HMAC", await hmac, raw, message(id, exp));
      } catch {
        return false;
      }
    },
  };
  cache.set(secret, api);
  return api;
}

export function signedImageUrl(origin: string, id: string, s: { exp: number; sig: string }): string {
  return `${origin}/api/v1/essay-images/${id}/signed?exp=${s.exp}&sig=${s.sig}`;
}

/** Chỉ nhận origin https công khai: nhà cung cấp AI phải tải được ảnh từ ngoài Internet. */
export function publicHttpsOrigin(origin: string | null | undefined): string | null {
  if (!origin) return null;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".test") || h.endsWith(".local") || h.endsWith(".internal")) return null;
  if (h.startsWith("[") || h.includes(":")) return null; // IPv6 literal
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number) as [number, number];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return null;
    return u.origin;
  }
  if (!h.includes(".")) return null;
  return u.origin;
}
