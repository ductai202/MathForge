import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttemptView } from "@ttc/core";
import { routes } from "../src/router";
import { guestState, mockApi, stubViewport } from "./helpers";

const BASE = "/public/k/hsa-thang12";
const t = (s: string) => [{ type: "text" as const, text: s }];

function view(o: { status?: "in_progress" | "submitted"; deadlineMs?: number } = {}): AttemptView {
  const now = Date.now();
  return {
    attempt: {
      id: "gat1", assignmentId: "ga1", mode: "test", status: o.status ?? "in_progress",
      startedAt: new Date(now - 60_000).toISOString(),
      deadlineAt: new Date(now + (o.deadlineMs ?? 600_000)).toISOString(),
      serverNow: new Date(now).toISOString(), examTitle: "Đề thử năng lực mẫu", className: null,
    },
    groups: [],
    items: [
      { position: 1, number: 2, type: "mcq", groupKey: null, content: t("Câu khách một"),
        choices: [{ key: "B", content: t("pb") }, { key: "A", content: t("pa") }, { key: "C", content: t("pc") }, { key: "D", content: t("pd") }] },
      { position: 2, number: 1, type: "short_answer", groupKey: null, content: t("Câu khách hai") },
    ],
    answers: [],
    checked: [],
    essayImages: {},
  };
}

function renderGuestTest() {
  const extra: RouteObject[] = [{ path: "/k/:code/result", element: <p>TRANG KẾT QUẢ KHÁCH</p> }];
  const router = createMemoryRouter([...extra, ...routes], { initialEntries: ["/k/hsa-thang12/test"] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router };
}

function setup(v: AttemptView, extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    [`GET ${BASE}/attempt`]: { json: v },
    [`PUT ${BASE}/answers`]: { json: { savedAt: v.attempt.serverNow, serverNow: v.attempt.serverNow } },
    [`POST ${BASE}/submit`]: { json: { attemptId: "gat1", status: "submitted", score: 1, maxScore: 2, autoSubmitted: false } },
    [`GET ${BASE}`]: { json: guestState() },
    ...extra,
  });
}

const choices = () => within(screen.getByRole("group", { name: "Phương án" })).getAllByRole("button");

describe("GuestTest /k/:code/test", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("renders the shared test session without login and autosaves after 1.5 s to the guest endpoint", async () => {
    const api = setup(view());
    renderGuestTest();
    expect(await screen.findByText("Câu khách một")).toBeInTheDocument();
    expect(screen.getByText("Đề thử năng lực mẫu")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toBeInTheDocument();
    expect(api.to("GET", "/auth/me")).toHaveLength(0);
    fireEvent.click(choices()[0]!);
    expect(api.to("PUT", `${BASE}/answers`)).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await waitFor(() => expect(api.to("PUT", `${BASE}/answers`)).toHaveLength(1));
    expect(api.to("PUT", `${BASE}/answers`)[0]!.body).toEqual({ answers: [{ number: 2, response: { choice: "B" } }] });
    expect(await screen.findByText("Đã lưu")).toBeInTheDocument();
    // Dùng chung khoá localStorage theo attemptId như học sinh.
    expect(api.calls.some((c) => c.path.startsWith("/attempts"))).toBe(false);
  });

  it("submits to the guest endpoint and goes to the guest result page", async () => {
    const api = setup(view());
    const { router } = renderGuestTest();
    await screen.findByText("Câu khách một");
    fireEvent.click(screen.getByRole("button", { name: "Câu 1/2" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Nộp bài" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12/result"));
    expect(api.to("POST", `${BASE}/submit`)).toHaveLength(1);
  });

  it("401 on the attempt goes back to the entry page", async () => {
    setup(view(), { [`GET ${BASE}/attempt`]: { status: 401, json: { error: "guest_unauthorized" } } });
    const { router } = renderGuestTest();
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12"));
  });

  it("a submitted attempt goes to the result page", async () => {
    setup(view({ status: "submitted" }));
    const { router } = renderGuestTest();
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12/result"));
  });

  it("load errors are Vietnamese, never raw codes", async () => {
    setup(view(), { [`GET ${BASE}/attempt`]: { status: 404, json: { error: "link_not_found" } } });
    renderGuestTest();
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy link này. Kiểm tra lại đường link thầy gửi.");
    expect(screen.queryByText(/link_not_found/)).toBeNull();
  });

  it("save returning attempt_closed leaves for the guest result page", async () => {
    setup(view(), { [`PUT ${BASE}/answers`]: { status: 409, json: { error: "attempt_closed", attemptId: "gat1" } } });
    const { router } = renderGuestTest();
    await screen.findByText("Câu khách một");
    fireEvent.click(choices()[1]!);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12/result"));
  });
});

it("keeps the phone layout for guests even on a wide screen", async () => {
  localStorage.clear();
  stubViewport(1280);
  setup(view());
  renderGuestTest();
  expect(await screen.findByText("Câu khách một")).toBeInTheDocument();
  expect(screen.queryByRole("complementary", { name: "Bảng số câu" })).toBeNull();
  expect(screen.getByRole("button", { name: "Danh sách câu hỏi" })).toBeInTheDocument();
});
