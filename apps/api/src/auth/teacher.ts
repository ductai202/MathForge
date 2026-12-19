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

/**
 * Dùng khi deploy: chỉ tạo tài khoản giáo viên đầu tiên. Đã có giáo viên bất kỳ thì không đụng tới
 * (không bao giờ ghi đè mật khẩu thầy đã đổi).
 */
export async function ensureTeacher(
  db: Db,
  input: { username: string; displayName: string; password: string | undefined },
): Promise<"created" | "exists"> {
  const [teacher] = await db.select({ id: users.id }).from(users).where(eq(users.role, "teacher")).limit(1);
  if (teacher) return "exists";
  if (!input.password) throw new Error("Chưa có giáo viên nào: hãy đặt GitHub secret TEACHER_PASSWORD (ít nhất 8 ký tự)");
  await upsertTeacher(db, { ...input, password: input.password });
  return "created";
}
