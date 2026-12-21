import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { EssayQueue, EssayReviewView } from "@ttc/core";
import { mockApi, renderRoute, stubViewport, teacher } from "./helpers";

const t = (s: string) => [{ type: "text" as const, text: s }];

const queue = (o: Partial<EssayQueue> = {}): EssayQueue => ({
  pendingTotal: 2,
  rows: [
    { attemptId: "a1", number: 1, studentName: "Nguyễn Minh Anh", className: "10A1", examTitle: "Đẳng thức vectơ", submittedAt: "2026-12-18T13:44:00Z", status: "pending", ai: "suggested", points: null, maxPoints: 2 },
    { attemptId: "a2", number: 1, studentName: "Trần Quốc Huy", className: "10A1", examTitle: "Đẳng thức vectơ", submittedAt: "2026-12-18T13:50:00Z", status: "pending", ai: "none", points: null, maxPoints: 2 },
  ],
  nextCursor: null,
  ...o,
});

const review = (o: Partial<EssayReviewView> = {}): EssayReviewView => ({
  ref: { attemptId: "a1", number: 1 },
  studentName: "Nguyễn Minh Anh",
  className: "10A1",
  examTitle: "Đẳng thức vectơ",
  submittedAt: "2026-12-18T13:44:00Z",
  position: { index: 2, total: 5, prev: { attemptId: "a0", number: 1 }, next: { attemptId: "a2", number: 1 } },
  question: {
    content: t("Chứng minh đẳng thức vectơ"),
    groupContent: null,
    rubric: [
      { text: "MA + MC = 2·MO", points: 0.75 },
      { text: "MB + MD = 2·MO", points: 0.75 },
      { text: "Cộng hai vế và kết luận", points: 0.5 },
    ],
    maxPoints: 2,
    solution: t("Lời giải mẫu"),
  },
  answer: { text: "MA + MC = 2MO", images: [{ id: "i1", url: "/api/v1/essay-images/i1" }, { id: "i2", url: "/api/v1/essay-images/i2" }] },
  review: { status: "pending", steps: null, points: null, comment: null, confirmedAt: null },
  ai: { status: "none", provider: null, model: null, steps: null, note: null, error: null, finishedAt: null },
  aiAvailable: true,
  ...o,
});

const suggested = (): EssayReviewView["ai"] => ({
  status: "suggested", provider: "claude", model: "claude-opus-5-5", finishedAt: "2026-12-18T14:00:00Z", error: null,
  steps: [
    { points: 0.75, reason: "viết đúng và nêu O là trung điểm AC.", uncertain: false },
    { points: 0.75, reason: "đúng, có nêu O là trung điểm BD.", uncertain: false },
    { points: 0.25, reason: "kết luận thiếu dấu vectơ ở dòng cuối.", uncertain: true },
  ],
  note: "Chữ viết hơi mờ ở dòng cuối.",
});

beforeEach(() => localStorage.clear());

describe("teacher essay queue", () => {
  function setup(extra: Parameters<typeof mockApi>[0] = {}) {
    return mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /classes": { json: [{ id: "c1", name: "10A1", code: "10A1", selfRegister: false, archivedAt: null, studentCount: 30, pendingCount: 0, openAssignments: 1, avg10: null, grade: 10 }] },
      "GET /teacher/essays": ({ search }) => {
        const p = new URLSearchParams(search);
        return { json: p.get("status") === "confirmed" ? queue({ pendingTotal: 2, rows: [{ ...queue().rows[0]!, status: "confirmed", points: 1.75 }] }) : queue() };
      },
      ...extra,
    });
  }

  it("lists pending essays with AI state, filters by status and class", async () => {
    const api = setup();
    renderRoute("/teacher/grading");
    expect(await screen.findByRole("heading", { name: "Chấm tự luận" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Chấm tự luận" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByText("2 bài chờ chấm")).toBeInTheDocument();
    const rows = within(await screen.findByRole("region", { name: "Hàng chờ chấm" })).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Nguyễn Minh Anh");
    expect(rows[1]).toHaveTextContent("10A1");
    expect(rows[1]).toHaveTextContent("Đẳng thức vectơ · câu 1");
    expect(rows[1]).toHaveTextContent("AI ĐÃ ĐỀ XUẤT");
    expect(rows[2]).toHaveTextContent("CHỜ CHẤM");
    expect(within(rows[1]!).getByRole("link", { name: "Chấm ›" })).toHaveAttribute("href", "/teacher/grading/a1/1");

    fireEvent.click(screen.getByRole("button", { name: "Đã chốt" }));
    expect(await screen.findByText("ĐÃ CHỐT · 1,75")).toBeInTheDocument();
    expect(api.calls.some((c) => c.path === "/teacher/essays" && c.search.includes("status=confirmed"))).toBe(true);
    expect(screen.getByRole("link", { name: "Xem ›" })).toBeInTheDocument();

    await screen.findByRole("option", { name: "10A1" });
    fireEvent.change(screen.getByLabelText("Lọc theo lớp"), { target: { value: "c1" } });
    await waitFor(() => expect(api.calls.some((c) => c.path === "/teacher/essays" && c.search.includes("classId=c1"))).toBe(true));
  });

  it("shows AI errors and refusals, an empty state and 'Xem thêm'", async () => {
    setup({
      "GET /teacher/essays": () => ({
        json: queue({
          rows: [
            { ...queue().rows[0]!, ai: "error" },
            { ...queue().rows[1]!, attemptId: "a3", ai: "refused" },
          ],
          nextCursor: "next-1",
        }),
      }),
    });
    renderRoute("/teacher/grading");
    expect(await screen.findByText("AI LỖI")).toBeInTheDocument();
    expect(screen.getByText("AI TỪ CHỐI")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xem thêm" })).toBeInTheDocument();
  });

  it("says so when nothing is waiting", async () => {
    setup({ "GET /teacher/essays": { json: queue({ pendingTotal: 0, rows: [] }) } });
    renderRoute("/teacher/grading");
    expect(await screen.findByText("Không có bài nào chờ chấm.")).toBeInTheDocument();
  });

  it("is a table inside a scroll box, so a phone page never scrolls sideways", async () => {
    stubViewport(375);
    setup();
    renderRoute("/teacher/grading");
    const box = await screen.findByRole("region", { name: "Hàng chờ chấm" });
    expect(box).toHaveClass("overflow-x-auto", "max-w-full");
    expect(box.querySelector("table")).not.toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });
});

describe("teacher essay grading screen", () => {
  function setup(view: EssayReviewView, extra: Parameters<typeof mockApi>[0] = {}) {
    return mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /teacher/essays/a1/1": { json: view },
      "GET /teacher/essays/a2/1": { json: review({ ref: { attemptId: "a2", number: 1 }, studentName: "Trần Quốc Huy", position: { index: 3, total: 5, prev: { attemptId: "a1", number: 1 }, next: null } }) },
      "GET /teacher/essays": { json: queue() },
      "GET /classes": { json: [] },
      ...extra,
    });
  }

  it("runs the AI, fills the scores, confirms and moves to the next essay", async () => {
    const api = setup(review(), {
      "POST /teacher/essays/a1/1/ai": { json: review({ ai: suggested() }) },
      "PUT /teacher/essays/a1/1": { json: { attemptStatus: "awaiting_review", score: null } },
    });
    const { router } = renderRoute("/teacher/grading/a1/1");
    expect(await screen.findByText("Nguyễn Minh Anh · 10A1 · Câu 1 · bài 2/5")).toBeInTheDocument();
    expect(screen.getByText("Bài làm · 2 ảnh")).toBeInTheDocument();
    expect(screen.getByText("Thang chấm · tối đa 2 điểm")).toBeInTheDocument();
    expect(screen.getByText("Điểm chỉ vào bảng điểm sau khi thầy xác nhận.")).toBeInTheDocument();
    expect(screen.getByText("AI chỉ nhận bài làm, đề và thang chấm, không nhận tên, số điện thoại, lớp.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "AI đề xuất" }));
    expect(await screen.findByText("AI đề xuất 0,25: kết luận thiếu dấu vectơ ở dòng cuối.")).toBeInTheDocument();
    expect(screen.getByLabelText("Điểm bước 3")).toHaveValue(0.25);
    expect(screen.getByLabelText("Điểm bước 1")).toHaveValue(0.75);
    expect(screen.getByText("AI KHÔNG ĐỌC CHẮC")).toBeInTheDocument();
    expect(screen.getByText("Chữ viết hơi mờ ở dòng cuối.")).toBeInTheDocument();
    expect(screen.getByText("1,75 / 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI đề xuất lại" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nhận xét gửi học sinh"), { target: { value: "Em nhớ ghi dấu vectơ ở kết luận." } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận điểm" }));
    await waitFor(() => expect(api.to("PUT", "/teacher/essays/a1/1")).toHaveLength(1));
    expect(api.to("PUT", "/teacher/essays/a1/1")[0]!.body).toEqual({ steps: [0.75, 0.75, 0.25], comment: "Em nhớ ghi dấu vectơ ở kết luận." });
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher/grading/a2/1"));
    expect(await screen.findByRole("status")).toHaveTextContent("Đã chốt 1,75 điểm.");
    expect(await screen.findByText(/Trần Quốc Huy · 10A1 · Câu 1 · bài 3\/5/)).toBeInTheDocument();
  });

  it("goes back to the queue after the last essay", async () => {
    setup(review({ position: { index: 5, total: 5, prev: null, next: null }, ai: suggested() }), {
      "PUT /teacher/essays/a1/1": { json: { attemptStatus: "submitted", score: 2 } },
    });
    const { router } = renderRoute("/teacher/grading/a1/1");
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận điểm" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher/grading"));
  });

  it("shows the provider's error to the teacher and keeps manual grading possible", async () => {
    const api = setup(review(), {
      "POST /teacher/essays/a1/1/ai": {
        json: review({ ai: { status: "error", provider: "claude", model: "m", steps: null, note: null, finishedAt: "2026-12-18T14:00:00Z",
          error: { code: "auth_failed", message: "Key không hợp lệ hoặc hết quyền. Kiểm tra lại key ở Cài đặt AI. (401: invalid)" } } }),
      },
      "PUT /teacher/essays/a1/1": { json: { attemptStatus: "awaiting_review", score: null } },
    });
    renderRoute("/teacher/grading/a1/1");
    fireEvent.click(await screen.findByRole("button", { name: "AI đề xuất" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Key không hợp lệ");
    fireEvent.change(screen.getByLabelText("Điểm bước 1"), { target: { value: "0.5" } });
    fireEvent.change(screen.getByLabelText("Điểm bước 2"), { target: { value: "0.75" } });
    fireEvent.change(screen.getByLabelText("Điểm bước 3"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận điểm" }));
    await waitFor(() => expect(api.to("PUT", "/teacher/essays/a1/1")).toHaveLength(1));
    expect(api.to("PUT", "/teacher/essays/a1/1")[0]!.body).toEqual({ steps: [0.5, 0.75, 0], comment: "" });
  });

  it("tells the teacher when the AI refused", async () => {
    setup(review(), {
      "POST /teacher/essays/a1/1/ai": {
        json: review({ ai: { status: "refused", provider: "claude", model: "m", steps: null, note: null, finishedAt: "2026-12-18T14:00:00Z",
          error: { code: "refused", message: "AI từ chối chấm bài này. Thầy chấm tay." } } }),
      },
    });
    renderRoute("/teacher/grading/a1/1");
    fireEvent.click(await screen.findByRole("button", { name: "AI đề xuất" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("AI từ chối chấm bài này. Thầy chấm tay.");
  });

  it("shows a server rejection of the AI request (409) in Vietnamese", async () => {
    setup(review(), { "POST /teacher/essays/a1/1/ai": { status: 409, json: { error: "ai_running" } } });
    renderRoute("/teacher/grading/a1/1");
    fireEvent.click(await screen.findByRole("button", { name: "AI đề xuất" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("AI đang chấm bài này. Đợi một lúc rồi thử lại.");
  });

  it("disables the AI button and says so while the AI is running", async () => {
    let release: (v: Response) => void = () => {};
    setup(review(), {
      "POST /teacher/essays/a1/1/ai": () => new Promise<Response>((res) => (release = res)) as never,
    });
    renderRoute("/teacher/grading/a1/1");
    fireEvent.click(await screen.findByRole("button", { name: "AI đề xuất" }));
    expect(await screen.findByRole("status")).toHaveTextContent("AI đang chấm…");
    expect(screen.getByRole("button", { name: "AI đề xuất" })).toBeDisabled();
    release(new Response(JSON.stringify(review({ ai: suggested() })), { status: 200 }));
    expect(await screen.findByText(/AI đề xuất 0,75: viết đúng/)).toBeInTheDocument();
  });

  it("offers a link to enable the AI when it is not available", async () => {
    setup(review({ aiAvailable: false }));
    renderRoute("/teacher/grading/a1/1");
    expect(await screen.findByRole("link", { name: "Bật AI hỗ trợ chấm" })).toHaveAttribute("href", "/teacher/settings/ai");
    expect(screen.queryByRole("button", { name: "AI đề xuất" })).toBeNull();
  });

  it("blocks a step score above its maximum", async () => {
    setup(review());
    renderRoute("/teacher/grading/a1/1");
    fireEvent.change(await screen.findByLabelText("Điểm bước 1"), { target: { value: "1" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Điểm bước 1 tối đa 0,75.");
    expect(screen.getByRole("button", { name: "Xác nhận điểm" })).toBeDisabled();
  });

  it("will not confirm while a step is empty", async () => {
    setup(review());
    renderRoute("/teacher/grading/a1/1");
    fireEvent.change(await screen.findByLabelText("Điểm bước 1"), { target: { value: "0.5" } });
    expect(screen.getByRole("button", { name: "Xác nhận điểm" })).toBeDisabled();
  });

  it("shows whole photo thumbnails (contain, not cover)", async () => {
    setup(review());
    renderRoute("/teacher/grading/a1/1");
    const img = await screen.findByAltText("Ảnh bài làm trang 2");
    expect(img).toHaveClass("object-contain");
    expect(img).not.toHaveClass("object-cover");
  });

  it("opens an enlarged photo in a dialog", async () => {
    setup(review());
    renderRoute("/teacher/grading/a1/1");
    fireEvent.click(await screen.findByRole("button", { name: "Phóng to ảnh trang 2" }));
    const dlg = screen.getByRole("dialog", { name: "Ảnh bài làm trang 2" });
    expect(within(dlg).getByRole("img")).toHaveAttribute("src", "/api/v1/essay-images/i2");
    fireEvent.click(within(dlg).getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the confirmed scores of an already graded essay", async () => {
    setup(review({ review: { status: "confirmed", steps: [0.75, 0.5, 0.5], points: 1.75, comment: "Tốt", confirmedAt: "2026-12-19T01:00:00Z" } }));
    renderRoute("/teacher/grading/a1/1");
    expect(await screen.findByLabelText("Điểm bước 2")).toHaveValue(0.5);
    expect(screen.getByLabelText("Nhận xét gửi học sinh")).toHaveValue("Tốt");
    expect(screen.queryByRole("button", { name: "AI đề xuất" })).toBeNull();
  });

  it("shows a not-found message with a way back", async () => {
    setup(review(), { "GET /teacher/essays/a1/1": { status: 404, json: { error: "not_found" } } });
    renderRoute("/teacher/grading/a1/1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy bài này.");
    expect(screen.getByRole("link", { name: "Về hàng chờ" })).toHaveAttribute("href", "/teacher/grading");
  });

  it("stacks into one column on a phone, with no fixed widths wider than the screen", async () => {
    stubViewport(375);
    setup(review());
    const { container } = renderRoute("/teacher/grading/a1/1");
    await screen.findByText("Thang chấm · tối đa 2 điểm");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    // Both columns may shrink below their flex basis (min-w-0) and wrap onto their own row.
    for (const sec of [screen.getByRole("region", { name: "Bài làm" }), screen.getByRole("region", { name: "Thang chấm" })]) {
      expect(sec.className).toContain("min-w-0");
    }
    expect(container.querySelector("[style*='width']")).toBeNull();
  });
});

describe("teacher shortcuts to essay grading", () => {
  it("shows the pending essays on the overview", async () => {
    mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /teacher/settings": { json: { displayName: "Thầy Long", username: "thaylong", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: true, revealAfterDue: false, autoApprove: false } } },
      "GET /teacher/overview": {
        json: { students: 10, openClasses: 1, submissions7d: 3, submissionsPrev7d: 1, topClass: null,
          todos: { pendingMembers: 0, pendingClassId: null, flaggedExams: 0, flaggedQuestions: 0, resetRequests: 0, pendingEssays: 4 },
          openAssignments: [], guests: { new7d: 0, uncontacted: 0 }, openGuestLinks: [] },
      },
    });
    renderRoute("/teacher");
    const link = (await screen.findByText("bài tự luận chờ chấm")).closest("a")!;
    expect(link).toHaveTextContent("4");
    expect(link).toHaveAttribute("href", "/teacher/grading");
  });

  it("marks a pending-review row in the score table", async () => {
    const asg = { id: "a2", examId: "e1", examTitle: "Đề số 02", mode: "test", targetsLabel: "HSA K25", opensAt: "2026-12-18T12:30:00Z", dueAt: null, submitted: 1, targeted: 2, avgScore: null, maxScore: 3 };
    mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /assignments": { json: [asg] },
      "GET /assignments/a2/scores": {
        json: { assignment: asg, stats: { submitted: 0, awaitingReview: 1, targeted: 2, avgScore: null, topScore: null, avgDurationMinutes: null },
          rows: [{ studentId: "s1", name: "Trần Quốc Huy", username: "TTC-1", attemptId: "t1", score: null, durationMinutes: 40, submittedAt: "2026-12-18T13:44:00Z", autoSubmitted: false, pendingReview: true }] },
      },
      "GET /assignments/a2/question-stats": { json: { assignment: asg, counted: 0, questions: [], mostMissed: [] } },
    });
    renderRoute("/teacher/scores");
    const link = await screen.findByRole("link", { name: "Chờ chấm" });
    expect(link).toHaveAttribute("href", "/teacher/grading");
    expect(screen.getByText("1 bài chờ chấm")).toBeInTheDocument();
    expect(screen.queryByText("Chưa làm")).toBeNull();
  });
});
