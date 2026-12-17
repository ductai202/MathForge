import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../src/auth/password";
import type { Db } from "../src/db/client";
import * as schema from "../src/db/schema";
import { classMembers, classes, users } from "../src/db/schema";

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

let studentSeq = 0;

export async function seedStudent(
  db: Db,
  opts: { code?: string; phone?: string; password?: string; mustChange?: boolean; name?: string } = {},
): Promise<{ id: string; username: string; password: string }> {
  const username = opts.code ?? `TTC-${String(9000 + ++studentSeq).padStart(4, "0")}`;
  const u = await seedUser(db, { role: "student", username, password: opts.password });
  await db
    .update(users)
    .set({
      displayName: opts.name ?? `Học sinh ${username}`,
      phone: opts.phone ?? null,
      mustChangePassword: opts.mustChange ?? false,
    })
    .where(eq(users.id, u.id));
  return u;
}

export async function seedClass(
  db: Db,
  teacherId: string,
  opts: {
    code: string;
    name?: string;
    selfRegister?: boolean;
    members?: { userId: string; status: "pending" | "active" | "rejected" }[];
  },
): Promise<{ id: string; code: string }> {
  const [c] = await db
    .insert(classes)
    .values({
      teacherId,
      code: opts.code,
      name: opts.name ?? `Lớp ${opts.code}`,
      selfRegister: opts.selfRegister ?? true,
    })
    .returning({ id: classes.id });
  if (opts.members?.length) {
    await db.insert(classMembers).values(opts.members.map((m) => ({ classId: c!.id, ...m })));
  }
  return { id: c!.id, code: opts.code };
}

export const j = (r: Response) => r.json() as Promise<any>;
