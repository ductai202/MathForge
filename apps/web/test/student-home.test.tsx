import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { StudentAssignment, StudentAssignmentDetail } from "@ttc/core";
import { mockApi, renderRoute, student } from "./helpers";

const base: StudentAssignment = {
  id: "a1", examTitle: "Đề số 02", mode: "test", className: "HSA K25", questionCount: 50, durationMinutes: 75,
  opensAt: "2026-12-14T01:00:00.000Z", dueAt: "2026-12-20T15:00:00.000Z", maxAttempts: 1, attemptsUsed: 0,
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
    ...base, description: null, reveal: "after_due", shuffleQuestions: true, shuffleChoices: false, topics: ["Hàm số"], ...o,
  });

  it("starts a practice attempt and navigates", async () => {
    const api = mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a3": { json: detail({ ...practice, mode: "practice" }) },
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
