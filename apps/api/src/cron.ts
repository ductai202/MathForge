import { and, asc, gt, lte, sql } from "drizzle-orm";
import type { Db } from "./db/client";
import { assignments } from "./db/schema";
import type { BlobStore } from "./storage";

/** Chạy một câu lệnh rẻ để Neon không ngủ trong giờ cao điểm. */
export async function warmDb(db: Db): Promise<void> {
  await db.execute(sql`select 1`);
}

/** Lịch mở đề nằm ở R2 để cron không phải đọc DB (đọc DB sẽ tự đánh thức Neon). */
export const WAKE_KEY = "system/wake-schedule.json";
export const WAKE_LEAD_MS = 10 * 60_000;
export const WAKE_TAIL_MS = 2 * 60_000;
/** 11–15 UTC = 18h–22h59 giờ Việt Nam. */
export const EVENING_UTC_HOURS = [11, 12, 13, 14, 15] as const;
export const WAKE_MAX_ENTRIES = 50;
export const WAKE_HORIZON_MS = 14 * 24 * 3_600_000;

/** Hàm thuần: có nên đánh thức DB lúc `now` không. Buổi tối thắng; ngoài đó xét cửa sổ quanh mỗi `opensAt` (gồm hai mút). */
export function shouldWake(now: Date, opensAts: Date[]): "evening" | "exam" | null {
  const t = now.getTime();
  if (Number.isNaN(t)) return null;
  if ((EVENING_UTC_HOURS as readonly number[]).includes(now.getUTCHours())) return "evening";
  for (const o of opensAts) {
    const ot = o.getTime();
    if (t >= ot - WAKE_LEAD_MS && t <= ot + WAKE_TAIL_MS) return "exam";
  }
  return null;
}

/** Ghi lịch (chỉ mốc `opensAt`, không có dữ liệu cá nhân): tối đa 50 mốc trong (now, now + 14 ngày], tăng dần. */
export async function saveWakeSchedule(db: Db, blobs: BlobStore, now: Date): Promise<void> {
  const rows = await db
    .selectDistinct({ opensAt: assignments.opensAt })
    .from(assignments)
    .where(and(gt(assignments.opensAt, now), lte(assignments.opensAt, new Date(now.getTime() + WAKE_HORIZON_MS))))
    .orderBy(asc(assignments.opensAt))
    .limit(WAKE_MAX_ENTRIES);
  const body = JSON.stringify({ v: 1, updatedAt: now.toISOString(), opensAt: rows.map((r) => r.opensAt.toISOString()) });
  await blobs.put(WAKE_KEY, new TextEncoder().encode(body).buffer as ArrayBuffer, "application/json");
}

/** Object không có, JSON hỏng hoặc sai dạng thì trả `[]`; không bao giờ ném lỗi do dữ liệu. */
export async function readWakeSchedule(blobs: BlobStore): Promise<Date[]> {
  try {
    const obj = await blobs.get(WAKE_KEY);
    if (!obj) return [];
    const parsed = JSON.parse(await new Response(obj.body).text()) as unknown;
    const list = (parsed as { opensAt?: unknown } | null)?.opensAt;
    if (!Array.isArray(list)) return [];
    const out: Date[] = [];
    for (const v of list.slice(0, WAKE_MAX_ENTRIES)) {
      if (typeof v !== "string") continue;
      const d = new Date(v);
      if (!Number.isNaN(d.getTime())) out.push(d);
    }
    return out;
  } catch {
    return [];
  }
}
