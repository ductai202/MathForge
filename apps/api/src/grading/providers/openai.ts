import { AI_GRADE_JSON_SCHEMA } from "@ttc/core";
import { errorMessageOf, fail, httpError, MAX_OUTPUT_TOKENS, parseGrade, thrownError, type GradingProvider } from "./types";

const BASE = "https://api.openai.com/v1";

type OutputItem = { type?: string; content?: { type?: string; text?: string; refusal?: string }[] };

export const openai: GradingProvider = {
  id: "openai",
  async grade(input, cfg) {
    const img = (url: string) => ({ type: "input_image", image_url: url, detail: "high" });
    const body = {
      model: cfg.model,
      instructions: input.system,
      input: [
        {
          role: "user",
          content: [...input.questionImageUrls.map(img), { type: "input_text", text: input.text }, ...input.answerImageUrls.map(img)],
        },
      ],
      text: { format: { type: "json_schema", name: "essay_grade", schema: AI_GRADE_JSON_SCHEMA, strict: true } },
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
    };
    let res: Response;
    try {
      res = await cfg.fetch(`${BASE}/responses`, {
        method: "POST",
        headers: { authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    } catch (e) {
      return thrownError(e);
    }
    if (!res.ok) return { ok: false, error: httpError(res.status, await errorMessageOf(res), cfg.apiKey) };
    let data: { status?: string; model?: string; output?: OutputItem[] };
    try {
      data = (await res.json()) as typeof data;
    } catch {
      return fail("provider_error");
    }
    if (data.status === "incomplete") return fail("bad_output", " (AI trả lời bị cắt)");
    const parts = (data.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
    if (parts.some((p) => p.type === "refusal")) return fail("refused");
    const text = parts.filter((p) => p.type === "output_text").map((p) => p.text ?? "").join("");
    const parsed = parseGrade(text, input.maxes);
    return parsed.ok ? { ok: true, output: parsed.output, model: data.model || cfg.model } : parsed;
  },
  async ping(cfg) {
    try {
      const res = await cfg.fetch(`${BASE}/models/${encodeURIComponent(cfg.model)}`, {
        method: "GET",
        headers: { authorization: `Bearer ${cfg.apiKey}` },
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (res.ok) return { ok: true };
      return { ok: false, error: httpError(res.status, await errorMessageOf(res), cfg.apiKey) };
    } catch (e) {
      return thrownError(e);
    }
  },
};
