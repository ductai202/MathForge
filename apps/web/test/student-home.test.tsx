import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { StudentAssignment, StudentAssignmentDetail } from "@ttc/core";
import { mockApi, renderRoute, student } from "./helpers";

const base: StudentAssignment = {
  id: "a1", examTitle: "Đề số 02", mode: "test", className: "HSA K25", questionCount: 50, durationMinutes: 75,
  opensAt: "2026-12-14T01:00:00.000Z", dueAt: "2026-12-20T15:00:00.000Z", maxAttempts: 1, attemptsUsed: 0, pendingReview: false,
  tags: ["Hàm số"], topics: [], state: "not_started", current: null, best: null,
};
const inProgress: StudentAssignment = {
  ...base, id: "a2", examTitle: "Đề đang làm", attemptsUsed: 1, state: "in_progress",
  current: { attemptId: "at1", answered: 17, deadlineAt: new Date(Date.now() + 52 * 60_000 - 30_000).toISOString() },
};
const practice: StudentAssignment = {
  ...base, id: "a3", examTitle: "Hàm số mũ", mode: "practice", questionCount: 30, durationMinutes: null, dueAt: null, maxAttempts: null,
  tags: ["Mũ – logarit"], state: "in_progress", attemptsUsed: 1, current: { attemptId: "at2", answered: 12, deadlineAt: null },
};
const done: StudentAssignment = {
  ...base, id: "a4", examTitle: "Đề minh họa", attemptsUsed: 1, state: "done",
  best: { attemptId: "at3", score: 38, maxScore: 50, submittedAt: "2026-12-12T03:00:00.000Z", durationMinutes: 68 },
};
const retake: StudentAssignment = {
  ...base, id: "a6", examTitle: "Đề làm lại", maxAttempts: null, dueAt: null, attemptsUsed: 2, state: "not_started",
  best: { attemptId: "at9", score: 7.5, maxScore: 10, submittedAt: "2026-12-12T03:00:00.000Z", durationMinutes: 40 },
};
const fresh: StudentAssignment = { ...base, id: "a5", examTitle: "Đề mới" };

describe("student home", () => {
  it("shows resume banner and filters", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [fresh, inProgress, practice, done] } });
    renderRoute("/");
    const banner = await screen.findByRole("link", { name: /ĐANG LÀM DỞ/ });
    expect(banner).toHaveAttribute("href", "/attempts/at1");
    expect(banner).toHaveTextContent("ĐANG LÀM DỞ · còn 52 phút");
    expect(banner).toHaveTextContent("17/50 câu");
    expect(screen.getByText("Chưa làm · Bắt đầu ›")).toBeInTheDocument();
    expect(screen.getByText("12/30 câu · Ôn tiếp ›")).toBeInTheDocument();
    expect(screen.getAllByText("50 câu · 75 phút · Hạn 20/12, 22:00").length).toBeGreaterThan(0);
    expect(screen.getByText("30 câu · không giới hạn giờ")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Đã xong" }));
    const list = screen.getByRole("list", { name: "Đề được giao" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent("38/50");
    expect(within(cards[0]!).getByRole("link")).toHaveAttribute("href", "/attempts/at3/result");

    fireEvent.click(screen.getByRole("button", { name: "Chưa làm" }));
    expect(within(screen.getByRole("list", { name: "Đề được giao" })).getAllByRole("listitem")).toHaveLength(3);
  });

  it("shows the best result and a retake action for a submitted unlimited assignment", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [fresh, retake] } });
    renderRoute("/");
    await screen.findByText("Đề làm lại");
    const card = within(screen.getByRole("list", { name: "Đề được giao" })).getByText("Đề làm lại").closest("li")!;
    expect(card).toHaveTextContent("Đã làm 2 lượt · tốt nhất 7,5/10 · Làm lại ›");
    expect(card).not.toHaveTextContent("Chưa làm");
    expect(card).toHaveTextContent("Nộp 12/12 · 40 phút");
    expect(within(card).getByRole("link")).toHaveAttribute("href", "/assignments/a6");

    fireEvent.click(screen.getByRole("button", { name: "Chưa làm" }));
    let titles = within(screen.getByRole("list", { name: "Đề được giao" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(titles).toHaveLength(1);
    expect(titles[0]).toContain("Đề mới");
    fireEvent.click(screen.getByRole("button", { name: "Đã xong" }));
    titles = within(screen.getByRole("list", { name: "Đề được giao" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(titles).toHaveLength(1);
    expect(titles[0]).toContain("Đề làm lại");
  });

  it("filters by tag", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [fresh, practice] } });
    renderRoute("/");
    await screen.findByText("Đề mới");
    fireEvent.change(screen.getByLabelText("Chuyên đề"), { target: { value: "Mũ – logarit" } });
    const cards = within(screen.getByRole("list", { name: "Đề được giao" })).getAllByRole("listitem");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent("Hàm số mũ");
  });
});

describe("home topic dropdown", () => {
  it("lists a question-level-only topic without ?tag= and filtering by it works", async () => {
    const withTopic: StudentAssignment = { ...base, id: "q1", examTitle: "Đề có chuyên đề câu", tags: ["hsa"], topics: ["Hình học không gian"] };
    const other: StudentAssignment = { ...base, id: "q2", examTitle: "Đề khác", tags: ["hsa"], topics: ["Xác suất"] };
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [withTopic, other] } });
    renderRoute("/");
    await screen.findByText("Đề có chuyên đề câu");
    const select = screen.getByLabelText("Chuyên đề");
    expect(within(select).getByRole("option", { name: "Hình học không gian" })).toBeInTheDocument();
    expect(within(select).getByRole("option", { name: "Xác suất" })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "Hình học không gian" } });
    expect(screen.queryByText("Đề khác")).toBeNull();
    expect(screen.getByText("Đề có chuyên đề câu")).toBeInTheDocument();
  });
});

describe("home tag param", () => {
  it("filters by a topic that exists only at question level", async () => {
    const withTopic: StudentAssignment = { ...base, id: "q1", examTitle: "Đề có chuyên đề câu", tags: ["hsa"], topics: ["Hình học không gian"] };
    const other: StudentAssignment = { ...base, id: "q2", examTitle: "Đề khác", tags: ["hsa"], topics: ["Xác suất"] };
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [withTopic, other] } });
    renderRoute("/?tag=H%C3%ACnh%20h%E1%BB%8Dc%20kh%C3%B4ng%20gian");
    await screen.findByText("Đề có chuyên đề câu");
    expect(screen.queryByText("Đề khác")).toBeNull();
    expect(screen.getByLabelText("Chuyên đề")).toHaveValue("Hình học không gian");
  });

  it("presets the topic filter from ?tag= and ignores unknown tags", async () => {
    const mk = (id: string, title: string, tag: string): StudentAssignment => ({ ...base, id, examTitle: title, tags: [tag] });
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [mk("x1", "Đề hàm số", "ham-so"), mk("x2", "Đề xác suất", "xac-suat")] } });
    const { unmount } = renderRoute("/?tag=ham-so");
    await screen.findByText("Đề hàm số");
    expect(screen.queryByText("Đề xác suất")).toBeNull();
    expect(screen.getByLabelText("Chuyên đề")).toHaveValue("ham-so");
    unmount();
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [mk("x1", "Đề hàm số", "ham-so"), mk("x2", "Đề xác suất", "xac-suat")] } });
    renderRoute("/?tag=khong-co");
    await screen.findByText("Đề hàm số");
    expect(screen.getByText("Đề xác suất")).toBeInTheDocument();
  });
});

describe("assignment detail", () => {
  const detail = (o: Partial<StudentAssignmentDetail> = {}): StudentAssignmentDetail => ({
    ...base, dueAt: "2099-12-20T15:00:00.000Z", description: null, reveal: "after_due", shuffleQuestions: true, shuffleChoices: false, topics: ["Hàm số"], ...o,
  });

  it("starts a practice attempt and navigates", async () => {
    const api = mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a3": { json: detail({ ...practice, mode: "practice", state: "not_started", attemptsUsed: 0, current: null }) },
      "POST /me/assignments/a3/attempts": { status: 201, json: { attemptId: "at2", mode: "practice" } },
    });
    const { router } = renderRoute("/assignments/a3");
    fireEvent.click(await screen.findByRole("button", { name: "Bắt đầu làm bài" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/practice/at2"));
    expect(api.to("POST", "/me/assignments/a3/attempts")).toHaveLength(1);
  });

  it("renders info tiles and notes", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a1": { json: detail() } });
    renderRoute("/assignments/a1");
    await screen.findByText("Lưu ý khi làm bài");
    expect(screen.getByText("75′")).toBeInTheDocument();
    expect(screen.getByText("0/1")).toBeInTheDocument();
    expect(screen.getByText(/Thứ tự câu .* xáo trộn/)).toBeInTheDocument();
    expect(screen.getByText(/Lời giải mở sau hạn nộp/)).toBeInTheDocument();
  });

  it("shows the best result link and a retake label", async () => {
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a6": { json: detail({ ...retake, maxAttempts: null }) },
    });
    renderRoute("/assignments/a6");
    expect(await screen.findByRole("button", { name: "Làm lại" })).toBeEnabled();
    expect(screen.getByRole("link", { name: /Kết quả tốt nhất/ })).toHaveAttribute("href", "/attempts/at9/result");
    expect(screen.getByText(/7,5\/10/)).toBeInTheDocument();
  });

  it("closed assignment: disabled start with explanation", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a1": { json: detail({ state: "closed" }) } });
    renderRoute("/assignments/a1");
    expect(await screen.findByRole("button", { name: "Bắt đầu làm bài" })).toBeDisabled();
    expect(screen.getByText("Đã hết hạn nộp")).toBeInTheDocument();
  });

  it("exhausted attempts: disabled start with explanation", async () => {
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a1": { json: detail({ maxAttempts: 1, attemptsUsed: 1, state: "done", best: done.best }) },
    });
    renderRoute("/assignments/a1");
    expect(await screen.findByRole("button", { name: "Đã hết lượt" })).toBeDisabled();
    expect(screen.getByRole("link", { name: /Kết quả tốt nhất/ })).toHaveAttribute("href", "/attempts/at3/result");
  });

  it("M4: past due date with attempts left (state done): the retake button is disabled with the closed explanation", async () => {
    const past = new Date(Date.now() - 3_600_000).toISOString();
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a6": { json: detail({ ...retake, maxAttempts: null, dueAt: past }) },
    });
    renderRoute("/assignments/a6");
    expect(await screen.findByRole("button", { name: "Làm lại" })).toBeDisabled();
    expect(screen.getByText("Đã hết hạn nộp")).toBeInTheDocument();
  });

  it("not yet open: disabled start with explanation", async () => {
    const opens = new Date(Date.now() + 86_400_000).toISOString();
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a1": { json: detail({ opensAt: opens }) } });
    renderRoute("/assignments/a1");
    expect(await screen.findByRole("button", { name: "Bắt đầu làm bài" })).toBeDisabled();
    expect(screen.getByText(/Chưa đến giờ mở đề/)).toBeInTheDocument();
  });

  it("in progress: links to the attempt instead of starting a new one", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a2": { json: detail({ ...inProgress }) } });
    renderRoute("/assignments/a2");
    expect(await screen.findByRole("link", { name: "Làm tiếp" })).toHaveAttribute("href", "/attempts/at1");
    expect(screen.queryByRole("button", { name: "Bắt đầu làm bài" })).toBeNull();
  });

  it("in progress practice: links to /practice", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a3": { json: detail({ ...practice }) } });
    renderRoute("/assignments/a3");
    expect(await screen.findByRole("link", { name: "Ôn tiếp" })).toHaveAttribute("href", "/practice/at2");
  });

  it("maps 409 errors to Vietnamese", async () => {
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a1": { json: detail() },
      "POST /me/assignments/a1/attempts": { status: 409, json: { error: "max_attempts_reached" } },
    });
    renderRoute("/assignments/a1");
    fireEvent.click(await screen.findByRole("button", { name: "Bắt đầu làm bài" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn đã dùng hết lượt làm");
    expect(screen.queryByText(/max_attempts_reached/)).toBeNull();
  });
});

describe("account", () => {
  it("shows profile and joins a class", async () => {
    let joined = false;
    const api = mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /public/config": { json: { zaloUrl: null } },
      "GET /me/classes": () => ({
        json: [
          { id: "c1", name: "Luyện thi HSA K25", teacherName: "Thầy Long", status: "active", studentCount: 38 },
          ...(joined ? [{ id: "c2", name: "Hình không gian", teacherName: "Thầy Long", status: "pending", studentCount: 5 }] : []),
        ],
      }),
      "POST /me/classes/join": () => {
        joined = true;
        return { status: 201, json: { status: "pending" } };
      },
    });
    renderRoute("/me");
    expect(await screen.findByText(/0912 345 678 · Mã HS: TTC-0001/)).toBeInTheDocument();
    expect(await screen.findByText("Đang học")).toBeInTheDocument();
    expect(screen.queryByText("Liên hệ thầy (Zalo)")).toBeNull();
    expect(screen.getByRole("link", { name: /Đổi mật khẩu/ })).toHaveAttribute("href", "/change-password");

    fireEvent.click(screen.getByRole("button", { name: /Tham gia lớp khác bằng mã/ }));
    fireEvent.change(screen.getByLabelText("Mã lớp"), { target: { value: "HKG-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Tham gia" }));
    expect(await screen.findByText("Chờ duyệt")).toBeInTheDocument();
    expect(api.to("POST", "/me/classes/join")[0]!.body).toEqual({ code: "HKG-01" });
  });

  it("logs out from the page header", async () => {
    const api = mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /public/config": { json: { zaloUrl: null } },
      "GET /me/classes": { json: [] },
      "POST /auth/logout": { status: 204 },
    });
    const { router } = renderRoute("/me");
    const header = (await screen.findByRole("heading", { name: "Nguyễn Minh Anh" })).closest("header")!;
    expect(screen.getAllByRole("button", { name: "Đăng xuất" })).toHaveLength(1);
    fireEvent.click(within(header).getByRole("button", { name: "Đăng xuất" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(api.to("POST", "/auth/logout")).toHaveLength(1);
  });

  it("maps join errors", async () => {
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /public/config": { json: { zaloUrl: "https://zalo.me/x" } },
      "GET /me/classes": { json: [] },
      "POST /me/classes/join": { status: 409, json: { error: "already_member" } },
    });
    renderRoute("/me");
    expect(await screen.findByRole("link", { name: /Liên hệ thầy \(Zalo\)/ })).toHaveAttribute("href", "https://zalo.me/x");
    fireEvent.click(screen.getByRole("button", { name: /Tham gia lớp khác bằng mã/ }));
    fireEvent.change(screen.getByLabelText("Mã lớp"), { target: { value: "HKG-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Tham gia" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn đã ở trong lớp này");
  });
});
