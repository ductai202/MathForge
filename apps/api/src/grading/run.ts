import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { AI_ERROR_MESSAGES, type AiErrorCode, type Block, type EssayRef, type EssayReviewView, type RubricStep } from "@ttc/core";
import type { Db } from "../db/client";
import { assets, assignments, attemptAnswers, attempts, essayImages, essayReviews, questionGroups, questions } from "../db/schema";
import { essayReview } from "../essays/review";
import { overlayRevisions } from "../exams/revisions";
import { gradePrompt, blocksToText, SYSTEM_PROMPT } from "./prompt";
import { PROVIDERS } from "./providers";
import { redact, TIMEOUT_MS, type GradeInput } from "./providers/types";
import { publicHttpsOrigin, signedImageUrl, type AiContext, type AiSecrets } from "./secrets";
import { aiAvailable, providerConfig } from "./settings";

/** Một lần chạy "running" coi là bỏ dở sau khoảng này; phải dài hơn thời gian tối đa của một lần gọi nhà cung cấp. */
export const runningStaleMs = (maxRetries: number) => TIMEOUT_MS * (maxRetries + 1) + 30_000;

/**
 * Nơi DUY NHẤT dựng payload gửi AI. Chỉ đọc: câu hỏi, đoạn dẫn, thang chấm, lời giải, chữ học sinh gõ và id ảnh.
 * Không đọc bảng người dùng, lớp hay khách, nên không thể lọt tên, SĐT, lớp hay id học sinh vào payload.
 */
export async function buildGradeInput(
  db: Db,
  ref: EssayRef,
  deps: { secrets: AiSecrets; origin: string | null; now: Date },
): Promise<{ ok: true; input: GradeInput } | { ok: false; code: "image_url_not_public" }> {
  const [r] = await db
    .select({ q: questions, group: questionGroups.content, examRevision: attempts.examRevision })
    .from(attempts)
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .innerJoin(questions, and(eq(questions.examId, assignments.examId), eq(questions.number, ref.number)))
    .leftJoin(questionGroups, eq(questionGroups.id, questions.groupId))
    .where(eq(attempts.id, ref.attemptId))
    .limit(1);
  const [saved] = await db
    .select({ response: attemptAnswers.response })
    .from(attemptAnswers)
    .where(and(eq(attemptAnswers.attemptId, ref.attemptId), eq(attemptAnswers.questionNumber, ref.number)))
    .limit(1);
  const imgs = await db
    .select({ id: essayImages.id })
    .from(essayImages)
    .where(and(eq(essayImages.attemptId, ref.attemptId), eq(essayImages.questionNumber, ref.number)))
    .orderBy(asc(essayImages.position));
  if (!r) throw new Error("essay question not found");
  const [q] = await overlayRevisions(db, [r.q], r.examRevision);

  const group = r.group == null ? null : blocksToText(r.group as Block[], deps.origin);
  const question = blocksToText(q!.content as Block[], deps.origin, { firstImage: (group?.imageUrls.length ?? 0) + 1 });
  const solution = q!.solution == null ? null : blocksToText(q!.solution as Block[], deps.origin, { images: false });
  const rubric = (q!.rubric as RubricStep[] | null) ?? [];
  const questionImageUrls = [...(group?.imageUrls ?? []), ...question.imageUrls];
  const ids = [...(group?.imageIds ?? []), ...question.imageIds];
  const mimeRows = ids.length ? await db.select({ id: assets.id, mime: assets.mime }).from(assets).where(inArray(assets.id, ids)) : [];
  const questionImageMimes = ids.map((i) => mimeRows.find((m) => m.id === i)?.mime ?? "");

  if ((questionImageUrls.length > 0 || imgs.length > 0) && !deps.origin) return { ok: false, code: "image_url_not_public" };

  const answerImageUrls: string[] = [];
  for (const i of imgs) answerImageUrls.push(signedImageUrl(deps.origin!, i.id, await deps.secrets.signImage(i.id, deps.now)));
  const resp = saved?.response as { essay?: unknown } | null | undefined;
  const answerText = typeof resp?.essay === "string" ? resp.essay : "";

  return {
    ok: true,
    input: {
      system: SYSTEM_PROMPT,
      text: gradePrompt({
        question: question.text,
        group: group?.text ?? null,
        rubric,
        solution: solution?.text ?? null,
        answerText,
        answerImageCount: answerImageUrls.length,
      }),
      questionImageUrls,
      questionImageMimes,
      answerImageUrls,
      maxes: rubric.map((s) => s.points),
    },
  };
}

export type RunError = "not_found" | "ai_not_configured" | "ai_disabled" | "no_key" | "model_required" | "ai_running" | "already_confirmed";

export async function runAiGrade(
  db: Db,
  teacherId: string,
  ref: EssayRef,
  ctx: { ai: AiContext; requestOrigin: string; now: () => Date },
): Promise<{ view: EssayReviewView } | { error: RunError }> {
  const { secrets } = ctx.ai;
  const available = await aiAvailable(db, secrets, teacherId);
  const current = await essayReview(db, teacherId, ref, { available });
  if (!current) return { error: "not_found" };
  if (current.review.status === "confirmed") return { error: "already_confirmed" };
  const now = ctx.now();
  const staleBefore = new Date(now.getTime() - runningStaleMs(ctx.ai.maxRetries));
  const [row] = await db
    .select({ s: essayReviews.aiStatus, at: essayReviews.aiRequestedAt })
    .from(essayReviews)
    .where(and(eq(essayReviews.attemptId, ref.attemptId), eq(essayReviews.questionNumber, ref.number)));
  if (row?.s === "running" && row.at && row.at > staleBefore) return { error: "ai_running" };

  if (!secrets) return { error: "ai_not_configured" };
  const cfg = await providerConfig(db, secrets, teacherId);

  const key = and(eq(essayReviews.attemptId, ref.attemptId), eq(essayReviews.questionNumber, ref.number));
  // Kết quả muộn không được ghi đè: dòng phải còn chờ chấm và vẫn là lần chạy này (không bị lần chạy sau thay thế).
  const mine = () => and(key, sql`${essayReviews.status} = 'pending'`, eq(essayReviews.aiStatus, "running"), eq(essayReviews.aiRequestedAt, now));
  const store = async (e: { code: AiErrorCode; claimed?: boolean; apiKey?: string; message?: string; refused?: boolean; model?: string | null; provider?: string | null }) => {
    await db
      .update(essayReviews)
      .set({
        aiStatus: e.refused ? "refused" : "error",
        aiSteps: null,
        aiNote: null,
        aiErrorCode: e.code,
        aiErrorMessage: redact(e.message ?? AI_ERROR_MESSAGES[e.code], e.apiKey ?? "").slice(0, 500),
        aiProvider: e.provider ?? null,
        aiModel: e.model ?? null,
        aiFinishedAt: ctx.now(),
      })
      .where(e.claimed === false ? and(key, sql`${essayReviews.status} = 'pending'`) : mine());
  };
  const reply = async () => {
    const view = await essayReview(db, teacherId, ref, { available });
    return view ? { view } : { error: "not_found" as const };
  };

  if ("error" in cfg) {
    if (cfg.error !== "key_unreadable") return { error: cfg.error };
    await store({ code: "key_unreadable", claimed: false });
    return reply();
  }

  // Một lần bấm tại một thời điểm: chỉ dòng chưa chạy (hoặc chạy quá 2 phút) mới đổi được sang running.
  const claimed = await db
    .update(essayReviews)
    .set({
      aiStatus: "running", aiRequestedAt: now, aiSteps: null, aiNote: null, aiErrorCode: null, aiErrorMessage: null,
      aiProvider: cfg.provider, aiModel: cfg.model, aiFinishedAt: null,
    })
    .where(and(key, sql`${essayReviews.status} = 'pending'`, sql`(${essayReviews.aiStatus} <> 'running' or ${essayReviews.aiRequestedAt} < ${staleBefore})`))
    .returning({ n: essayReviews.questionNumber });
  if (claimed.length === 0) return { error: "ai_running" };

  try {
    const origin = publicHttpsOrigin(ctx.ai.publicOrigin ?? ctx.requestOrigin);
    const built = await buildGradeInput(db, ref, { secrets, origin, now });
    if (!built.ok) {
      await store({ code: built.code, provider: cfg.provider, model: cfg.model });
      return reply();
    }
    const result = await PROVIDERS[cfg.provider].grade(built.input, {
      apiKey: cfg.apiKey, model: cfg.model, fetch: ctx.ai.fetch, maxRetries: ctx.ai.maxRetries, timeoutMs: TIMEOUT_MS,
    });
    if (result.ok) {
      await db
        .update(essayReviews)
        .set({
          aiStatus: "suggested", aiSteps: result.output.steps, aiNote: result.output.note || null, aiProvider: cfg.provider,
          aiModel: result.model, aiErrorCode: null, aiErrorMessage: null, aiFinishedAt: ctx.now(),
        })
        .where(mine());
    } else {
      console.warn("ai_grade_failed", { provider: cfg.provider, code: result.error.code, status: result.error.status });
      await store({ code: result.error.code, apiKey: cfg.apiKey, message: result.error.message, refused: result.error.code === "refused", provider: cfg.provider, model: cfg.model });
    }
  } catch {
    // Không để dòng kẹt ở `running`; không log nội dung lỗi (có thể chứa payload).
    console.warn("ai_grade_failed", { provider: cfg.provider, code: "provider_error" });
    await store({ code: "provider_error", provider: cfg.provider, model: cfg.model });
  }
  return reply();
}

