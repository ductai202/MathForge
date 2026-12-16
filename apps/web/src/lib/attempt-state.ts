import type { AnswerResponse, AttemptView } from "@ttc/core";
import { pendingKey, type AnswerPatch } from "./autosave";

export type Local = { response: AnswerResponse | null; flagged: boolean };

export function readPending(attemptId: string): AnswerPatch[] {
  try {
    const raw = localStorage.getItem(pendingKey(attemptId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((p): p is AnswerPatch => !!p && typeof p.number === "number") : [];
  } catch {
    return [];
  }
}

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
  return r.text.trim() !== "";
}
