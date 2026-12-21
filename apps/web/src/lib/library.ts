import { useCallback } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import type { StudentCatalogNode, StudentLibraryTree, Track } from "@ttc/core";
import { api, ApiError } from "./api";
import { flattenTree } from "./catalog";

export const libraryTreeKey = ["library", "tree"] as const;
export const libraryNodeKey = (id: string) => ["library", "node", id] as const;
/** Đường tới màn "Không tìm thấy nội dung" (id không bao giờ tồn tại). */
export const NOT_FOUND_PATH = "/library/khong-tim-thay";

export function useLibraryTree(): UseQueryResult<StudentLibraryTree> {
  return useQuery({ queryKey: libraryTreeKey, queryFn: () => api<StudentLibraryTree>("/me/library") });
}

/** Mục đã mở mà cha không mở (gốc của phần được xem), theo thứ tự cây. */
export function topNodes(tree: StudentLibraryTree, track: Track): StudentCatalogNode[] {
  const inTrack = tree.nodes.filter((n) => n.track === track);
  const byId = new Map(inTrack.map((n) => [n.id, n]));
  const all = new Set(inTrack.map((n) => n.id));
  return flattenTree(inTrack, all).filter((n) => n.opened && !(n.parentId && byId.get(n.parentId)?.opened));
}

/** Khối đang xem: `?track=` nếu được mở; không thì khối của mục; không thì khối mở đầu tiên có mục. */
export function pickTrack(tree: StudentLibraryTree, nodeId: string | undefined, wanted: string | null): Track | null {
  const unlocked = tree.tracks.filter((t) => t.unlocked).map((t) => t.track);
  const ofNode = nodeId ? tree.nodes.find((n) => n.id === nodeId)?.track : undefined;
  if (ofNode && unlocked.includes(ofNode)) return ofNode;
  const w = tree.tracks.find((t) => t.track === wanted);
  if (w?.unlocked) return w.track;
  return unlocked.find((t) => topNodes(tree, t).length > 0) ?? unlocked[0] ?? null;
}

/** Bắt đầu (hoặc làm tiếp) một đề trong thư viện rồi chuyển sang màn làm bài. */
export function useStartLibraryExam(): (itemId: string) => Promise<void> {
  const navigate = useNavigate();
  return useCallback(
    async (itemId: string) => {
      try {
        const r = await api<{ attemptId: string; mode: "test" | "practice" }>(`/me/library/items/${itemId}/attempts`, { method: "POST" });
        navigate(r.mode === "practice" ? `/practice/${r.attemptId}` : `/attempts/${r.attemptId}`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) navigate(NOT_FOUND_PATH);
        else throw e;
      }
    },
    [navigate],
  );
}
