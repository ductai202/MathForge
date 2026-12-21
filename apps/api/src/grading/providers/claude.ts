import Anthropic from "@anthropic-ai/sdk";
import { AI_ERROR_MESSAGES, AI_GRADE_JSON_SCHEMA } from "@ttc/core";
import { fail, httpError, MAX_OUTPUT_TOKENS, parseGrade, redact, type GradingProvider, type ProviderConfig, type ProviderError } from "./types";

/** Model có hỗ trợ `fallbacks` phía máy chủ; model khác không gửi trường này (có thể bị 400). */
const FALLBACK_OK = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"]);

const clientOf = (cfg: ProviderConfig) =>
  new Anthropic({ apiKey: cfg.apiKey, fetch: cfg.fetch, maxRetries: cfg.maxRetries, timeout: cfg.timeoutMs });

function sdkError(e: unknown, apiKey: string): ProviderError {
  const detail = redact(e instanceof Error ? e.message : "", apiKey);
  if (e instanceof Anthropic.APIConnectionTimeoutError) return { code: "timeout", message: AI_ERROR_MESSAGES.timeout };
  if (e instanceof Anthropic.APIConnectionError) return { code: "network", message: AI_ERROR_MESSAGES.network };
  if (e instanceof Anthropic.APIError && typeof e.status === "number") {
    // `e.message` của SDK có dạng "401 {json}": lấy phần thân, đã che key trong httpError.
    const inner = (e.error as { error?: { message?: unknown } } | undefined)?.error?.message;
    return httpError(e.status, typeof inner === "string" ? inner : detail, apiKey);
  }
  return { code: "provider_error", message: AI_ERROR_MESSAGES.provider_error };
}

export const claude: GradingProvider = {
  id: "claude",
  async grade(input, cfg) {
    const client = clientOf(cfg);
    const img = (url: string) => ({ type: "image" as const, source: { type: "url" as const, url } });
    try {
      const res = await client.beta.messages.create({
        model: cfg.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        ...(FALLBACK_OK.has(cfg.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        output_config: { effort: "high", format: { type: "json_schema", schema: AI_GRADE_JSON_SCHEMA } },
        system: input.system,
        messages: [
          {
            role: "user",
            content: [...input.questionImageUrls.map(img), { type: "text", text: input.text }, ...input.answerImageUrls.map(img)],
          },
        ],
      });
      if (res.stop_reason === "refusal") {
        const cat = res.stop_details?.category;
        return fail("refused", cat ? ` (${cat})` : "");
      }
      if (res.stop_reason === "max_tokens") return fail("bad_output", " (AI trả lời bị cắt)");
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      const parsed = parseGrade(text, input.maxes);
      return parsed.ok ? { ok: true, output: parsed.output, model: res.model } : parsed;
    } catch (e) {
      return { ok: false, error: sdkError(e, cfg.apiKey) };
    }
  },
  async ping(cfg) {
    try {
      await clientOf(cfg).models.retrieve(cfg.model);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: sdkError(e, cfg.apiKey) };
    }
  },
};
