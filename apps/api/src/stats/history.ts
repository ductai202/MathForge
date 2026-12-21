import type { HistoryItem } from "@ttc/core";

type HistoryRow = {
  attemptId: string;
  examTitle: string;
  mode: string;
  score: number | null;
  maxScore: number;
  submittedAt: Date | null;
  startedAt: Date;
  scale: HistoryItem["scale"] | null;
};

/** Dòng attempt đã nộp (join đề + bài giao) -> HistoryItem dùng chung cho /me/attempts và /students/:id/stats. */
export function toHistoryItem(r: HistoryRow): HistoryItem {
  return {
    attemptId: r.attemptId,
    examTitle: r.examTitle,
    mode: r.mode as HistoryItem["mode"],
    score: r.score ?? 0,
    status: "submitted",
    hasEssay: false,
    maxScore: r.maxScore,
    submittedAt: (r.submittedAt ?? new Date(0)).toISOString(),
    durationMinutes: r.submittedAt ? Math.max(0, Math.round((r.submittedAt.getTime() - r.startedAt.getTime()) / 60000)) : 0,
    scale: r.scale ?? null,
  };
}
