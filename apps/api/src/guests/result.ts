/** Kết quả của khách: `ResultView` (theo quy tắc `reveal` của link) kèm mức đánh giá, điểm mạnh/yếu theo tag và CTA. */
import { guestLevel, tagVerdicts, type GuestResultView } from "@ttc/core";
import { and, eq } from "drizzle-orm";
import { buildResult } from "../attempts/result";
import type { Db } from "../db/client";
import { attempts } from "../db/schema";
import { loadSettings } from "../settings/load";
import type { GuestRow, LinkContext } from "./session";

/** Ném `Error("not_submitted")` nếu khách chưa nộp; null nếu khách không có lượt làm. */
export async function buildGuestResult(
  db: Db,
  guest: GuestRow,
  linkCtx: LinkContext,
  config: { zaloUrl: string | null },
  now: Date,
): Promise<GuestResultView | null> {
  const [a] = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(and(eq(attempts.guestId, guest.id), eq(attempts.assignmentId, linkCtx.link.assignmentId)))
    .limit(1);
  if (!a) return null;
  const result = await buildResult(db, a.id, { role: "guest", guestId: guest.id }, now);
  if (!result) return null;
  const settings = await loadSettings(db, linkCtx.link.teacherId, config);
  return {
    result,
    guestName: guest.name,
    level: guestLevel(result.attempt.score ?? 0, result.attempt.maxScore),
    strengths: tagVerdicts(result.byTag),
    showAnswers: linkCtx.link.showAnswers,
    cta: settings.cta,
    teacherName: linkCtx.teacherName,
    callbackRequested: guest.callbackRequestedAt != null,
  };
}
