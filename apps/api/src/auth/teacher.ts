import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { users } from "../db/schema";
import { hashPassword } from "./password";

/** Tạo giáo viên, hoặc cập nhật tên + mật khẩu nếu username đã có (và mở khoá tài khoản). */
export async function upsertTeacher(
  db: Db,
  input: { username: string; displayName: string; password: string },
): Promise<{ id: string; created: boolean }> {
  const username = input.username.trim();
  if (!username) throw new Error("username is required");
  if (input.password.length < 8) throw new Error("password must be at least 8 characters");
  const passwordHash = await hashPassword(input.password);
  const [existing] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.username, username));
  if (existing) {
    if (existing.role !== "teacher") throw new Error(`user "${username}" exists and is not a teacher`);
    await db
      .update(users)
      .set({ displayName: input.displayName, passwordHash, disabled: false })
      .where(eq(users.id, existing.id));
    return { id: existing.id, created: false };
  }
  const [row] = await db
    .insert(users)
    .values({ role: "teacher", username, displayName: input.displayName, passwordHash })
    .returning({ id: users.id });
  return { id: row!.id, created: true };
}
