import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  foreignKey,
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
    /** Đường dẫn gợi ý trong thư viện lúc nhập đề (`exam.catalog`). */
    catalogPath: text("catalog_path").array(),
    /** Tăng mỗi khi nội dung/đáp án câu hỏi thay đổi sau khi đã có bài làm; attempt ghim bản này lúc bắt đầu. */
    revision: integer("revision").notNull().default(1),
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
    /** Null cho câu tự luận (không có đáp án máy chấm); xem questions_essay_fields_check. */
    answer: jsonb("answer"),
    /** Thang chấm theo bước, chỉ có ở câu tự luận: [{ text, points }]. */
    rubric: jsonb("rubric"),
    accept: jsonb("accept"),
    solution: jsonb("solution"),
    videoUrl: text("video_url"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    level: text("level"),
    points: numeric("points", { mode: "number" }).notNull().default(1),
    /** Chữ đã bỏ dấu để tìm trong ngân hàng câu hỏi; null cho tới khi backfill. */
    searchText: text("search_text"),
  },
  (t) => [
    unique("questions_exam_number").on(t.examId, t.number),
    index("questions_tags_gin").using("gin", t.tags),
    check("questions_type_check", sql`${t.type} in ('mcq','true_false','short_answer','essay')`),
    check(
      "questions_essay_fields_check",
      sql`(${t.type} = 'essay') = (${t.rubric} is not null) and (${t.type} = 'essay') = (${t.answer} is null)`,
    ),
  ],
);

/** Bản chụp nội dung cũ của câu hỏi (copy-on-write): attempt ghim `exam_revision` R dùng dòng có `last_revision` nhỏ nhất >= R. */
export const questionRevisions = pgTable(
  "question_revisions",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    lastRevision: integer("last_revision").notNull(),
    content: jsonb("content").notNull(),
    choices: jsonb("choices"),
    statements: jsonb("statements"),
    answer: jsonb("answer"),
    accept: jsonb("accept"),
    solution: jsonb("solution"),
    replacedAt: ts("replaced_at").notNull().defaultNow(),
    replacedBy: uuid("replaced_by").references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.lastRevision] }),
    check("question_revisions_last_check", sql`${t.lastRevision} >= 1`),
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
  /** Khối của lớp; null = chưa chọn, chưa thấy thư viện. */
  grade: text("grade"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [check("classes_grade_check", sql`${t.grade} is null or ${t.grade} in ('10','11','12','hsa')`)]);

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
    /** 'students': giao cho lớp/học sinh qua assignment_targets. 'guests' / 'library': assignment ẩn của một link khách / một mục thư viện, không có target. */
    audience: text("audience").notNull().default("students"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("assignments_mode_check", sql`${t.mode} in ('test','practice')`),
    check("assignments_reveal_check", sql`${t.reveal} in ('after_submit','after_due','never')`),
    check("assignments_audience_check", sql`${t.audience} in ('students','guests','library')`),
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
    /** Chủ sở hữu: đúng một trong `studentId` / `guestId` khác null (attempts_owner_check). */
    studentId: uuid("student_id").references(() => users.id),
    guestId: uuid("guest_id").references((): AnyPgColumn => guests.id, { onDelete: "cascade" }),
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
    /** Phiên bản đề lúc học sinh bắt đầu làm bài; mọi chỗ đọc câu hỏi của bài này đều đi qua bản ghim. */
    examRevision: integer("exam_revision").notNull().default(1),
  },
  (t) => [
    unique("attempts_assignment_student_no").on(t.assignmentId, t.studentId, t.attemptNo),
    uniqueIndex("attempts_one_open")
      .on(t.assignmentId, t.studentId)
      .where(sql`${t.status} = 'in_progress'`),
    index("attempts_student_idx").on(t.studentId),
    uniqueIndex("attempts_one_per_guest").on(t.guestId).where(sql`${t.guestId} is not null`),
    check("attempts_status_check", sql`${t.status} in ('in_progress','submitted','awaiting_review')`),
    check("attempts_owner_check", sql`(${t.studentId} is null) <> (${t.guestId} is null)`),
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

/** Ảnh bài làm tự luận (JPEG, tối đa 4 ảnh mỗi câu); blob nằm ở R2 và tính vào hạn mức lưu trữ. */
export const essayImages = pgTable(
  "essay_images",
  {
    id: id(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    questionNumber: integer("question_number").notNull(),
    position: integer("position").notNull(),
    r2Key: text("r2_key").notNull().unique(),
    bytes: integer("bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("essay_images_slot").on(t.attemptId, t.questionNumber, t.position),
    index("essay_images_attempt_idx").on(t.attemptId, t.questionNumber),
    check("essay_images_position_check", sql`${t.position} between 1 and 4`),
    check("essay_images_size_check", sql`${t.bytes} > 0 and ${t.width} between 1 and 1600 and ${t.height} between 1 and 1600`),
  ],
);

/** Chấm tay (và đề xuất của AI) cho từng câu tự luận của từng bài làm. Điểm chính thức chỉ có khi `status = 'confirmed'`. */
export const essayReviews = pgTable(
  "essay_reviews",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    questionNumber: integer("question_number").notNull(),
    status: text("status").notNull().default("pending"),
    /** Điểm giáo viên chốt cho từng bước của thang chấm. */
    steps: jsonb<number[] | null>("steps"),
    points: numeric("points", { mode: "number" }),
    comment: text("comment"),
    confirmedBy: uuid("confirmed_by").references(() => users.id),
    confirmedAt: ts("confirmed_at"),
    aiStatus: text("ai_status").notNull().default("none"),
    aiProvider: text("ai_provider"),
    aiModel: text("ai_model"),
    aiSteps: jsonb<{ points: number; reason: string; uncertain: boolean }[] | null>("ai_steps"),
    aiNote: text("ai_note"),
    aiErrorCode: text("ai_error_code"),
    aiErrorMessage: text("ai_error_message"),
    aiRequestedAt: ts("ai_requested_at"),
    aiFinishedAt: ts("ai_finished_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.questionNumber] }),
    index("essay_reviews_status_idx").on(t.status, t.createdAt),
    check("essay_reviews_status_check", sql`${t.status} in ('pending','confirmed')`),
    check("essay_reviews_ai_status_check", sql`${t.aiStatus} in ('none','running','suggested','error','refused')`),
    check("essay_reviews_confirmed_check", sql`(${t.status} = 'confirmed') = (${t.points} is not null and ${t.confirmedAt} is not null)`),
    check("essay_reviews_ai_check", sql`(${t.aiStatus} = 'suggested') = (${t.aiSteps} is not null)`),
  ],
);

/** Cài đặt AI chấm bài của giáo viên. */
export const teacherAiSettings = pgTable(
  "teacher_ai_settings",
  {
    teacherId: uuid("teacher_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    provider: text("provider"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [check("teacher_ai_settings_provider_check", sql`${t.provider} is null or ${t.provider} in ('claude','openai','gemini')`)],
);

/** Key AI của giáo viên, mã hoá AES-GCM (AAD teacherId:provider). Không bao giờ trả về trình duyệt. */
export const teacherAiKeys = pgTable(
  "teacher_ai_keys",
  {
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    keyEnc: text("key_enc"),
    keyLast4: text("key_last4"),
    model: text("model"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.teacherId, t.provider] }),
    check("teacher_ai_keys_provider_check", sql`${t.provider} in ('claude','openai','gemini')`),
    check("teacher_ai_keys_last4_check", sql`(${t.keyEnc} is null) = (${t.keyLast4} is null)`),
  ],
);

/** Bộ đếm giới hạn tần suất (đăng nhập, đăng ký, quên/đổi mật khẩu). Khoá chỉ chứa băm SHA-256, không có số điện thoại thô. */
export const authThrottle = pgTable("auth_throttle", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: ts("window_start").notNull(),
});

/** Link khách: mỗi link có một assignment ẩn (audience 'guests') mang cấu hình làm bài. */
export const guestLinks = pgTable(
  "guest_links",
  {
    id: id(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id),
    assignmentId: uuid("assignment_id")
      .notNull()
      .unique()
      .references(() => assignments.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    code: text("code").notNull().unique(),
    kind: text("kind").notNull(),
    showAnswers: boolean("show_answers").notNull(),
    expiresAt: ts("expires_at").notNull(),
    lockedAt: ts("locked_at"),
    openCount: integer("open_count").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("guest_links_teacher_idx").on(t.teacherId),
    check("guest_links_kind_check", sql`${t.kind} in ('invite','public')`),
  ],
);

/** Khách làm bài qua link. SĐT đã chuẩn hoá; chỉ trả về cho giáo viên sở hữu link. */
export const guests = pgTable(
  "guests",
  {
    id: id(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => guestLinks.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    grade: text("grade"),
    school: text("school"),
    src: text("src"),
    consentAt: ts("consent_at").notNull(),
    consentText: text("consent_text").notNull(),
    status: text("status").notNull().default("new"),
    callbackRequestedAt: ts("callback_requested_at"),
    contactedAt: ts("contacted_at"),
    resumeTokenHash: text("resume_token_hash").notNull().unique(),
    /** Token trước lần xoay gần nhất: còn dùng được 60 giây sau `prev_resume_rotated_at` (hai lần start gần như đồng thời). */
    prevResumeTokenHash: text("prev_resume_token_hash"),
    prevResumeRotatedAt: ts("prev_resume_rotated_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("guests_link_phone").on(t.linkId, t.phone),
    index("guests_teacher_created_idx").on(t.teacherId, t.createdAt),
    check(
      "guests_status_check",
      sql`${t.status} in ('new','wants_callback','called_enrolled','called_pending')`,
    ),
  ],
);

/** Cài đặt của giáo viên. Thiếu dòng nghĩa là dùng mặc định. */
export const teacherSettings = pgTable("teacher_settings", {
  teacherId: uuid("teacher_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  ctaTitle: text("cta_title"),
  ctaBody: text("cta_body"),
  zaloUrl: text("zalo_url"),
  facebookUrl: text("facebook_url"),
  logoAssetId: uuid("logo_asset_id").references(() => assets.id),
  /** Trộn thứ tự câu (đề có phần thì chỉ trộn trong từng phần). */
  defaultShuffle: boolean("default_shuffle").notNull().default(true),
  /** Trộn phương án A–D của câu trắc nghiệm. */
  defaultShuffleChoices: boolean("default_shuffle_choices").notNull().default(true),
  defaultRevealAfterDue: boolean("default_reveal_after_due").notNull().default(true),
  defaultAutoApprove: boolean("default_auto_approve").notNull().default(false),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Tài liệu của giáo viên: PDF trên R2 hoặc link video. */
export const documents = pgTable(
  "documents",
  {
    id: id(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id),
    title: text("title").notNull(),
    category: text("category").notNull(),
    kind: text("kind").notNull(),
    r2Key: text("r2_key"),
    bytes: integer("bytes"),
    pageCount: integer("page_count"),
    videoUrl: text("video_url"),
    videoMinutes: integer("video_minutes"),
    visibility: text("visibility").notNull(),
    classId: uuid("class_id").references(() => classes.id),
    downloads: integer("downloads").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("documents_teacher_created_idx").on(t.teacherId, t.createdAt),
    index("documents_class_idx").on(t.classId),
    check("documents_kind_check", sql`${t.kind} in ('pdf','video')`),
    check("documents_visibility_check", sql`${t.visibility} in ('class','students','public')`),
    check(
      "documents_kind_fields_check",
      sql`(${t.kind} = 'pdf' and ${t.r2Key} is not null and ${t.bytes} is not null and ${t.videoUrl} is null) or (${t.kind} = 'video' and ${t.videoUrl} is not null and ${t.r2Key} is null)`,
    ),
  ],
);

/** Lớp được mở xem trực tiếp một tài liệu (`visibility = 'class'`). */
export const documentClasses = pgTable(
  "document_classes",
  {
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.classId] }),
    index("document_classes_class_idx").on(t.classId),
  ],
);

/** Cây mục thư viện của giáo viên. Mục con luôn cùng khối với mục cha (FK ghép). */
export const catalogNodes = pgTable(
  "catalog_nodes",
  {
    id: id(),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id),
    parentId: uuid("parent_id"),
    track: text("track").notNull(),
    title: text("title").notNull(),
    searchText: text("search_text").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("catalog_nodes_sibling_title").on(t.teacherId, t.track, t.parentId, t.searchText).nullsNotDistinct(),
    unique("catalog_nodes_id_track").on(t.id, t.track),
    foreignKey({ name: "catalog_nodes_parent_track_fk", columns: [t.parentId, t.track], foreignColumns: [t.id, t.track] })
      .onDelete("restrict"),
    index("catalog_nodes_teacher_track_idx").on(t.teacherId, t.track),
    index("catalog_nodes_parent_idx").on(t.parentId),
    check("catalog_nodes_track_check", sql`${t.track} in ('toan10','toan11','toan12','thptqg','hsa')`),
  ],
);

/** Một đề hoặc một tài liệu đặt trong mục. Đề ôn tập / thi thử có assignment ẩn (audience 'library'). */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: id(),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => catalogNodes.id, { onDelete: "restrict" }),
    examId: uuid("exam_id").references(() => exams.id, { onDelete: "restrict" }),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "cascade" }),
    assignmentId: uuid("assignment_id")
      .unique()
      .references(() => assignments.id, { onDelete: "restrict" }),
    purpose: text("purpose"),
    searchText: text("search_text").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("catalog_items_node_exam").on(t.nodeId, t.examId),
    unique("catalog_items_node_document").on(t.nodeId, t.documentId),
    index("catalog_items_exam_idx").on(t.examId),
    index("catalog_items_document_idx").on(t.documentId),
    check("catalog_items_one_check", sql`(${t.examId} is null) <> (${t.documentId} is null)`),
    check("catalog_items_purpose_check", sql`${t.purpose} is null or ${t.purpose} in ('practice','selftest','graded')`),
    check(
      "catalog_items_kind_check",
      sql`(${t.documentId} is not null and ${t.purpose} is null and ${t.assignmentId} is null) or (${t.examId} is not null and ${t.purpose} is not null and ((${t.purpose} = 'graded') = (${t.assignmentId} is null)))`,
    ),
  ],
);

/** Mục được mở cho lớp (mở một mục là mở cả cây con). */
export const classCatalogAccess = pgTable(
  "class_catalog_access",
  {
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => catalogNodes.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.classId, t.nodeId] }), index("class_catalog_access_node_idx").on(t.nodeId)],
);
