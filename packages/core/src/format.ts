import { z } from "zod";
import { CATALOG_MAX_DEPTH, CATALOG_TITLE_MAX, trackFromLabel } from "./catalog";
import { BlockSchema, type Block } from "./content";
import { RUBRIC_MAX_STEPS, RubricStepSchema, rubricTotal } from "./essay";

export const EXAM_FORMAT = "ttc-exam/v1" as const;
export const MAX_QUESTIONS = 200;
export const DEFAULT_TF_SCALE: [number, number, number, number] = [0.1, 0.25, 0.5, 1];

const Blocks = z.array(BlockSchema);

/** Liên kết video bài giải: chỉ nhận `https:` (mọi host); `javascript:`, `data:`, `http:` bị từ chối. */
const HttpsUrl = z.string().refine((v) => {
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}, "videoUrl phải là địa chỉ https");

const common = {
  number: z.number().int().min(1),
  groupId: z.string().min(1).nullable().optional(),
  content: Blocks,
  solution: Blocks.optional(),
  videoUrl: HttpsUrl.nullable().optional(),
  tags: z.array(z.string()).optional(),
  level: z.string().optional(),
  points: z.number().positive().optional(),
};

export const McqSchema = z.object({
  ...common,
  type: z.literal("mcq"),
  choices: z.array(Blocks).length(4),
  answer: z.enum(["A", "B", "C", "D"]),
});

export const TrueFalseSchema = z.object({
  ...common,
  type: z.literal("true_false"),
  statements: z.array(Blocks).length(4),
  answer: z.array(z.boolean()).length(4),
});

export const ShortAnswerSchema = z.object({
  ...common,
  type: z.literal("short_answer"),
  answer: z.string().min(1),
  accept: z.array(z.string()).optional(),
});

export const EssaySchema = z.object({
  ...common,
  type: z.literal("essay"),
  rubric: z.array(RubricStepSchema).min(1).max(RUBRIC_MAX_STEPS),
});

export const QuestionSchema = z.discriminatedUnion("type", [McqSchema, TrueFalseSchema, ShortAnswerSchema, EssaySchema]);

export const GroupSchema = z.object({ id: z.string().min(1), content: Blocks });

export const ExamMetaSchema = z.object({
  title: z.string().min(1),
  code: z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/),
  durationMinutes: z.number().int().positive().optional(),
  tags: z.array(z.string()).optional(),
  description: z.string().optional(),
  scale: z.number().positive().nullable().optional(),
  tfScale: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  /** Đường dẫn gợi ý trong thư viện: khối, rồi tên các cấp mục. */
  catalog: z.array(z.string().trim().min(1).max(CATALOG_TITLE_MAX)).min(2).max(CATALOG_MAX_DEPTH + 1)
    .superRefine((path, ctx) => {
      if (path[0] !== undefined && trackFromLabel(path[0]) === null) {
        ctx.addIssue({ code: "custom", path: [0], message: "phải là một khối: Toán 10, Toán 11, Toán 12, THPTQG, HSA" });
      }
    })
    .optional(),
});

export const ExamBundleSchema = z.object({
  format: z.literal(EXAM_FORMAT),
  exam: ExamMetaSchema,
  groups: z.array(GroupSchema),
  questions: z.array(QuestionSchema).min(1).max(MAX_QUESTIONS),
});

export type QuestionInput = z.infer<typeof QuestionSchema>;
export type McqQuestion = z.infer<typeof McqSchema>;
export type TrueFalseQuestion = z.infer<typeof TrueFalseSchema>;
export type ShortAnswerQuestion = z.infer<typeof ShortAnswerSchema>;
export type EssayQuestion = z.infer<typeof EssaySchema>;
export type ExamBundle = z.infer<typeof ExamBundleSchema>;
export type Issue = { path: string; message: string };

export type ValidateResult = { ok: true; bundle: ExamBundle } | { ok: false; issues: Issue[] };

/** Nối path của zod thành dạng `a.b[0].c`. */
export function formatPath(path: ReadonlyArray<PropertyKey>): string {
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`;
    else out += out ? `.${String(seg)}` : String(seg);
  }
  return out;
}

/** Chuẩn hoá mọi chuỗi (giá trị, không phải khoá) sang Unicode NFC. */
export function normalizeNfc<T>(v: T): T {
  if (typeof v === "string") return v.normalize("NFC") as T;
  if (Array.isArray(v)) return v.map((x) => normalizeNfc(x)) as T;
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) o[k] = normalizeNfc(val);
    return o as T;
  }
  return v;
}

function semanticIssues(b: ExamBundle): Issue[] {
  const issues: Issue[] = [];
  const groupIds = new Set<string>();
  b.groups.forEach((g, i) => {
    if (groupIds.has(g.id)) issues.push({ path: `groups[${i}].id`, message: `trùng id nhóm "${g.id}"` });
    groupIds.add(g.id);
  });
  const seen = new Set<number>();
  b.questions.forEach((q, i) => {
    if (seen.has(q.number)) issues.push({ path: `questions[${i}].number`, message: `trùng số câu ${q.number}` });
    seen.add(q.number);
    if (q.type === "essay" && q.points !== undefined && Math.abs(q.points - rubricTotal(q.rubric)) > 1e-6) {
      issues.push({ path: `questions[${i}].points`, message: "phải bằng tổng điểm các bước của thang chấm" });
    }
    if (q.groupId != null && !groupIds.has(q.groupId)) {
      issues.push({ path: `questions[${i}].groupId`, message: `nhóm "${q.groupId}" không tồn tại` });
    }
  });
  return issues;
}

export function validateBundle(input: unknown): ValidateResult {
  const parsed = ExamBundleSchema.safeParse(normalizeNfc(input));
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({ path: formatPath(i.path), message: i.message })),
    };
  }
  const issues = semanticIssues(parsed.data);
  if (issues.length) return { ok: false, issues };
  return { ok: true, bundle: parsed.data };
}

export function examBundleJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(ExamBundleSchema) as Record<string, unknown>;
}

function srcsOf(blocks: Block[] | undefined, out: string[]) {
  for (const b of blocks ?? []) if (b.type === "image") out.push(b.src);
}

/** Mọi `src` của block ảnh trong bundle, theo thứ tự xuất hiện (không loại trùng). */
export function collectImageSrcs(bundle: ExamBundle): string[] {
  const out: string[] = [];
  for (const g of bundle.groups) srcsOf(g.content, out);
  for (const q of bundle.questions) {
    srcsOf(q.content, out);
    srcsOf(q.solution, out);
    if (q.type === "mcq") q.choices.forEach((c) => srcsOf(c, out));
    if (q.type === "true_false") q.statements.forEach((c) => srcsOf(c, out));
  }
  return out;
}
