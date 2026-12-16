import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export type AuthUser = {
  id: string;
  role: "teacher" | "student";
  username: string;
  displayName: string;
};

export const ME_KEY = ["me"] as const;

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: () => api<{ user: AuthUser }>("/auth/me"),
    retry: false,
    staleTime: 5 * 60_000,
  });
}
