import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { verifyPassword } from "../src/auth/password";
import { upsertTeacher } from "../src/auth/teacher";
import type { Db } from "../src/db/client";
import { users } from "../src/db/schema";
import { createTestDb, seedUser } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
});

describe("upsertTeacher (create-teacher script logic)", () => {
  it("creates a teacher with a hashed password", async () => {
    const r = await upsertTeacher(db, { username: "thay-long", displayName: "Thầy Long", password: "matkhau-12345" });
    expect(r.created).toBe(true);
    const [u] = await db.select().from(users).where(eq(users.id, r.id));
    expect(u).toMatchObject({ role: "teacher", username: "thay-long", displayName: "Thầy Long", disabled: false });
    expect(u!.passwordHash).toMatch(/^pbkdf2\$100000\$/);
    expect(u!.passwordHash).not.toContain("matkhau-12345");
    expect(await verifyPassword("matkhau-12345", u!.passwordHash)).toBe(true);
  });

  it("updates name and password for an existing teacher and re-enables them", async () => {
    const first = await upsertTeacher(db, { username: "again", displayName: "A", password: "password-one" });
    await db.update(users).set({ disabled: true }).where(eq(users.id, first.id));
    const second = await upsertTeacher(db, { username: "again", displayName: "B", password: "password-two" });
    expect(second).toEqual({ id: first.id, created: false });
    const [u] = await db.select().from(users).where(eq(users.id, first.id));
    expect(u!.displayName).toBe("B");
    expect(u!.disabled).toBe(false);
    expect(await verifyPassword("password-two", u!.passwordHash)).toBe(true);
    expect(await verifyPassword("password-one", u!.passwordHash)).toBe(false);
  });

  it("refuses to overwrite a student account and short passwords", async () => {
    const s = await seedUser(db, { role: "student", username: "hs1" });
    await expect(upsertTeacher(db, { username: s.username, displayName: "x", password: "longenough1" })).rejects.toThrow(/not a teacher/);
    await expect(upsertTeacher(db, { username: "short", displayName: "x", password: "1234" })).rejects.toThrow(/password/);
    await expect(upsertTeacher(db, { username: "  ", displayName: "x", password: "longenough1" })).rejects.toThrow(/username/);
  });
});
