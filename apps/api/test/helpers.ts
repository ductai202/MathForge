import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../src/auth/password";
import type { Db } from "../src/db/client";
import * as schema from "../src/db/schema";
import {
  assignmentTargets,
  assignments,
  attemptAnswers,
  attempts,
  classMembers,
  classes,
  guestLinks,
  users,
} from "../src/db/schema";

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

let linkSeq = 0;

/**
 * Link khách kèm assignment ẩn (audience 'guests', mode 'test', không có target).
 * `reveal` theo `showAnswers`: bật thì 'after_submit', tắt thì 'never'.
 */
export async function seedGuestLink(
  db: Db,
  teacherId: string,
  opts: {
    examId: string;
    kind?: "invite" | "public";
    showAnswers?: boolean;
    expiresAt?: Date;
    code?: string;
    name?: string;
    durationMinutes?: number | null;
  },
): Promise<{ id: string; code: string; assignmentId: string }> {
  linkSeq++;
  const kind = opts.kind ?? "public";
  const showAnswers = opts.showAnswers ?? false;
  const code = opts.code ?? (kind === "invite" ? `m-seed${String(linkSeq).padStart(4, "0")}` : `link-seed-${linkSeq}`);
  const [a] = await db
    .insert(assignments)
    .values({
      examId: opts.examId,
      teacherId,
      audience: "guests",
      mode: "test",
      durationMinutes: opts.durationMinutes === undefined ? 60 : opts.durationMinutes,
      opensAt: new Date("2026-01-01T00:00:00Z"),
      dueAt: null,
      maxAttempts: 1,
      shuffleQuestions: false,
      shuffleChoices: false,
      reveal: showAnswers ? "after_submit" : "never",
    })
    .returning({ id: assignments.id });
  const [l] = await db
    .insert(guestLinks)
    .values({
      teacherId,
      assignmentId: a!.id,
      name: opts.name ?? `Link ${linkSeq}`,
      code,
      kind,
      showAnswers,
      expiresAt: opts.expiresAt ?? new Date("2099-01-01T00:00:00Z"),
    })
    .returning({ id: guestLinks.id });
  return { id: l!.id, code, assignmentId: a!.id };
}

/** Bài giao thường (audience 'students'), kèm target lớp và/hoặc học sinh nếu có. */
export async function seedAssignment(
  db: Db,
  opts: {
    examId: string;
    teacherId: string;
    mode?: "test" | "practice";
    opensAt?: Date;
    dueAt?: Date | null;
    classId?: string;
    studentIds?: string[];
  },
): Promise<{ id: string }> {
  const [a] = await db
    .insert(assignments)
    .values({
      examId: opts.examId,
      teacherId: opts.teacherId,
      mode: opts.mode ?? "test",
      durationMinutes: 30,
      opensAt: opts.opensAt ?? new Date("2026-01-01T00:00:00Z"),
      dueAt: opts.dueAt ?? null,
      maxAttempts: 5,
    })
    .returning({ id: assignments.id });
  const targets = [
    ...(opts.classId ? [{ assignmentId: a!.id, classId: opts.classId }] : []),
    ...(opts.studentIds ?? []).map((studentId) => ({ assignmentId: a!.id, studentId })),
  ];
  if (targets.length) await db.insert(assignmentTargets).values(targets);
  return { id: a!.id };
}

/** Một attempt (mặc định đã nộp) kèm các dòng attempt_answers. */
export async function seedSubmittedAttempt(
  db: Db,
  opts: {
    assignmentId: string;
    studentId: string;
    attemptNo?: number;
    score: number;
    maxScore: number;
    startedAt?: Date;
    submittedAt: Date;
    status?: "submitted" | "in_progress";
    autoSubmitted?: boolean;
    answers: { number: number; response: unknown; correct: boolean | null; points: number; flagged?: boolean }[];
  },
): Promise<{ id: string }> {
  const status = opts.status ?? "submitted";
  const [a] = await db
    .insert(attempts)
    .values({
      assignmentId: opts.assignmentId,
      studentId: opts.studentId,
      attemptNo: opts.attemptNo ?? 1,
      status,
      startedAt: opts.startedAt ?? new Date(opts.submittedAt.getTime() - 10 * 60_000),
      submittedAt: status === "submitted" ? opts.submittedAt : null,
      autoSubmitted: opts.autoSubmitted ?? false,
      questionOrder: opts.answers.map((x) => x.number),
      score: opts.score,
      maxScore: opts.maxScore,
    })
    .returning({ id: attempts.id });
  if (opts.answers.length) {
    await db.insert(attemptAnswers).values(
      opts.answers.map((x) => ({
        attemptId: a!.id,
        questionNumber: x.number,
        response: x.response as never,
        correct: x.correct,
        points: x.points,
        flagged: x.flagged ?? false,
      })),
    );
  }
  return { id: a!.id };
}

export const j = (r: Response) => r.json() as Promise<any>;

/**
 * PDF giả dài đúng `bytes` byte, bắt đầu bằng `%PDF-1.4\n`. Phần còn lại là dãy byte giả ngẫu nhiên
 * theo `seed` (khác seed thì khác nội dung), đủ để so sánh tải lên/tải về từng byte.
 */
export function minimalPdf(bytes = 1024, seed = 1): Uint8Array {
  const head = new TextEncoder().encode("%PDF-1.4\n");
  const out = new Uint8Array(Math.max(bytes, head.length));
  out.set(head);
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = head.length; i < out.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 255;
  }
  return out;
}
