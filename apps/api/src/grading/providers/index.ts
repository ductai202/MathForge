import type { AiProvider } from "@ttc/core";
import { claude } from "./claude";
import { gemini } from "./gemini";
import { openai } from "./openai";
import type { GradingProvider } from "./types";

export const PROVIDERS: Record<AiProvider, GradingProvider> = { claude, openai, gemini };
export type { GradeInput, GradingProvider, ProviderConfig, ProviderError, ProviderResult } from "./types";
