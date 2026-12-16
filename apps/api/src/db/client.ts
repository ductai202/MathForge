import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/** Kiểu Drizzle chung cho Neon (chạy thật) và PGlite (test). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export function createNeonDb(url: string): Db {
  const pool = new Pool({ connectionString: url });
  return drizzle(pool, { schema }) as unknown as Db;
}

export { schema };
