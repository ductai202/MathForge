import { useInfiniteQuery } from "@tanstack/react-query";
import { isQuarter, type AiStatus, type EssayQueue } from "@ttc/core";
import { api } from "./api";
import { formatScore } from "./format";

export type QueueStatus = "pending" | "confirmed";

export const essayQueueKey = (status: QueueStatus, classId: string) => ["essays", status, classId] as const;
export const essayKey = (attemptId: string, number: number) => ["essay", attemptId, number] as const;
export const AI_SETTINGS_KEY = ["ai-settings"] as const;

/** "1,75", "2", "0,5". */
export const formatPoints = formatScore;

/** "0,75" hoặc "0.75" -> 0.75; trống hoặc không phải số -> NaN. */
export function parsePointsInput(s: string): number {
  const t = s.trim().replace(",", ".");
  return t === "" ? Number.NaN : Number(t);
}

/** Lỗi của một ô điểm bước (đã có `max`), hoặc null nếu hợp lệ. Ô trống không phải lỗi (chỉ chưa đủ điều kiện chốt). */
export function stepError(input: string, index: number, max: number): string | null {
  if (input.trim() === "") return null;
  const p = parsePointsInput(input);
  if (!Number.isFinite(p) || p < 0 || !isQuarter(p)) return `Điểm bước ${index + 1} phải là bội của 0,25, từ 0 đến ${formatPoints(max)}.`;
  if (p > max + 1e-9) return `Điểm bước ${index + 1} tối đa ${formatPoints(max)}.`;
  return null;
}

export function useEssayQueue(status: QueueStatus, classId: string) {
  return useInfiniteQuery({
    queryKey: essayQueueKey(status, classId),
    initialPageParam: "" as string,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ status });
      if (classId) p.set("classId", classId);
      if (pageParam) p.set("cursor", pageParam);
      return api<EssayQueue>(`/teacher/essays?${p.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export const AI_BADGE: Partial<Record<AiStatus, { label: string; cls: string }>> = {
  suggested: { label: "AI ĐÃ ĐỀ XUẤT", cls: "text-navy-2 bg-tab" },
  error: { label: "AI LỖI", cls: "text-bad bg-bad-bg" },
  refused: { label: "AI TỪ CHỐI", cls: "text-bad bg-bad-bg" },
};
