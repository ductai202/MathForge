import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttemptView, Reveal1 } from "@ttc/core";
import { routes } from "../src/router";
import { mockApi, stubViewport, student } from "./helpers";

const t = (s: string) => [{ type: "text" as const, text: s }];

function view(o: { checked?: Reveal1[]; answers?: AttemptView["answers"]; mode?: "test" | "practice" } = {}): AttemptView {
  const now = Date.now();
  return {
    attempt: {
      id: "at1", assignmentId: "a1", mode: o.mode ?? "practice", status: "in_progress",
      startedAt: new Date(now - 60_000).toISOString(), deadlineAt: null,
      serverNow: new Date(now).toISOString(), examTitle: "Hàm số mũ", className: null,
    },
    groups: [],
    items: [
      { position: 1, number: 7, type: "short_answer", groupKey: null, content: t("Tính T bằng bao nhiêu") },
      { position: 2, number: 8, type: "mcq", groupKey: null, content: t("Câu hỏi hai"),
        choices: [{ key: "A", content: t("p1") }, { key: "B", content: t("p2") }, { key: "C", content: t("p3") }, { key: "D", content: t("p4") }] },
    ],
    answers: o.answers ?? [],
    checked: o.checked ?? [],
    essayImages: {},
  };
}

function renderPractice(path = "/practice/at1") {
  const extra: RouteObject[] = [{ path: "/attempts/:id/result", element: <p>TRANG KẾT QUẢ</p> }];
  const router = createMemoryRouter([...extra, ...routes], { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, unmount };
}

function setup(v: AttemptView, extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /auth/me": { json: { user: student } },
    "GET /attempts/at1": { json: v },
    "PUT /attempts/at1/answers": { json: { savedAt: v.attempt.serverNow, serverNow: v.attempt.serverNow } },
    "POST /attempts/at1/check": { json: { number: 7, correct: true, points: 1, answer: "-3", solution: t("Vì a = -3 nên T = -3."), videoUrl: "https://v.example/x" } },
    "POST /attempts/at1/submit": { json: { attemptId: "at1", status: "submitted", score: 1, maxScore: 2, autoSubmitted: false } },
    ...extra,
  });
}

describe("Practice", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("disables Kiểm tra until answered, then checks and reveals answer, solution, video", async () => {
    const api = setup(view());
    renderPractice();
    expect(await screen.findByText("Tính T bằng bao nhiêu")).toBeInTheDocument();
    expect(screen.getByText("ÔN TẬP")).toBeInTheDocument();
    expect(screen.getByText("Hàm số mũ")).toBeInTheDocument();
    expect(screen.getByText("0/2")).toBeInTheDocument();
    const main = screen.getByRole("button", { name: "Kiểm tra" });
    expect(main).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Đáp án của bạn"), { target: { value: "-3" } });
    expect(main).toBeEnabled();
    fireEvent.click(main);
    expect(await screen.findByText("Chính xác! Đáp án: -3")).toBeInTheDocument();
    expect(screen.getByText("Lời giải.")).toBeInTheDocument();
    expect(screen.getByText("Vì a = -3 nên T = -3.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem video chữa bài/ })).toHaveAttribute("href", "https://v.example/x");
    expect(screen.getByLabelText("Đáp án của bạn")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Câu tiếp theo ›" })).toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();
    const call = api.to("POST", "/attempts/at1/check")[0]!;
    expect(call.body).toEqual({ number: 7, response: { text: "-3" } });
  });

  it("shows wrong feedback", async () => {
    setup(view(), { "POST /attempts/at1/check": { json: { number: 7, correct: false, points: 0, answer: "-3" } } });
    renderPractice();
    await screen.findByText("Tính T bằng bao nhiêu");
    fireEvent.change(screen.getByLabelText("Đáp án của bạn"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra" }));
    expect(await screen.findByText("Chưa đúng. Đáp án: -3")).toBeInTheDocument();
    expect(screen.queryByText("Lời giải.")).not.toBeInTheDocument();
  });

  it("names the correct mcq option by its shuffled on-screen letter", async () => {
    const v = view({ checked: [{ number: 8, correct: false, points: 0, answer: "C" }] });
    v.items = [{ ...v.items[1]!, position: 1, choices: (["D", "C", "A", "B"] as const).map((key) => ({ key, content: t(key) })) }];
    setup(v);
    renderPractice();
    expect(await screen.findByText("Chưa đúng. Đáp án: B")).toBeInTheDocument();
  });

  it("a true/false cluster with 3 right statements is partly right, not wrong", async () => {
    const v = view({
      checked: [{ number: 7, correct: false, points: 0.5, answer: [true, false, true, false] }],
      answers: [{ number: 7, response: { tf: [true, false, true, true] }, flagged: false }],
    });
    v.items = [{ position: 1, number: 7, type: "true_false", groupKey: null, content: t("Cụm"), statements: ["a", "b", "c", "d"].map(t) }];
    stubViewport(1280);
    setup(v);
    renderPractice();
    expect(await screen.findByText("Đúng một phần – 3/4 ý – 0,50 điểm. Đáp án: Đ, S, Đ, S")).toBeInTheDocument();
    expect(screen.queryByText(/Chưa đúng/)).toBeNull();
    expect(screen.getByRole("button", { name: "Câu 1, đúng một phần" })).toBeInTheDocument();
  });

  it("shows an already-checked question as checked on entry", async () => {
    setup(view({
      checked: [{ number: 7, correct: true, points: 1, answer: "-3", solution: t("Lời giải mẫu") }],
      answers: [{ number: 7, response: { text: "-3" }, flagged: false }],
    }));
    renderPractice();
    expect(await screen.findByText("Chính xác! Đáp án: -3")).toBeInTheDocument();
    expect(screen.getByLabelText("Đáp án của bạn")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Câu tiếp theo ›" })).toBeInTheDocument();
  });

  it("last checked question offers to finish, submits and goes to result", async () => {
    const api = setup(view({
      checked: [
        { number: 7, correct: true, points: 1, answer: "-3" },
        { number: 8, correct: false, points: 0, answer: "B" },
      ],
      answers: [{ number: 7, response: { text: "-3" }, flagged: false }, { number: 8, response: { choice: "A" }, flagged: false }],
    }));
    renderPractice();
    await screen.findByText("Tính T bằng bao nhiêu");
    fireEvent.click(screen.getByRole("button", { name: "Câu tiếp theo ›" }));
    expect(await screen.findByText("Chưa đúng. Đáp án: B")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Kết thúc ôn tập" }));
    expect(await screen.findByText("TRANG KẾT QUẢ")).toBeInTheDocument();
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1);
  });

  it("flag sends only flagged through the autosaver", async () => {
    const api = setup(view());
    renderPractice();
    await screen.findByText("Tính T bằng bao nhiêu");
    fireEvent.click(screen.getByRole("button", { name: "Đánh dấu câu khó" }));
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(1), { timeout: 4000 });
    expect(api.to("PUT", "/attempts/at1/answers")[0]!.body).toEqual({ answers: [{ number: 7, flagged: true }] });
  });

  it("maps check failure to Vietnamese without raw code", async () => {
    setup(view(), { "POST /attempts/at1/check": { status: 500, json: { error: "internal_error" } } });
    renderPractice();
    await screen.findByText("Tính T bằng bao nhiêu");
    fireEvent.change(screen.getByLabelText("Đáp án của bạn"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Máy chủ đang gặp sự cố");
    expect(document.body.textContent).not.toContain("internal_error");
  });

  it("redirects a test attempt to /attempts/:id", async () => {
    setup(view({ mode: "test" }));
    const { router } = renderPractice();
    await waitFor(() => expect(router.state.location.pathname).toBe("/attempts/at1"));
  });

  it("best-effort flushes pending answers on unmount and pagehide", async () => {
    const api = setup(view());
    const { unmount } = renderPractice();
    await screen.findByText("Tính T bằng bao nhiêu");
    fireEvent.click(screen.getByRole("button", { name: "Đánh dấu câu khó" }));
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(1));
    fireEvent.change(screen.getByLabelText("Đáp án của bạn"), { target: { value: "9" } });
    unmount();
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(2));
  });
});

it("on desktop shows the grid with checked results and jumps to a question", async () => {
  localStorage.clear();
  stubViewport(1280);
  setup(view({ checked: [{ number: 7, correct: false, points: 0, answer: "-3", solution: [], videoUrl: null }] }));
  renderPractice();
  const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
  expect(within(panel).getByRole("button", { name: "Câu 1, sai" })).toHaveClass("bg-bad");
  expect(within(panel).getByText("1/2 câu đã kiểm tra")).toBeInTheDocument();
  fireEvent.click(within(panel).getByRole("button", { name: "Câu 2" }));
  expect(screen.getByText("Câu hỏi hai")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Kiểm tra" })).toBeDisabled();
});

it("on desktop scrolls the page to the top when moving to the next question", async () => {
  localStorage.clear();
  stubViewport(1280);
  const scrollTo = vi.fn();
  Object.defineProperty(document.documentElement, "scrollTo", { value: scrollTo, configurable: true });
  try {
    setup(view({ checked: [{ number: 7, correct: true, points: 1, answer: "-3", solution: [], videoUrl: null }] }));
    renderPractice();
    fireEvent.click(await screen.findByRole("button", { name: "Câu tiếp theo ›" }));
    expect(screen.getByText("Câu hỏi hai")).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
  } finally {
    delete (document.documentElement as { scrollTo?: unknown }).scrollTo;
  }
});
