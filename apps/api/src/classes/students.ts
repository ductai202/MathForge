import { eq, sql } from "drizzle-orm";
import { hashPassword } from "../auth/password";
import type { Db } from "../db/client";
import { classMembers, users } from "../db/schema";
import { isUniqueViolation, stripInvisible } from "../util";

/** Mã học sinh kế tiếp: số lớn nhất hiện có + 1, dạng `TTC-0001`. */
export async function nextStudentCode(db: Db): Promise<string> {
  const [r] = await db
    .select({ max: sql<number | null>`max(substring(${users.username} from 5)::int)` })
    .from(users)
    .where(sql`${users.username} ~ '^TTC-[0-9]+$'`);
  return `TTC-${String((r?.max ?? 0) + 1).padStart(4, "0")}`;
}

export async function phoneTaken(db: Db, phone: string): Promise<boolean> {
  const [r] = await db.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1);
  return !!r;
}

export type NewStudent = {
  name: string;
  phone: string | null;
  school: string | null;
  grade: string | null;
  password: string;
  mustChangePassword: boolean;
  classId: string;
  status: "pending" | "active";
};

/**
 * Tạo học sinh + membership trong một giao dịch. Băm mật khẩu đúng một lần (trước vòng thử lại);
 * gặp lỗi unique (đụng mã học sinh do tạo song song) thì thử lại tối đa 3 lần.
 * Ném `phone_exists` nếu SĐT trùng.
 */
export async function createStudent(
  db: Db,
  input: NewStudent,
  now: Date,
  nextCode: (db: Db) => Promise<string> = nextStudentCode,
): Promise<{ id: string; username: string }> {
  const passwordHash = await hashPassword(input.password);
  let lastErr: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      return await db.transaction(async (tx) => {
        const username = await nextCode(tx as unknown as Db);
        const [u] = await tx
          .insert(users)
          .values({
            role: "student",
            username,
            displayName: input.name,
            passwordHash,
            mustChangePassword: input.mustChangePassword,
            phone: input.phone,
            school: input.school,
            grade: input.grade,
          })
          .returning({ id: users.id });
        await tx.insert(classMembers).values({
          classId: input.classId,
          userId: u!.id,
          status: input.status,
          requestedAt: now,
          decidedAt: input.status === "active" ? now : null,
        });
        return { id: u!.id, username };
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      lastErr = e;
      if (input.phone && (await phoneTaken(db, input.phone))) throw new Error("phone_exists");
    }
  }
  throw lastErr;
}


/** Trường văn bản tuỳ chọn: chuỗi rỗng/null/undefined -> null; không phải chuỗi hoặc quá dài -> "invalid". */
export function parseOptText(v: unknown, max: number): string | null | "invalid" {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return "invalid";
  const t = stripInvisible(v);
  if ([...t].length > max) return "invalid";
  return t || null;
}
