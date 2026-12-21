import { AI_GRADE_JSON_SCHEMA } from "@ttc/core";
import { errorMessageOf, fail, httpError, MAX_OUTPUT_TOKENS, parseGrade, thrownError, type GradingProvider } from "./types";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const REFUSED = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT", "RECITATION"]);

const modelPath = (model: string) => encodeURIComponent(model.replace(/^models\//, ""));

type GeminiRes = {
  promptFeedback?: { blockReason?: string };
  blockReason?: string;
  candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  modelVersion?: string;
};

export const gemini: GradingProvider = {
  id: "gemini",
  async grade(input, cfg) {
    // Ảnh tải bằng URL https (file_data); nhà cung cấp tự suy ra mime nếu sai, JPEG là mime của ảnh bài làm.
    const img = (url: string, mime: string) => ({ file_data: { mime_type: mime, file_uri: url } });
    const body = {
      systemInstruction: { parts: [{ text: input.system }] },
      contents: [
        {
          role: "user",
          parts: [
            ...input.questionImageUrls.map((u) => img(u, "image/png")),
            { text: input.text },
            ...input.answerImageUrls.map((u) => img(u, "image/jpeg")),
          ],
        },
      ],
      generationConfig: {
        responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: AI_GRADE_JSON_SCHEMA } },
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      },
    };
    let res: Response;
    try {
      res = await cfg.fetch(`${BASE}/models/${modelPath(cfg.model)}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": cfg.apiKey, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    } catch (e) {
      return thrownError(e);
    }
    if (!res.ok) return { ok: false, error: httpError(res.status, await errorMessageOf(res), cfg.apiKey) };
    let data: GeminiRes;
    try {
      data = (await res.json()) as GeminiRes;
    } catch {
      return fail("provider_error");
    }
    if (data.promptFeedback?.blockReason || data.blockReason) return fail("refused", ` (${data.promptFeedback?.blockReason ?? data.blockReason})`);
    const cand = data.candidates?.[0];
    if (!cand) return fail("provider_error", " (không có kết quả)");
    if (cand.finishReason && REFUSED.has(cand.finishReason)) return fail("refused", ` (${cand.finishReason})`);
    if (cand.finishReason === "MAX_TOKENS") return fail("bad_output", " (AI trả lời bị cắt)");
    const text = (cand.content?.parts ?? []).map((p) => p.text ?? "").join("");
    const parsed = parseGrade(text, input.maxes);
    return parsed.ok ? { ok: true, output: parsed.output, model: data.modelVersion || cfg.model.replace(/^models\//, "") } : parsed;
  },
  async ping(cfg) {
    try {
      const res = await cfg.fetch(`${BASE}/models/${modelPath(cfg.model)}`, {
        method: "GET",
        headers: { "x-goog-api-key": cfg.apiKey },
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (res.ok) return { ok: true };
      return { ok: false, error: httpError(res.status, await errorMessageOf(res), cfg.apiKey) };
    } catch (e) {
      return thrownError(e);
    }
  },
};
