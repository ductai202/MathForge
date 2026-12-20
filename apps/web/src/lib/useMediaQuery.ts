import { useCallback, useSyncExternalStore } from "react";

/** Tailwind's `lg` breakpoint. */
export const LG_QUERY = "(min-width: 64rem)";

const supported = () => typeof window.matchMedia === "function";

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!supported()) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => supported() && window.matchMedia(query).matches);
}

export function useIsDesktop(): boolean {
  return useMediaQuery(LG_QUERY);
}
