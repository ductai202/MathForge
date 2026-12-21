import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import type { GuestResultView, ResultQuestion } from "@ttc/core";
import { routes } from "../src/router";
import { mockApi } from "./helpers";

const BASE = "/public/k/hsa-thang12";
const t = (s: string) => [{ type: "text" as const, text: s }];

const question: ResultQuestion = {
  position: 1, number: 1, type: "mcq", groupKey: null, content: t("Noi dung cau 1"),
  choices: (["A", "B", "C", "D"] as const).map((k) => ({ key: k, content: t(`phuong an ${k}`) })),
  response: { choice: "A" }, correct: false, points: 0, answer: "B",
};

function view(o: Partial<GuestResultView> = {}, reveal: "full" | "score_only" = "full"): GuestResultView {
  return {
    result: {
      attempt: { id: "at1", mode: "test", startedAt: "2026-12-12T13:32:00Z", submittedAt: "2026-12-12T14:40:00Z",
        autoSubmitted: false, durationSeconds: 4000, score: 31, status: "submitted", maxScore: 50, examTitle: "Kiểm tra mẫu", studentName: "Trần Gia Bảo" },
      summary: { correct: 31, wrong: 15, blank: 4 }, byTag: [], reveal, revealAt: null,
      questions: reveal === "full" ? [question] : [],
    },
    guestName: "Trần Gia Bảo",
    level: "Khá",
    strengths: [],
    showAnswers: false,
    cta: { title: "Muốn tăng điểm?", body: "Thầy gọi tư vấn miễn phí.", zaloUrl: "https://zalo.me/0900000000", facebookUrl: null },
    teacherName: "Thầy Long",
    callbackRequested: false,
    ...o,
  };
}

function renderResult() {
  const router = createMemoryRouter(
    [{ path: "/k/:code", element: <p>TRANG ĐẦU</p> }, { path: "/k/:code/test", element: <p>TRANG LÀM BÀI</p> }, ...routes],
    { initialEntries: ["/k/hsa-thang12/result"] },
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("Guest result /k/:code/result", () => {
  it("shows score, max score, level, guest name and exam title", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view() } });
    renderResult();
    expect(await screen.findByText("Mức đánh giá: Khá")).toBeInTheDocument();
    expect(screen.getByText("31")).toBeInTheDocument();
    expect(screen.getByText("/ 50 điểm")).toBeInTheDocument();
    expect(screen.getByText("Trần Gia Bảo · Kiểm tra mẫu")).toBeInTheDocument();
    expect(screen.getByText("Kết quả đã được lưu. Mở lại link này để xem lại.")).toBeInTheDocument();
  });

  it("lists strengths with Tốt / Cần cải thiện, and hides the section when empty", async () => {
    const mk = (tag: string, verdict: "good" | "improve") => ({ tag, verdict, correct: 1, total: 2 });
    mockApi({
      [`GET ${BASE}/result`]: {
        json: view({ strengths: [mk("A1", "good"), mk("A2", "good"), mk("B1", "improve"), mk("B2", "improve")] }),
      },
    });
    renderResult();
    expect(await screen.findByText("Điểm mạnh & điểm cần cải thiện")).toBeInTheDocument();
    expect(screen.getAllByText("Tốt")).toHaveLength(2);
    expect(screen.getAllByText("Cần cải thiện")).toHaveLength(2);
    expect(screen.getByText("A1")).toBeInTheDocument();
  });

  it("hides the strengths section when there are none", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view() } });
    renderResult();
    await screen.findByText("Mức đánh giá: Khá");
    expect(screen.queryByText("Điểm mạnh & điểm cần cải thiện")).toBeNull();
  });

  it("does not offer answers when showAnswers is false", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view({ showAnswers: false }, "score_only") } });
    renderResult();
    await screen.findByText("Mức đánh giá: Khá");
    expect(screen.queryByText(/Xem đáp án từng câu/)).toBeNull();
    expect(screen.queryByLabelText("Lưới câu")).toBeNull();
  });

  it("opens the answer review in place when showAnswers is true", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view({ showAnswers: true }) } });
    renderResult();
    expect(screen.queryByLabelText("Lưới câu")).toBeNull();
    fireEvent.click(await screen.findByText("Xem đáp án từng câu ›"));
    expect(screen.getByLabelText("Lưới câu")).toBeInTheDocument();
    expect(screen.getByText("Đáp án đúng")).toBeInTheDocument();
  });

  it("posts the callback and then disables the button with a confirmation", async () => {
    const api = mockApi({ [`GET ${BASE}/result`]: { json: view() }, [`POST ${BASE}/callback`]: { status: 204 } });
    renderResult();
    fireEvent.click(await screen.findByRole("button", { name: "Gọi lại tư vấn cho tôi" }));
    const done = await screen.findByRole("button", { name: /Đã gửi/ });
    expect(done).toBeDisabled();
    expect(api.to("POST", `${BASE}/callback`)).toHaveLength(1);
    // Khách có cookie: không gửi SĐT trong body hay URL.
    expect(api.to("POST", `${BASE}/callback`)[0]!.body).toEqual({});
    expect(api.calls.every((c) => !/\d{9,}/.test(c.path + c.search))).toBe(true);
  });

  it("is already done when the callback was requested", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view({ callbackRequested: true }) } });
    renderResult();
    expect(await screen.findByRole("button", { name: /Đã gửi/ })).toBeDisabled();
  });

  it("shows a Vietnamese message on 429 and keeps the button usable", async () => {
    mockApi({
      [`GET ${BASE}/result`]: { json: view() },
      [`POST ${BASE}/callback`]: { status: 429, json: { error: "too_many_attempts", retryAfterSec: 600 } },
    });
    renderResult();
    fireEvent.click(await screen.findByRole("button", { name: "Gọi lại tư vấn cho tôi" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn thao tác quá nhanh, thử lại sau 10 phút.");
    expect(screen.getByRole("button", { name: "Gọi lại tư vấn cho tôi" })).toBeEnabled();
    expect(screen.queryByText(/too_many/)).toBeNull();
  });

  it("renders the teacher CTA title, body and a safe Zalo link", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view({ cta: { title: "Tăng lên 40+ điểm trong 8 tuần?", body: "Nội dung.", zaloUrl: "https://zalo.me/1", facebookUrl: null } }) } });
    renderResult();
    expect(await screen.findByText("Tăng lên 40+ điểm trong 8 tuần?")).toBeInTheDocument();
    const zalo = screen.getByRole("link", { name: "Nhắn Zalo thầy Long" });
    expect(zalo).toHaveAttribute("href", "https://zalo.me/1");
    expect(zalo).toHaveAttribute("target", "_blank");
    expect(zalo).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("hides the Zalo link when zaloUrl is null", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view({ cta: { title: "T", body: "B", zaloUrl: null, facebookUrl: null } }) } });
    renderResult();
    await screen.findByText("T");
    expect(screen.queryByRole("link", { name: /Nhắn Zalo/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Gọi lại tư vấn cho tôi" })).toBeInTheDocument();
  });

  it("never renders a non-http(s) Zalo href", async () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.com", "//evil.com"]) {
      mockApi({ [`GET ${BASE}/result`]: { json: view({ cta: { title: "T", body: "B", zaloUrl: bad, facebookUrl: null } }) } });
      const { unmount } = renderResult();
      await screen.findByText("T");
      expect(screen.queryByRole("link", { name: /Nhắn Zalo/ }), bad).toBeNull();
      unmount();
    }
  });

  it("does not mount the review grid when showAnswers is false even if the server reveals full", async () => {
    mockApi({ [`GET ${BASE}/result`]: { json: view({ showAnswers: false }, "full") } });
    renderResult();
    await screen.findByText("Mức đánh giá: Khá");
    expect(screen.queryByText(/Xem đáp án từng câu/)).toBeNull();
    expect(screen.queryByLabelText("Lưới câu")).toBeNull();
    expect(screen.queryByText("Đáp án đúng")).toBeNull();
  });

  it("shows the Giỏi level and a fractional score with a decimal comma", async () => {
    const base = view();
    mockApi({
      [`GET ${BASE}/result`]: {
        json: view({
          level: "Giỏi",
          result: { ...base.result, attempt: { ...base.result.attempt, score: 31.5, maxScore: 37.5 } },
        }),
      },
    });
    renderResult();
    expect(await screen.findByText("Mức đánh giá: Giỏi")).toBeInTheDocument();
    expect(screen.getByText("31,5")).toBeInTheDocument();
    expect(screen.getByText("/ 37,5 điểm")).toBeInTheDocument();
  });

  it("redirects to the entry page on 401", async () => {
    mockApi({ [`GET ${BASE}/result`]: { status: 401, json: { error: "guest_unauthorized" } } });
    renderResult();
    expect(await screen.findByText("TRANG ĐẦU")).toBeInTheDocument();
  });

  it("redirects to the test page on 409 not_submitted", async () => {
    mockApi({ [`GET ${BASE}/result`]: { status: 409, json: { error: "not_submitted" } } });
    renderResult();
    await waitFor(() => expect(screen.getByText("TRANG LÀM BÀI")).toBeInTheDocument());
  });
});
