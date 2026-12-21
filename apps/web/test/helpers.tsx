import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router";
import { vi } from "vitest";
import type { GuestLinkState, Me } from "@ttc/core";
import { createTestRouter } from "../src/router";

export type MockReq = { method: string; path: string; search: string; body: unknown; headers: Headers };
export type MockRes = { status?: number; json?: unknown; text?: string } | Response;
export type Handler = MockRes | ((req: MockReq) => MockRes | Promise<MockRes>);

/**
 * Giả `fetch`: khoá dạng `"GET /auth/me"` (đường dẫn sau `/api/v1`, không có query).
 * Có thể đăng ký thêm/đổi route bằng `api.set(...)`. Gọi route không có thì trả 404 `mock_not_found`.
 */
export function mockApi(initial: Record<string, Handler> = {}) {
  const routes = new Map<string, Handler>(Object.entries(initial));
  const calls: MockReq[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
    const method = (init.method ?? "GET").toUpperCase();
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const headers = new Headers(init.headers);
    let body: unknown = init.body ?? null;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        /* giữ nguyên chuỗi */
      }
    }
    const req: MockReq = { method, path, search: url.search, body, headers };
    calls.push(req);
    const h = routes.get(`${method} ${path}`);
    if (!h) return new Response(JSON.stringify({ error: "mock_not_found", path: `${method} ${path}` }), { status: 404 });
    const r = typeof h === "function" ? await h(req) : h;
    if (r instanceof Response) return r;
    if (r.status === 204) return new Response(null, { status: 204 });
    const payload = r.text ?? (r.json !== undefined ? JSON.stringify(r.json) : "");
    return new Response(payload, { status: r.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    fetchMock,
    set: (key: string, h: Handler) => void routes.set(key, h),
    /** Các lượt gọi khớp method + path. */
    to: (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path),
  };
}

export const teacher: Me = { id: "u1", role: "teacher", username: "thaylong", displayName: "Thầy Long", phone: null, mustChangePassword: false };
export const student: Me = { id: "s1", role: "student", username: "TTC-0001", displayName: "Nguyễn Minh Anh", phone: "0912345678", mustChangePassword: false };

/** Trạng thái link khách mặc định (link công khai đang mở, khách chưa làm); ghi đè từng phần qua `o`. */
export function guestState(
  o: { link?: Partial<GuestLinkState["link"]>; mine?: GuestLinkState["mine"] } = {},
): GuestLinkState {
  return {
    link: {
      code: "hsa-thang12",
      kind: "public",
      status: "open",
      examTitle: "Đề thử năng lực mẫu",
      questionCount: 50,
      durationMinutes: 75,
      teacherName: "Thầy Long",
      logoUrl: null,
      consentText: "Thông tin chỉ dùng để thầy Long liên hệ tư vấn.",
      cta: { title: "Muốn tăng điểm nhanh hơn?", body: "Thầy sẽ gọi tư vấn.", zaloUrl: "https://zalo.me/0900000000", facebookUrl: null },
      ...o.link,
    },
    mine: o.mine ?? null,
  };
}

export function renderRoute(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const router = createTestRouter(path);
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...utils, router, queryClient };
}

/** Fake `window.matchMedia` for a viewport width (1rem = 16px). `resize` must be wrapped in `act` by the caller. */
export function stubViewport(width: number): { resize(width: number): void } {
  let current = width;
  const matches = (query: string) => {
    const m = /\((min|max)-width:\s*([\d.]+)(rem|px)\)/.exec(query);
    if (!m) return false;
    const limit = Number(m[2]) * (m[3] === "rem" ? 16 : 1);
    return m[1] === "min" ? current >= limit : current <= limit;
  };
  const listeners = new Map<string, Set<() => void>>();
  vi.stubGlobal("matchMedia", (query: string) => {
    const set = listeners.get(query) ?? new Set<() => void>();
    listeners.set(query, set);
    return {
      media: query,
      get matches() {
        return matches(query);
      },
      addEventListener: (_: "change", fn: () => void) => void set.add(fn),
      removeEventListener: (_: "change", fn: () => void) => void set.delete(fn),
    };
  });
  return {
    resize(next: number) {
      const before = new Map([...listeners.keys()].map((q) => [q, matches(q)]));
      current = next;
      for (const [query, set] of listeners) if (matches(query) !== before.get(query)) for (const fn of [...set]) fn();
    },
  };
}
