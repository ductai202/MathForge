import { useQuery } from "@tanstack/react-query";
import type { Me } from "@ttc/core";
import { api } from "./api";

export type AuthUser = Me;

export const ME_KEY = ["me"] as const;

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: () => api<{ user: Me }>("/auth/me"),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/** Cấu hình công khai (link Zalo của thầy). `zaloUrl` null hoặc lỗi thì ẩn nút Zalo. */
export function useZaloUrl(): string | null {
  const q = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<{ zaloUrl: string | null }>("/public/config"),
    retry: false,
    staleTime: 5 * 60_000,
  });
  return q.data?.zaloUrl ?? null;
}
