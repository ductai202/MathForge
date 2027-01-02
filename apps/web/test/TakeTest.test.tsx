import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttemptView } from "@ttc/core";
import { routes } from "../src/router";
import { mockApi, stubViewport, student } from "./helpers";

const t = (s: string) => [{ type: "text" as const, text: s }];

function view(o: { deadlineMs?: number; mode?: "test" | "practice"; status?: "in_progress" | "submitted"; answers?: AttemptView["answers"] } = {}): AttemptView {
  const now = Date.now();
  return {
    attempt: {
      id: "at1", assignmentId: "a1", mode: o.mode ?? "test", status: o.status ?? "in_progress",
      startedAt: new Date(now - 60_000).toISOString(),
      deadlineAt: new Date(now + (o.deadlineMs ?? 3_134_000)).toISOString(),
      serverNow: new Date(now).toISOString(), examTitle: "Đề mẫu số 1", className: "Thử",
    },
    groups: [{ key: "g1", content: t("Đoạn dẫn mẫu cho hai câu") }],
    items: [
      { position: 1, number: 5, type: "mcq", groupKey: null, content: t("Câu hỏi một"),
        choices: [{ key: "C", content: t("phương án gốc C") }, { key: "A", content: t("phương án gốc A") },
          { key: "D", content: t("phương án gốc D") }, { key: "B", content: t("phương án gốc B") }] },
      { position: 2, number: 1, type: "true_false", groupKey: "g1", content: t("Câu hỏi hai"),
        statements: [t("ý một"), t("ý hai"), t("ý ba"), t("ý bốn")] },
      { position: 3, number: 2, type: "mcq", groupKey: "g1", content: t("Câu hỏi ba"),
        choices: [{ key: "A", content: t("x1") }, { key: "B", content: t("x2") }, { key: "C", content: t("x3") }, { key: "D", content: t("x4") }] },
      { position: 4, number: 3, type: "short_answer", groupKey: null, content: t("Câu hỏi bốn") },
    ],
    answers: o.answers ?? [{ number: 3, response: { text: "5" }, flagged: false }],
    checked: [],
    essayImages: {},
  };
}

function renderTake(path = "/attempts/at1") {
  const extra: RouteObject[] = [
    { path: "/attempts/:id/result", element: <p>TRANG KẾT QUẢ</p> },
    { path: "/practice/:id", element: <p>TRANG ÔN TẬP</p> },
  ];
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
    "POST /attempts/at1/submit": { json: { attemptId: "at1", status: "submitted", score: 1, maxScore: 4, autoSubmitted: false } },
    ...extra,
  });
}

const choices = () => within(screen.getByRole("group", { name: "Phương án" })).getAllByRole("button");

describe("TakeTest sections", () => {
  beforeEach(() => localStorage.clear());

  function sectioned() {
    const v = view();
    // Đề chia phần: 2 trắc nghiệm (I), 1 đúng/sai (II), 1 trả lời ngắn (III).
    const [mcq1, tf, mcq2, short] = v.items as [any, any, any, any];
    v.groups = [];
    v.items = [{ ...mcq1, section: 1 }, { ...mcq2, section: 1 }, { ...tf, section: 2 }, { ...short, section: 3 }]
      .map((it, i) => ({ ...it, position: i + 1, groupKey: null }));
    return v;
  }

  it("shows the part above the question and as headings in the question sheet", async () => {
    setup(sectioned());
    renderTake();
    expect(await screen.findByText("Phần I · Trắc nghiệm")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Danh sách câu hỏi" }));
    const sheet = screen.getByRole("dialog", { name: "Danh sách câu" });
    expect(within(sheet).getAllByText(/^Phần /).map((e) => e.textContent)).toEqual([
      "Phần I · Trắc nghiệm", "Phần II · Đúng / Sai", "Phần III · Trả lời ngắn",
    ]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Phần II · Câu 1" }));
    expect(screen.getByText("Phần II · Đúng / Sai")).toBeInTheDocument();
  });

  it("desktop grid has the headings too; an exam without parts has none", async () => {
    stubViewport(1280);
    setup(sectioned());
    const { unmount } = renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    expect(within(panel).getAllByText(/^Phần /)).toHaveLength(3);
    unmount();
    setup(view());
    renderTake();
    await screen.findByText("Câu hỏi một");
    expect(screen.queryByText(/^Phần /)).toBeNull();
  });
});

describe("TakeTest", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("renders header, timer, no tab bar; picking a choice autosaves the original letter", async () => {
    const api = setup(view());
    renderTake();
    expect(await screen.findByText("Câu hỏi một")).toBeInTheDocument();
    expect(screen.getByText("Đề mẫu số 1")).toBeInTheDocument();
    expect(screen.getByText("Kiểm tra · Lớp Thử")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent(/52:1[34]/);
    expect(screen.getByRole("button", { name: "Câu 1/4" })).toBeInTheDocument();
    expect(screen.getByText("Câu 1 · Trắc nghiệm")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Điều hướng chính" })).toBeNull();

    const btns = choices();
    expect(btns.map((b) => b.textContent?.slice(0, 1))).toEqual(["A", "B", "C", "D"]);
    fireEvent.click(btns[0]!);
    expect(btns[0]).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Đang lưu…")).toBeInTheDocument();
    expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(1));
    expect(api.to("PUT", "/attempts/at1/answers")[0]!.body).toEqual({ answers: [{ number: 5, response: { choice: "C" } }] });
    expect(await screen.findByText("Đã lưu")).toBeInTheDocument();
  });

  it("shows the shared passage with its display range and navigates", async () => {
    setup(view());
    renderTake();
    await screen.findByText("Câu hỏi một");
    expect(screen.queryByText("Đoạn dẫn mẫu cho hai câu")).toBeNull();
    expect(screen.getByRole("button", { name: "‹ Câu trước" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Câu 2 ›" }));
    expect(screen.getByText("Đoạn dẫn chung · câu 2–3")).toBeInTheDocument();
    expect(screen.getByText("Đoạn dẫn mẫu cho hai câu")).toBeInTheDocument();
    expect(screen.getByText("Câu 2 · Đúng / Sai")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "‹ Câu 1" })).toBeEnabled();
  });

  it("flags a question and saves the flag", async () => {
    const api = setup(view());
    renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(screen.getByRole("button", { name: "Đánh dấu" }));
    expect(screen.getByRole("button", { name: "Đã đánh dấu" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(1));
    expect(api.to("PUT", "/attempts/at1/answers")[0]!.body).toEqual({ answers: [{ number: 5, flagged: true }] });
  });

  it("shows a flagged but unanswered question as flagged in the question sheet", async () => {
    setup(view());
    renderTake();
    fireEvent.click(await screen.findByRole("button", { name: "Đánh dấu" }));
    fireEvent.click(screen.getByRole("button", { name: "Danh sách câu hỏi" }));
    const sheet = screen.getByRole("dialog", { name: "Danh sách câu" });
    expect(sheet).toHaveTextContent("Đánh dấu 1");
    expect(sheet).toHaveTextContent("Chưa làm 3");
    expect(within(sheet).getByRole("button", { name: "Câu 1, đã đánh dấu, chưa làm" })).toHaveClass("bg-warn-chip");
    expect(within(sheet).getByRole("button", { name: "Câu 2" })).not.toHaveClass("bg-warn-chip");
  });

  it("opens the question sheet, warns about blanks and submits", async () => {
    const api = setup(view());
    const { router } = renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(screen.getByRole("button", { name: "Câu 1/4" }));
    const sheet = screen.getByRole("dialog", { name: "Danh sách câu" });
    expect(sheet).toHaveTextContent("Bạn còn 3 câu chưa làm (câu 1, 2, 3). Sau khi nộp sẽ không sửa được.");
    expect(sheet).toHaveTextContent("Đã làm 1");
    expect(sheet).toHaveTextContent("Chưa làm 3");
    expect(sheet).toHaveTextContent(/Còn 52 phút 1[34] giây/);
    fireEvent.click(within(sheet).getByRole("button", { name: "Làm tiếp" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Danh sách câu hỏi" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Câu 4" }));
    expect(screen.getByText("Câu 4 · Trả lời ngắn")).toBeInTheDocument();
    expect(screen.getByLabelText("Đáp án của bạn")).toHaveValue("5");

    fireEvent.click(screen.getByRole("button", { name: "Câu 4/4" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Nộp bài" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/attempts/at1/result"));
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1);
  });

  it("flushes pending answers before submitting", async () => {
    const api = setup(view());
    renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(choices()[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Câu 1/4" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Nộp bài" }));
    await waitFor(() => expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1));
    const order = api.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);
    expect(order).toEqual(["PUT /attempts/at1/answers", "POST /attempts/at1/submit"]);
  });

  it("auto-submits when the server clock reaches the deadline", async () => {
    const api = setup(view({ deadlineMs: 2000 }));
    const { router } = renderTake();
    await screen.findByText("Câu hỏi một");
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await waitFor(() => expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1));
    await waitFor(() => expect(router.state.location.pathname).toBe("/attempts/at1/result"));
  });

  it("restores pending answers from localStorage, shows them and sends them", async () => {
    localStorage.setItem("ttc:pending:at1", JSON.stringify([{ number: 2, response: { choice: "B" } }]));
    const api = setup(view());
    renderTake();
    await screen.findByText("Câu hỏi một");
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(1));
    expect(api.to("PUT", "/attempts/at1/answers")[0]!.body).toEqual({ answers: [{ number: 2, response: { choice: "B" } }] });
    fireEvent.click(screen.getByRole("button", { name: "Câu 2 ›" }));
    fireEvent.click(screen.getByRole("button", { name: "Câu 3 ›" }));
    expect(screen.getByText("Câu hỏi ba")).toBeInTheDocument();
    expect(choices()[1]).toHaveAttribute("aria-pressed", "true");
  });

  it("overlays pending over the server answer", async () => {
    localStorage.setItem("ttc:pending:at1", JSON.stringify([{ number: 3, response: { text: "-7" } }]));
    setup(view());
    renderTake("/attempts/at1");
    await screen.findByText("Câu hỏi một");
    fireEvent.click(screen.getByRole("button", { name: "Câu 1/4" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Câu 4" }));
    expect(screen.getByLabelText("Đáp án của bạn")).toHaveValue("-7");
  });

  it("shows an error label when saving fails and keeps the change", async () => {
    setup(view(), { "PUT /attempts/at1/answers": { status: 503, json: { error: "unavailable" } } });
    renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(choices()[2]!);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(await screen.findByText("Chưa lưu được · sẽ thử lại")).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("ttc:pending:at1")!)).toEqual([{ number: 5, response: { choice: "D" } }]);
    expect(screen.queryByText(/unavailable/)).toBeNull();
  });

  it("goes to the result page when saving returns attempt_closed", async () => {
    setup(view(), { "PUT /attempts/at1/answers": { status: 409, json: { error: "attempt_closed", attemptId: "at1" } } });
    const { router } = renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(choices()[0]!);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await waitFor(() => expect(router.state.location.pathname).toBe("/attempts/at1/result"));
  });

  it("redirects a practice attempt to /practice/:id", async () => {
    setup(view({ mode: "practice" }));
    const { router } = renderTake();
    await waitFor(() => expect(router.state.location.pathname).toBe("/practice/at1"));
  });

  it("redirects a submitted attempt to its result", async () => {
    setup(view({ status: "submitted" }));
    const { router } = renderTake();
    await waitFor(() => expect(router.state.location.pathname).toBe("/attempts/at1/result"));
  });

  it("shows a Vietnamese error when the attempt cannot be loaded", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/at1": { status: 404, json: { error: "not_found" } } });
    renderTake();
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy bài làm này");
    expect(screen.queryByText(/not_found/)).toBeNull();
  });

  it("best-effort flushes pending answers on unmount, pagehide and hidden visibility", async () => {
    const api = setup(view());
    const { unmount } = renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(choices()[1]!);
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(1));
    fireEvent.click(choices()[2]!);
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(2));
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    fireEvent.click(choices()[3]!);
    unmount();
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(3));
    expect(api.to("PUT", "/attempts/at1/answers")[2]!.body).toEqual({ answers: [{ number: 5, response: { choice: "B" } }] });
  });

  it("stops retrying the time-up submit after unmount", async () => {
    let rejectSubmit!: () => void;
    const api = setup(view({ deadlineMs: 1000 }), {
      "POST /attempts/at1/submit": () =>
        new Promise<{ status: number; json: unknown }>((res) => {
          rejectSubmit = () => res({ status: 503, json: { error: "x" } });
        }),
    });
    const { unmount } = renderTake();
    await screen.findByText("Câu hỏi một");
    await act(() => vi.advanceTimersByTimeAsync(2000));
    await waitFor(() => expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1));
    unmount();
    rejectSubmit();
    await act(() => vi.advanceTimersByTimeAsync(20000));
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1);
  });

  it("keeps an auto time-up retry scheduled when a manual submit in flight fails", async () => {
    let n = 0;
    const api = setup(view({ deadlineMs: 4000 }), {
      "POST /attempts/at1/submit": async () => {
        n += 1;
        if (n === 1) {
          await new Promise((r) => setTimeout(r, 6000));
          return { status: 503, json: { error: "x" } };
        }
        return { json: { attemptId: "at1", status: "submitted", score: 1, maxScore: 4, autoSubmitted: true } };
      },
    });
    const { router } = renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(screen.getByRole("button", { name: "Câu 1/4" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Nộp bài" }));
    await waitFor(() => expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1));
    await act(() => vi.advanceTimersByTimeAsync(5000)); // hết giờ trong lúc nộp tay
    await act(() => vi.advanceTimersByTimeAsync(2000)); // nộp tay lỗi
    await act(() => vi.advanceTimersByTimeAsync(6000)); // phải có lượt tự thử lại
    await waitFor(() => expect(router.state.location.pathname).toBe("/attempts/at1/result"));
    expect(n).toBe(2);
  });
});

describe("AnswerInput", () => {
  it("choice content scrolls sideways only: no vertical scrollbar beside tall math like \\dfrac", async () => {
    localStorage.clear();
    setup(view());
    renderTake();
    await screen.findByText("Câu hỏi một");
    const wrappers = document.querySelectorAll("main button .overflow-x-auto");
    expect(wrappers.length).toBeGreaterThan(0);
    for (const w of wrappers) expect(w).toHaveClass("overflow-y-hidden");
  });

  it("true/false rows and short answer keys", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    const api = setup(view());
    renderTake();
    await screen.findByText("Câu hỏi một");
    fireEvent.click(screen.getByRole("button", { name: "Câu 2 ›" }));
    const row = screen.getByRole("group", { name: "Ý b" });
    fireEvent.click(within(row).getByRole("button", { name: "Đúng" }));
    expect(within(row).getByRole("button", { name: "Đúng" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Câu 3 ›" }));
    fireEvent.click(screen.getByRole("button", { name: "Câu 4 ›" }));
    const input = screen.getByLabelText("Đáp án của bạn");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Dấu trừ" }));
    fireEvent.change(input, { target: { value: "−1" } });
    fireEvent.click(screen.getByRole("button", { name: "Dấu phân số" }));
    fireEvent.click(screen.getByRole("button", { name: "Dấu thập phân" }));
    expect(input).toHaveValue("−1/,");
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await waitFor(() => expect(api.to("PUT", "/attempts/at1/answers")).toHaveLength(1));
    const body = api.to("PUT", "/attempts/at1/answers")[0]!.body as { answers: unknown[] };
    expect(body.answers).toContainEqual({ number: 1, response: { tf: [null, true, null, null] } });
    expect(body.answers).toContainEqual({ number: 3, response: { text: "−1/," } });
    vi.useRealTimers();
  });
});

describe("TakeTest on desktop", () => {
  beforeEach(() => localStorage.clear());

  it("shows the question grid beside the question and submits after confirming", async () => {
    stubViewport(1280);
    const api = setup(view());
    renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    expect(screen.queryByRole("button", { name: "Danh sách câu hỏi" })).toBeNull();
    expect(screen.getAllByRole("timer")).toHaveLength(1);
    expect(within(panel).getByRole("timer")).toBeInTheDocument();
    const cells = within(panel).getAllByRole("button", { name: /^Câu \d+/ });
    expect(cells.map((c) => c.textContent)).toEqual(["1", "2", "3", "4"]);
    expect(within(panel).getByRole("button", { name: "Câu 1" })).toHaveAttribute("aria-current", "true");
    expect(within(panel).getByRole("button", { name: "Câu 4" })).toHaveClass("bg-navy"); // number 3 answered
    fireEvent.click(within(panel).getByRole("button", { name: "Câu 3" }));
    expect(screen.getByText("Câu hỏi ba")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Câu 3" })).toHaveAttribute("aria-current", "true");

    fireEvent.click(within(panel).getByRole("button", { name: "Nộp bài" }));
    const dlg = screen.getByRole("dialog", { name: "Nộp bài" });
    expect(dlg).toHaveTextContent("3 câu chưa làm");
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole("button", { name: "Nộp bài" }));
    expect(await screen.findByText("TRANG KẾT QUẢ")).toBeInTheDocument();
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(1);
  });

  it("closes the confirm dialog with Làm tiếp without submitting", async () => {
    stubViewport(1280);
    const api = setup(view());
    renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    fireEvent.click(within(panel).getByRole("button", { name: "Nộp bài" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Nộp bài" })).getByRole("button", { name: "Làm tiếp" }));
    expect(screen.queryByRole("dialog", { name: "Nộp bài" })).toBeNull();
    expect(api.to("POST", "/attempts/at1/submit")).toHaveLength(0);
  });

  it("shows the remaining time inside the confirm dialog", async () => {
    stubViewport(1280);
    setup(view());
    renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    fireEvent.click(within(panel).getByRole("button", { name: "Nộp bài" }));
    expect(screen.getByRole("dialog", { name: "Nộp bài" })).toHaveTextContent(/Còn 52 phút \d+ giây/);
  });

  it("closes the confirm dialog at time-up and keeps the retry message visible", async () => {
    stubViewport(1280);
    setup(view({ deadlineMs: 1500 }), { "POST /attempts/at1/submit": { status: 500, json: { error: "internal" } } });
    renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    fireEvent.click(within(panel).getByRole("button", { name: "Nộp bài" }));
    const banner = await screen.findByText("Hết giờ nhưng chưa nộp được bài. Đang thử lại…");
    expect(banner).toHaveClass("sticky", "top-0");
    expect(screen.queryByRole("dialog", { name: "Nộp bài" })).toBeNull();
  });

  it("forgets an open confirm dialog or sheet when the viewport crosses lg", async () => {
    const vp = stubViewport(1280);
    setup(view());
    renderTake();
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    fireEvent.click(within(panel).getByRole("button", { name: "Nộp bài" }));
    act(() => vp.resize(800));
    fireEvent.click(screen.getByRole("button", { name: "Danh sách câu hỏi" }));
    act(() => vp.resize(1280));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => vp.resize(800));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the current question and answers when the viewport crosses lg", async () => {
    const vp = stubViewport(1280);
    setup(view());
    renderTake();
    await screen.findByRole("complementary", { name: "Bảng số câu" });
    fireEvent.click(choices()[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Câu 2 ›" }));
    act(() => vp.resize(800));
    expect(screen.getByText("Câu hỏi hai")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Bảng số câu" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "‹ Câu 1" }));
    expect(choices()[0]).toHaveAttribute("aria-pressed", "true");
  });
});
