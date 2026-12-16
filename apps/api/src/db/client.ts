import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/** Kiểu Drizzle chung cho Neon (chạy thật) và PGlite (test). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export type DbHandle = { db: Db; close: () => Promise<void> };

/** Mở một Pool Neon. Trên Workers, mỗi request mở riêng và đóng sau khi trả lời (qua `ctx.waitUntil`). */
export function connectNeon(url: string): DbHandle {
  const pool = new Pool({ connectionString: url });
  return {
    db: drizzle(pool, { schema }) as unknown as Db,
    close: () => pool.end(),
  };
}

export function createNeonDb(url: string): Db {
  return connectNeon(url).db;
}

export { schema };
