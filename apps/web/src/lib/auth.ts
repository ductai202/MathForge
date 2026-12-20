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

type PublicConfig = { zaloUrl: string | null; turnstileSiteKey: string | null };

/** Cấu hình công khai. `zaloUrl` null hoặc lỗi thì ẩn nút Zalo; `turnstileSiteKey` null thì không có ô xác minh. */
export function usePublicConfig(): PublicConfig | undefined {
  const q = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<PublicConfig>("/public/config"),
    retry: false,
    staleTime: 5 * 60_000,
  });
  return q.data;
}

export function useZaloUrl(): string | null {
  return usePublicConfig()?.zaloUrl ?? null;
}
