import { normalizePhone, type RosterCheck, type RosterRow } from "@ttc/core";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { classMembers, users } from "../db/schema";
import { stripInvisible } from "../util";

/** Giới hạn độ dài họ tên, dùng chung cho `POST /classes/:id/students` và kiểm tra danh sách. */
export const STUDENT_NAME_MAX = 200;

/**
 * Kiểm tra danh sách nhập (không tạo tài khoản, không băm mật khẩu). Đúng 2 truy vấn:
 * `users where phone in (…)` và `class_members where class_id = … and user_id in (…)`.
 * Thứ tự kiểm tra mỗi dòng: thiếu tên → tên quá dài → SĐT sai → trùng trong file → đã trong lớp → SĐT đã có tài khoản → ok.
 */
export async function checkRoster(db: Db, classId: string, rows: RosterRow[]): Promise<RosterCheck[]> {
  const phones = rows.map((r) => (r.phone && r.phone.trim() ? normalizePhone(r.phone) : null));
  const distinct = [...new Set(phones.filter((p): p is string => !!p))];
  const owners = distinct.length
    ? await db
        .select({ id: users.id, phone: users.phone, username: users.username, role: users.role })
        .from(users)
        .where(inArray(users.phone, distinct))
    : [];
  const byPhone = new Map(owners.map((u) => [u.phone!, u]));
  const ownerIds = owners.map((u) => u.id);
  const members = ownerIds.length
    ? await db
        .select({ userId: classMembers.userId, status: classMembers.status })
        .from(classMembers)
        .where(and(eq(classMembers.classId, classId), inArray(classMembers.userId, ownerIds)))
    : [];
  // Học sinh đang chờ duyệt cũng coi là "đã trong lớp"; bị từ chối thì không.
  const inClass = new Set(members.filter((m) => m.status !== "rejected").map((m) => m.userId));

  const firstSeen = new Map<string, number>();
  return rows.map((r, index): RosterCheck => {
    const phone = phones[index] ?? null;
    const name = stripInvisible(r.name);
    if (!name) return { index, status: "error", phone, error: "missing_name" };
    if (name.length > STUDENT_NAME_MAX) return { index, status: "error", phone, error: "name_too_long" };
    if (r.phone && r.phone.trim() && !phone) return { index, status: "error", phone: null, error: "invalid_phone" };
    if (!phone) return { index, status: "ok", phone: null };
    const dup = firstSeen.get(phone);
    if (dup !== undefined) return { index, status: "error", phone, error: "duplicate_in_file", dupOf: dup };
    firstSeen.set(phone, index);
    const owner = byPhone.get(phone);
    if (owner && owner.role === "student" && inClass.has(owner.id)) {
      return { index, status: "already_member", phone, username: owner.username };
    }
    if (owner) return { index, status: "error", phone, error: "phone_exists", username: owner.username };
    return { index, status: "ok", phone };
  });
}

/** Đọc `rows` từ body: mảng các object có `name` là chuỗi, các trường khác là chuỗi hoặc vắng. Sai dạng trả null. */
export function parseRosterRows(v: unknown): RosterRow[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: RosterRow[] = [];
  for (const r of v) {
    if (typeof r !== "object" || r === null || Array.isArray(r)) return null;
    const o = r as Record<string, unknown>;
    if (typeof o.name !== "string") return null;
    const row: RosterRow = { name: o.name };
    for (const k of ["phone", "school", "grade"] as const) {
      const x = o[k];
      if (x === undefined || x === null) continue;
      if (typeof x !== "string") return null;
      row[k] = x;
    }
    out.push(row);
  }
  return out;
}
