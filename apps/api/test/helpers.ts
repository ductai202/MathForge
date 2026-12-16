import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../src/auth/password";
import type { Db } from "../src/db/client";
import * as schema from "../src/db/schema";
import { users } from "../src/db/schema";

export async function createTestDb(): Promise<Db> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  return db as unknown as Db;
}

const hashCache = new Map<string, string>();
let counter = 0;

export async function seedUser(
  db: Db,
  opts: {
    role?: "teacher" | "student";
    username?: string;
    password?: string;
    disabled?: boolean;
  } = {},
): Promise<{ id: string; username: string; password: string }> {
  counter++;
  const role = opts.role ?? "teacher";
  const username = opts.username ?? `${role}${counter}`;
  const password = opts.password ?? "correct horse battery";
  let hash = hashCache.get(password);
  if (!hash) {
    hash = await hashPassword(password);
    hashCache.set(password, hash);
  }
  const [row] = await db
    .insert(users)
    .values({
      role,
      username,
      displayName: `Người dùng ${username}`,
      passwordHash: hash,
      disabled: opts.disabled ?? false,
    })
    .returning({ id: users.id });
  return { id: row!.id, username, password };
}

export const j = (r: Response) => r.json() as Promise<any>;
