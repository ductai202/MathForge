import { sql } from "drizzle-orm";
import type { Db } from "./db/client";

/** Chạy một câu lệnh rẻ để Neon không ngủ trong giờ cao điểm. */
export async function warmDb(db: Db): Promise<void> {
  await db.execute(sql`select 1`);
}
