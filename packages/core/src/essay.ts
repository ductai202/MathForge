import { z } from "zod";

export const ESSAY_MAX_IMAGES = 4;
export const ESSAY_IMAGE_MAX_EDGE = 1600;
export const ESSAY_IMAGE_MAX_BYTES = 1_500_000;
/** Trần cho cả một bài làm (mọi câu) và số ảnh một học sinh được tải lên trong 24 giờ. */
export const ESSAY_ATTEMPT_MAX_IMAGES = 12;
export const ESSAY_ATTEMPT_MAX_BYTES = 8_000_000;
export const ESSAY_DAILY_MAX_UPLOADS = 60;
export const ESSAY_TEXT_MAX = 5000;
export const RUBRIC_MAX_STEPS = 10;
export const POINT_STEP = 0.25;
export const ESSAY_COMMENT_MAX = 1000;

export function isQuarter(x: number): boolean {
  return Number.isFinite(x) && Math.abs(x * 4 - Math.round(x * 4)) < 1e-9;
}

export function roundQuarter(x: number): number {
  return Math.round(x * 4) / 4;
}

export const RubricStepSchema = z.object({
  text: z.string().trim().min(1).max(500),
  points: z.number().positive().max(100).refine(isQuarter, "điểm phải là bội của 0,25"),
});
export type RubricStep = z.infer<typeof RubricStepSchema>;

export function rubricTotal(r: RubricStep[]): number {
  return Math.round(r.reduce((s, x) => s + x.points, 0) * 1e6) / 1e6;
}

export const AI_PROVIDERS = ["claude", "openai", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  claude: "Claude (Anthropic)",
  openai: "OpenAI",
  gemini: "Gemini (Google)",
};
/** OpenAI và Gemini để trống: thầy tự nhập tên model. */
export const DEFAULT_AI_MODELS: Record<AiProvider, string | null> = { claude: "claude-opus-5-5", openai: null, gemini: null };
export const AI_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

export type AiStep = { points: number; reason: string; uncertain: boolean };
export type AiGrade = { steps: AiStep[]; note: string };

/** Kiểm đầu ra của AI theo thang chấm của câu: đúng số bước, điểm trong [0, max], rồi làm tròn 0,25. */
export function aiGradeSchema(maxes: number[]): z.ZodType<AiGrade> {
  return z
    .object({
      steps: z
        .array(
          z.object({
            points: z.number().finite(),
            reason: z.string().transform((s) => s.trim().slice(0, 500)),
            uncertain: z.boolean(),
          }),
        )
        .length(maxes.length),
      note: z.string().max(2000).transform((s) => s.trim().slice(0, 1000)),
    })
    .superRefine((v, ctx) => {
      v.steps.forEach((s, i) => {
        if (s.points < 0 || s.points > maxes[i]!) {
          ctx.addIssue({ code: "custom", path: ["steps", i, "points"], message: `điểm phải trong khoảng 0 đến ${maxes[i]}` });
        }
      });
    })
    .transform((v) => ({
      steps: v.steps.map((s, i) => ({ ...s, points: Math.min(maxes[i]!, Math.max(0, roundQuarter(s.points))) })),
      note: v.note,
    })) as unknown as z.ZodType<AiGrade>;
}

export const AI_GRADE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["steps", "note"],
  properties: {
    steps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["points", "reason", "uncertain"],
        properties: { points: { type: "number" }, reason: { type: "string" }, uncertain: { type: "boolean" } },
      },
    },
    note: { type: "string" },
  },
};

export const AI_ERROR_CODES = [
  "auth_failed", "rate_limited", "bad_request", "provider_error", "timeout", "network",
  "refused", "bad_output", "image_url_not_public", "key_unreadable",
] as const;
export type AiErrorCode = (typeof AI_ERROR_CODES)[number];

export const AI_ERROR_MESSAGES: Record<AiErrorCode, string> = {
  auth_failed: "Key không hợp lệ hoặc hết quyền. Kiểm tra lại key ở Cài đặt AI.",
  rate_limited: "Nhà cung cấp AI đang giới hạn số lần gọi hoặc hết hạn mức. Đợi một lúc rồi thử lại.",
  bad_request: "Nhà cung cấp AI không nhận yêu cầu này. Kiểm tra tên model ở Cài đặt AI.",
  provider_error: "Nhà cung cấp AI đang lỗi. Thử lại sau hoặc chấm tay.",
  timeout: "AI trả lời quá lâu. Thử lại hoặc chấm tay.",
  network: "Không kết nối được tới nhà cung cấp AI. Thử lại sau.",
  refused: "AI từ chối chấm bài này. Thầy chấm tay.",
  bad_output: "AI trả về kết quả không đúng định dạng. Thử lại hoặc chấm tay.",
  image_url_not_public: "Máy chủ chưa có địa chỉ công khai https nên AI không tải được ảnh.",
  key_unreadable: "Không đọc được key đã lưu. Thầy nhập lại key.",
};
