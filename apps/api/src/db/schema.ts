import {
  boolean,
  check,
  customType,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * jsonb không qua cơ chế tự JSON.parse của Drizzle: pg/neon/pglite đã parse jsonb sẵn,
 * nên khi giá trị là chuỗi (vd đáp án "-3") Drizzle sẽ parse lần hai và biến nó thành số -3.
 */
const jsonb = <T = unknown>(name: string) =>
  customType<{ data: T; driverData: unknown }>({
    dataType: () => "jsonb",
    toDriver: (v) => JSON.stringify(v),
    fromDriver: (v) => v as T,
  })(name);

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable(
  "users",
  {
    id: id(),
    role: text("role").notNull(),
    username: text("username").notNull().unique(),
    displayName: text("display_name").notNull(),
    passwordHash: text("password_hash").notNull(),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    disabled: boolean("disabled").notNull().default(false),
    phone: text("phone").unique(),
    school: text("school"),
    grade: text("grade"),
    lastLoginAt: ts("last_login_at"),
    resetRequestedAt: ts("reset_requested_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [check("users_role_check", sql`${t.role} in ('teacher','student')`)],
);

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const apiKeys = pgTable("api_keys", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastUsedAt: ts("last_used_at"),
  revokedAt: ts("revoked_at"),
});

export const assets = pgTable("assets", {
  id: id(),
  sha256: text("sha256").notNull().unique(),
  r2Key: text("r2_key").notNull(),
  mime: text("mime").notNull(),
  bytes: integer("bytes").notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const exams = pgTable(
  "exams",
  {
    id: id(),
    code: text("code").notNull().unique(),
    title: text("title").notNull(),
    description: text("description"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    status: text("status").notNull().default("draft"),
    source: text("source").notNull(),
    durationMinutes: integer("duration_minutes"),
    scale: numeric("scale", { mode: "number" }),
    tfScale: jsonb("tf_scale").$type<number[] | null>(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedAt: ts("published_at"),
  },
  (t) => [
    check("exams_status_check", sql`${t.status} in ('draft','published','archived')`),
    check("exams_source_check", sql`${t.source} in ('web','api','cli')`),
  ],
);

export const questionGroups = pgTable(
  "question_groups",
  {
    id: id(),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    content: jsonb("content").notNull(),
  },
  (t) => [unique("question_groups_exam_key").on(t.examId, t.key)],
);

export const questions = pgTable(
  "questions",
  {
    id: id(),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    groupId: uuid("group_id").references(() => questionGroups.id),
    type: text("type").notNull(),
    content: jsonb("content").notNull(),
    choices: jsonb("choices"),
    statements: jsonb("statements"),
    answer: jsonb("answer").notNull(),
    accept: jsonb("accept"),
    solution: jsonb("solution"),
    videoUrl: text("video_url"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    level: text("level"),
    points: numeric("points", { mode: "number" }).notNull().default(1),
  },
  (t) => [
    unique("questions_exam_number").on(t.examId, t.number),
    check("questions_type_check", sql`${t.type} in ('mcq','true_false','short_answer')`),
  ],
);

export const classes = pgTable("classes", {
  id: id(),
  teacherId: uuid("teacher_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  code: text("code").notNull().unique(),
  selfRegister: boolean("self_register").notNull().default(true),
  archivedAt: ts("archived_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const classMembers = pgTable(
  "class_members",
  {
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    requestedAt: ts("requested_at").notNull().defaultNow(),
    decidedAt: ts("decided_at"),
  },
  (t) => [
    primaryKey({ columns: [t.classId, t.userId] }),
    index("class_members_user_idx").on(t.userId),
    check("class_members_status_check", sql`${t.status} in ('pending','active','rejected')`),
  ],
);

export const assignments = pgTable(
  "assignments",
  {
    id: id(),
    examId: uuid("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "restrict" }),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id),
    mode: text("mode").notNull(),
    durationMinutes: integer("duration_minutes"),
    opensAt: ts("opens_at").notNull(),
    dueAt: ts("due_at"),
    maxAttempts: integer("max_attempts"),
    shuffleQuestions: boolean("shuffle_questions").notNull().default(false),
    shuffleChoices: boolean("shuffle_choices").notNull().default(false),
    reveal: text("reveal").notNull().default("after_submit"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("assignments_mode_check", sql`${t.mode} in ('test','practice')`),
    check("assignments_reveal_check", sql`${t.reveal} in ('after_submit','after_due','never')`),
  ],
);

export const assignmentTargets = pgTable(
  "assignment_targets",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    classId: uuid("class_id").references(() => classes.id),
    studentId: uuid("student_id").references(() => users.id),
  },
  (t) => [
    check(
      "assignment_targets_one_check",
      sql`(${t.classId} is not null and ${t.studentId} is null) or (${t.classId} is null and ${t.studentId} is not null)`,
    ),
    unique("assignment_targets_class_uq").on(t.assignmentId, t.classId),
    unique("assignment_targets_student_uq").on(t.assignmentId, t.studentId),
  ],
);

export const attempts = pgTable(
  "attempts",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id),
    attemptNo: integer("attempt_no").notNull(),
    status: text("status").notNull(),
    startedAt: ts("started_at").notNull(),
    deadlineAt: ts("deadline_at"),
    submittedAt: ts("submitted_at"),
    autoSubmitted: boolean("auto_submitted").notNull().default(false),
    questionOrder: integer("question_order").array().notNull(),
    choiceOrders: jsonb<Record<string, ("A" | "B" | "C" | "D")[]> | null>("choice_orders"),
    score: numeric("score", { mode: "number" }),
    maxScore: numeric("max_score", { mode: "number" }).notNull(),
  },
  (t) => [
    unique("attempts_assignment_student_no").on(t.assignmentId, t.studentId, t.attemptNo),
    uniqueIndex("attempts_one_open")
      .on(t.assignmentId, t.studentId)
      .where(sql`${t.status} = 'in_progress'`),
    index("attempts_student_idx").on(t.studentId),
    check("attempts_status_check", sql`${t.status} in ('in_progress','submitted')`),
  ],
);

export const attemptAnswers = pgTable(
  "attempt_answers",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    questionNumber: integer("question_number").notNull(),
    response: jsonb("response"),
    flagged: boolean("flagged").notNull().default(false),
    checkedAt: ts("checked_at"),
    correct: boolean("correct"),
    points: numeric("points", { mode: "number" }),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.attemptId, t.questionNumber] })],
);

/** Bộ đếm giới hạn tần suất (đăng nhập, đăng ký, quên/đổi mật khẩu). Khoá chỉ chứa băm SHA-256, không có số điện thoại thô. */
export const authThrottle = pgTable("auth_throttle", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: ts("window_start").notNull(),
});
