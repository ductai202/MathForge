import {
  boolean,
  check,
  customType,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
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
