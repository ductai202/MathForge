import { DEFAULT_CTA, type GuestCta, type TeacherDefaults } from "@ttc/core";
import { asc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { teacherSettings, users } from "../db/schema";

/**
 * Cài đặt của giáo viên kèm mặc định: thiếu dòng hoặc trường null thì dùng `DEFAULT_CTA`,
 * `zaloUrl` lấy từ cấu hình máy chủ, `logoUrl = null`.
 */
export async function loadSettings(
  db: Db,
  teacherId: string,
  config: { zaloUrl: string | null },
): Promise<{ cta: GuestCta; logoUrl: string | null; defaults: TeacherDefaults }> {
  const [s] = await db.select().from(teacherSettings).where(eq(teacherSettings.teacherId, teacherId)).limit(1);
  return {
    cta: {
      title: s?.ctaTitle ?? DEFAULT_CTA.title,
      body: s?.ctaBody ?? DEFAULT_CTA.body,
      zaloUrl: s?.zaloUrl ?? config.zaloUrl,
      facebookUrl: s?.facebookUrl ?? null,
    },
    logoUrl: s?.logoAssetId ? `/api/v1/assets/${s.logoAssetId}` : null,
    defaults: {
      shuffle: s?.defaultShuffle ?? true,
      shuffleChoices: s?.defaultShuffleChoices ?? true,
      revealAfterDue: s?.defaultRevealAfterDue ?? true,
      autoApprove: s?.defaultAutoApprove ?? false,
    },
  };
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HOST_PORT = /^[^/:@\s]+:\d+(\/|\?|#|$)/;

/**
 * Chuẩn hoá URL do giáo viên nhập: rỗng -> null; thiếu scheme thì thêm `https://`;
 * chỉ nhận http/https, không kèm user:pass; ngược lại "invalid".
 */
export function normalizeUrl(s: string): string | null | "invalid" {
  const t = s.trim();
  if (!t) return null;
  if (t.length > 500 || /[\u0000-\u001f\u007f\s]/.test(t)) return "invalid";
  if (/^[\\/]/.test(t)) return "invalid"; // "//evil.com", "\\evil.com"
  const hasScheme = HAS_SCHEME.test(t) && !HOST_PORT.test(t);
  if (hasScheme && !/^https?:\/\/[^/\\]/i.test(t)) return "invalid"; // "https:/x", "https:///x"
  const withScheme = hasScheme ? t : `https://${t}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return "invalid";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "invalid";
  if (!u.hostname || u.username || u.password) return "invalid";
  return u.href;
}

/** Link Zalo chung của site: `zaloUrl` của giáo viên tạo sớm nhất có đặt, không thì cấu hình máy chủ. */
export async function siteZaloUrl(db: Db, config: { zaloUrl: string | null }): Promise<string | null> {
  const [r] = await db
    .select({ zaloUrl: teacherSettings.zaloUrl })
    .from(teacherSettings)
    .innerJoin(users, eq(users.id, teacherSettings.teacherId))
    .where(isNotNull(teacherSettings.zaloUrl))
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(1);
  return r?.zaloUrl ?? config.zaloUrl;
}
