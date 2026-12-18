import { DEFAULT_CTA, type GuestCta, type TeacherDefaults } from "@ttc/core";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { teacherSettings } from "../db/schema";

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
      revealAfterDue: s?.defaultRevealAfterDue ?? true,
      autoApprove: s?.defaultAutoApprove ?? false,
    },
  };
}
