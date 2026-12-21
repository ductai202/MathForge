import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttemptView, HistoryItem, ResultView } from "@ttc/core";
import { mockApi, renderRoute, stubViewport, student } from "./helpers";

vi.mock("../src/lib/essay-image", async (orig) => ({
  ...(await orig<typeof import("../src/lib/essay-image")>()),
  toEssayJpeg: vi.fn(async () => new Blob(["jpeg"], { type: "image/jpeg" })),
}));

const t = (s: string) => [{ type: "text" as const, text: s }];

function view(o: { mode?: "test" | "practice"; images?: AttemptView["essayImages"]; answers?: AttemptView["answers"] } = {}): AttemptView {
  const now = Date.now();
  return {
    attempt: {
      id: "a1", assignmentId: "as1", mode: o.mode ?? "test", status: "in_progress",
      startedAt: new Date(now - 60_000).toISOString(), deadlineAt: o.mode === "practice" ? null : new Date(now + 3_000_000).toISOString(),
      serverNow: new Date(now).toISOString(), examTitle: "Đẳng thức vectơ", className: null,
    },
    groups: [],
    items: [
      { position: 1, number: 1, type: "short_answer", groupKey: null, content: t("Tính nhanh giá trị") },
      { position: 2, number: 2, type: "essay", maxPoints: 2, groupKey: null, content: t("Chứng minh đẳng thức vectơ") },
    ],
    answers: o.answers ?? [{ number: 1, response: { text: "3" }, flagged: false }],
    checked: [],
    essayImages: o.images ?? { "2": [{ id: "i1", url: "/api/v1/essay-images/i1" }] },
  };
}

function setup(v: AttemptView, extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /auth/me": { json: { user: student } },
    "GET /attempts/a1": { json: v },
    "PUT /attempts/a1/answers": { json: { savedAt: v.attempt.serverNow, serverNow: v.attempt.serverNow } },
    "POST /attempts/a1/submit": { json: { attemptId: "a1", status: "awaiting_review", score: null, maxScore: 3, autoSubmitted: false } },
    ...extra,
  });
}

const jpegFile = () => new File(["x"], "bai.jpg", { type: "image/jpeg" });
const goToEssay = async () => {
  await screen.findByText("Tính nhanh giá trị");
  fireEvent.click(screen.getByRole("button", { name: "Câu 2 ›" }));
};

describe("student essay answer", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("shows the label, photo and delete button; uploads, autosaves text and deletes", async () => {
    const api = setup(view(), {
      "PUT /attempts/a1/essay-images": { status: 201, json: { id: "i2", url: "/api/v1/essay-images/i2", position: 2 } },
      "DELETE /attempts/a1/essay-images/i1": { status: 204 },
    });
    renderRoute("/attempts/a1");
    await goToEssay();
    expect(screen.getByText("Câu 2 · Tự luận · 2 điểm")).toBeInTheDocument();
    expect(screen.getByText("Trang 1")).toBeInTheDocument();
    expect(screen.getByAltText("Ảnh bài làm trang 1")).toHaveAttribute("src", "/api/v1/essay-images/i1");

    fireEvent.change(screen.getByLabelText("Chụp hoặc chọn ảnh"), { target: { files: [jpegFile()] } });
    await waitFor(() => expect(api.to("PUT", "/attempts/a1/essay-images")).toHaveLength(1));
    const put = api.to("PUT", "/attempts/a1/essay-images")[0]!;
    expect(put.search).toBe("?number=2");
    expect(put.headers.get("content-type")).toBe("image/jpeg");
    expect(await screen.findByText("Trang 2")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Hoặc gõ lời giải (không bắt buộc)"), { target: { value: "MA + MC" } });
    await act(() => vi.advanceTimersByTimeAsync(1600));
    await waitFor(() => expect(api.to("PUT", "/attempts/a1/answers")).toHaveLength(1));
    expect(api.to("PUT", "/attempts/a1/answers")[0]!.body).toEqual({ answers: [{ number: 2, response: { essay: "MA + MC" } }] });

    fireEvent.click(screen.getByRole("button", { name: "Xoá ảnh trang 1" }));
    await waitFor(() => expect(api.to("DELETE", "/attempts/a1/essay-images/i1")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByAltText("Ảnh bài làm trang 2")).toBeNull());
    expect(screen.getByText("Trang 1")).toBeInTheDocument();
  });

  it("shows the server message when a 5th photo is refused", async () => {
    setup(view(), { "PUT /attempts/a1/essay-images": { status: 409, json: { error: "too_many_images" } } });
    renderRoute("/attempts/a1");
    await goToEssay();
    fireEvent.change(screen.getByLabelText("Chụp hoặc chọn ảnh"), { target: { files: [jpegFile()] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Mỗi câu tối đa 4 ảnh.");
  });

  it("takes only as many files as there is room for", async () => {
    let n = 0;
    const api = setup(view(), {
      "PUT /attempts/a1/essay-images": () => ({ status: 201, json: { id: `iN${++n}`, url: `/api/v1/essay-images/iN${n}`, position: n + 1 } }),
    });
    renderRoute("/attempts/a1");
    await goToEssay();
    fireEvent.change(screen.getByLabelText("Chụp hoặc chọn ảnh"), { target: { files: [jpegFile(), jpegFile(), jpegFile(), jpegFile(), jpegFile()] } });
    await waitFor(() => expect(api.to("PUT", "/attempts/a1/essay-images")).toHaveLength(3));
  });

  it("hides the picker once four photos are there", async () => {
    const imgs = [1, 2, 3, 4].map((n) => ({ id: `i${n}`, url: `/api/v1/essay-images/i${n}` }));
    setup(view({ images: { "2": imgs } }));
    renderRoute("/attempts/a1");
    await goToEssay();
    expect(screen.getByText("Trang 4")).toBeInTheDocument();
    expect(screen.queryByLabelText("Chụp hoặc chọn ảnh")).toBeNull();
  });

  it("submits with 'Nộp cho thầy chấm' and tells the student about the waiting state", async () => {
    const api = setup(view());
    renderRoute("/attempts/a1");
    await goToEssay();
    fireEvent.click(screen.getByRole("button", { name: "Nộp cho thầy chấm ›" }));
    const sheet = screen.getByRole("dialog", { name: "Danh sách câu" });
    expect(sheet).toHaveTextContent("Nộp xong bài ở trạng thái chờ thầy chấm. Điểm chính thức hiện khi thầy đã xác nhận.");
    // The photo counts as an answer, so the essay is not listed as blank.
    expect(sheet).toHaveTextContent("Chưa làm 0");
    fireEvent.click(within(sheet).getByRole("button", { name: "Nộp cho thầy chấm" }));
    await waitFor(() => expect(api.to("POST", "/attempts/a1/submit")).toHaveLength(1));
  });

  it("has no 'Kiểm tra' button for an essay in practice mode", async () => {
    stubViewport(1280);
    setup(view({ mode: "practice" }));
    renderRoute("/practice/a1");
    await screen.findByText("Tính nhanh giá trị");
    expect(screen.getByRole("button", { name: "Kiểm tra" })).toBeEnabled();
    fireEvent.click(within(screen.getByRole("complementary")).getByRole("button", { name: "Câu 2" }));
    expect(await screen.findByText("Câu 2 · Tự luận · 2 điểm")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kiểm tra" })).toBeNull();
    expect(screen.getByRole("button", { name: "Nộp cho thầy chấm" })).toBeEnabled();
  });
});

describe("student essay answer on desktop", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the session layout: grid panel beside the question, a single submit label", async () => {
    stubViewport(1280);
    setup(view());
    renderRoute("/attempts/a1");
    const panel = await screen.findByRole("complementary", { name: "Bảng số câu" });
    expect(screen.queryByRole("button", { name: "Danh sách câu hỏi" })).toBeNull();
    expect(screen.queryAllByRole("navigation", { name: "Điều hướng chính" }).length).toBeLessThanOrEqual(1);
    fireEvent.click(within(panel).getByRole("button", { name: "Câu 2" }));
    expect(screen.getByText("Câu 2 · Tự luận · 2 điểm")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Nộp cho thầy chấm" }));
    expect(within(screen.getByRole("dialog", { name: "Nộp bài" })).getByText(/chờ thầy chấm/)).toBeInTheDocument();
  });
});

const essayResult = (o: Partial<ResultView> & { review?: boolean } = {}): ResultView => {
  const graded = !!o.review;
  return {
    attempt: { id: "a1", mode: "test", startedAt: "2026-12-12T13:32:00Z", submittedAt: "2026-12-12T14:40:00Z", autoSubmitted: false,
      durationSeconds: 3000, score: graded ? 2.75 : null, status: graded ? "submitted" : "awaiting_review", maxScore: 3,
      examTitle: "Đẳng thức vectơ", studentName: "Minh Anh" },
    summary: { correct: 0, wrong: 0, blank: 0 },
    byTag: [],
    reveal: graded ? "full" : "awaiting_review",
    revealAt: null,
    questions: [
      {
        position: 2, number: 2, type: "essay", maxPoints: 2, groupKey: null, content: t("Chứng minh đẳng thức vectơ"),
        response: { essay: "MA + MC = 2MO" }, correct: false, points: graded ? 1.75 : 0,
        essay: {
          text: "MA + MC = 2MO",
          images: [{ id: "i1", url: "/api/v1/essay-images/i1" }],
          review: graded
            ? { points: 1.75, maxPoints: 2, comment: "Em nhớ ghi dấu vectơ ở kết luận.", steps: [
                { text: "Bước 1. $\\vec{MA} + \\vec{MC}$", max: 1.5, points: 1.5 }, { text: "Bước 3. Kết luận", max: 0.5, points: 0.25 }] }
            : null,
        },
      },
    ],
  };
};

describe("student essay result", () => {
  beforeEach(() => localStorage.clear());

  it("awaiting review: shows the label and the submitted work, no score", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/a1/result": { json: essayResult() } });
    renderRoute("/attempts/a1/result");
    expect(await screen.findByText("CHỜ THẦY CHẤM")).toBeInTheDocument();
    expect(screen.getByText("Thầy chưa chấm xong. Điểm sẽ hiện khi thầy xác nhận.")).toBeInTheDocument();
    expect(screen.getByText("Bài em đã nộp")).toBeInTheDocument();
    expect(screen.getByText("Trang 1")).toBeInTheDocument();
    expect(screen.getByText("MA + MC = 2MO")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\/ \d/);
    expect(screen.queryByLabelText("Điểm")).toBeNull();
  });

  it("graded: shows the points, each step, the teacher's comment and the submitted work", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/a1/result": { json: essayResult({ review: true }) } });
    renderRoute("/attempts/a1/result");
    fireEvent.click(await screen.findByRole("button", { name: "Câu 2" }));
    expect(screen.getByText("THẦY ĐÃ CHẤM")).toBeInTheDocument();
    expect(screen.getByText("1,75 / 2")).toBeInTheDocument();
    expect(screen.getByText("1,5 / 1,5")).toHaveClass("text-ok");
    expect(screen.getByText("0,25 / 0,5")).toHaveClass("text-warn-ink");
    expect(screen.getByText("Thầy nhận xét: Em nhớ ghi dấu vectơ ở kết luận.")).toBeInTheDocument();
    expect(screen.getByText("Bài em đã nộp")).toBeInTheDocument();
    // Lời giải từng bước dựng bằng KaTeX, không để lộ mã $...$.
    expect(document.querySelector(".katex")).not.toBeNull();
    expect(document.body.textContent).not.toContain("$");
    // Ảnh bài làm hiện trọn ảnh, không cắt.
    expect(screen.getByAltText("Bài làm trang 1")).toHaveClass("object-contain");
    expect(screen.getByAltText("Bài làm trang 1")).not.toHaveClass("object-cover");
  });

  it("a partially graded essay is 'Một phần', not 'Sai', and the topic bar uses points", async () => {
    const r = essayResult({ review: true });
    r.summary = { correct: 0, partial: 1, wrong: 0, blank: 0 };
    r.byTag = [{ tag: "Vectơ", correct: 1.75, total: 2 }];
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/a1/result": { json: r } });
    renderRoute("/attempts/a1/result");
    const cell = await screen.findByRole("button", { name: "Câu 2" });
    expect(cell).toHaveClass("bg-warn-bg");
    expect(cell).not.toHaveClass("bg-bad-bg");
    const tile = screen.getByText("Một phần").parentElement!;
    expect(tile).toHaveTextContent("1");
    expect(screen.getByText("Sai").parentElement).toHaveTextContent("0");
    expect(screen.getByText("1,75/2")).toBeInTheDocument();
  });
});

describe("student history with an essay awaiting review", () => {
  beforeEach(() => localStorage.clear());

  it("shows TỰ LUẬN and 'Chờ thầy chấm' instead of a score", async () => {
    const hist: HistoryItem[] = [
      { attemptId: "a1", examTitle: "Đẳng thức vectơ", mode: "test", score: null, status: "awaiting_review", hasEssay: true, maxScore: 3,
        submittedAt: "2026-12-05T03:00:00.000Z", durationMinutes: 42, scale: 10 },
    ];
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/attempts": { json: hist },
      "GET /me/stats": { json: { avg10: null, doneCount: 0, delta30d: null, recentTests: [], topics: [], weakTopics: [], flaggedCount: 0 } },
    });
    renderRoute("/history");
    const row = (await screen.findByRole("list", { name: "Lịch sử làm bài" })).querySelector("li")!;
    expect(row).toHaveTextContent("TỰ LUẬN");
    expect(row).toHaveTextContent("Chờ thầy chấm");
    expect(row).toHaveTextContent("Xem bài ›");
    expect(row.textContent).not.toMatch(/\/\s*3\b/);
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/attempts/a1/result");
  });
});
