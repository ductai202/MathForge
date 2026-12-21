import type { AnswerResponse, AttemptView } from "@ttc/core";
import { readPendingPatches, type AnswerPatch } from "./autosave";

export type Local = { response: AnswerResponse | null; flagged: boolean };

export const readPending = (attemptId: string): AnswerPatch[] => readPendingPatches(localStorage, attemptId);

/** Câu trả lời máy chủ, đè lên bởi thay đổi chưa gửi trong localStorage. */
export function initialAnswers(v: AttemptView): Map<number, Local> {
  const m = new Map<number, Local>();
  for (const a of v.answers) m.set(a.number, { response: a.response, flagged: a.flagged });
  for (const p of readPending(v.attempt.id)) {
    const cur = m.get(p.number) ?? { response: null, flagged: false };
    m.set(p.number, {
      response: "response" in p ? (p.response ?? null) : cur.response,
      flagged: "flagged" in p ? !!p.flagged : cur.flagged,
    });
  }
  return m;
}

export function hasAnswer(r: AnswerResponse | null | undefined): boolean {
  if (!r) return false;
  if ("choice" in r) return true;
  if ("tf" in r) return r.tf.some((x) => x !== null);
  if ("essay" in r) return r.essay.trim() !== "";
  return r.text.trim() !== "";
}
