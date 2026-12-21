import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TeacherStudentStats } from "@ttc/core";
import { mockApi, renderRoute, teacher } from "./helpers";

const data = (o: Partial<TeacherStudentStats> = {}): TeacherStudentStats => ({
  avg10: 7.6, doneCount: 14, delta30d: -0.3,
  recentTests: [{ attemptId: "at1", examTitle: "Kiểm tra 1", score10: 7.6, submittedAt: "2026-12-10T03:00:00.000Z" }],
  topics: [
    { key: "ham-so", tag: "Hàm số", correct: 40, total: 50, pct: 80 },
    { key: "xac-suat", tag: "Xác suất", correct: 2, total: 4, pct: 50 },
  ],
  weakTopics: [], flaggedCount: 3,
  student: { id: "s1", name: "Nguyễn Minh Anh", username: "TTC-0001", phone: "0912345678", classNames: ["HSA K25", "Hình không gian"] },
  history: [{ attemptId: "at1", examTitle: "Kiểm tra chương Hàm số", mode: "test", score: 36, status: "submitted", hasEssay: false, maxScore: 50, submittedAt: "2026-12-05T03:00:00.000Z", durationMinutes: 42, scale: 10 }],
  ...o,
});

const setup = (res: { json?: unknown; status?: number }) =>
  mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /students/s1/stats": res });

afterEach(() => vi.unstubAllGlobals());

describe("teacher student statistics", () => {
  it("shows header, teacher labels, topics table and history link", async () => {
    setup({ json: data() });
    renderRoute("/teacher/students/s1");
    expect(await screen.findByRole("heading", { name: "Nguyễn Minh Anh" })).toBeInTheDocument();
    expect(screen.getByText("TTC-0001 · 0912 345 678 · HSA K25, Hình không gian")).toBeInTheDocument();
    expect(screen.getByText("Điểm TB kiểm tra /10")).toBeInTheDocument();
    expect(screen.getByText("so với tháng trước").previousElementSibling).toHaveTextContent("−0,3");
    const topics = within(screen.getByRole("heading", { name: "Theo chuyên đề" }).closest("section")!);
    expect(topics.getByRole("row", { name: /Hàm số.*40\/50.*80%/ })).toBeInTheDocument();
    expect(topics.getByRole("row", { name: /Xác suất.*ít dữ liệu.*2\/4.*50%/ })).toBeInTheDocument();
    expect(screen.queryByText("Cần ôn thêm")).toBeNull();
    const link = screen.getByRole("link", { name: "Kiểm tra chương Hàm số" });
    expect(link).toHaveAttribute("href", "/teacher/attempts/at1");
    expect(link.closest("tr")).toHaveTextContent("7,2");
  });

  it("handles a student with no attempts", async () => {
    setup({ json: data({ avg10: null, delta30d: null, doneCount: 0, recentTests: [], topics: [], flaggedCount: 0, history: [] }) });
    renderRoute("/teacher/students/s1");
    await screen.findByRole("heading", { name: "Nguyễn Minh Anh" });
    expect(screen.getByText("Chưa có bài nộp nào.")).toBeInTheDocument();
    expect(screen.getByText("Chưa có dữ liệu chuyên đề.")).toBeInTheDocument();
    expect(screen.getByText("Điểm TB kiểm tra /10").previousElementSibling).toHaveTextContent("—");
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it("shows 'Không tìm thấy học sinh' on 404", async () => {
    setup({ status: 404, json: { error: "not_found" } });
    renderRoute("/teacher/students/s1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy học sinh");
    expect(screen.queryByText(/not_found/)).toBeNull();
  });

  it.each([
    [500, "Máy chủ đang gặp sự cố. Thử lại sau ít phút."],
    [429, "Có lỗi xảy ra. Thử lại sau."],
  ])("maps %i to Vietnamese with a retry button", async (status, text) => {
    setup({ status, json: { error: "x_raw_code" } });
    renderRoute("/teacher/students/s1");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(alert.textContent).not.toMatch(/x_raw_code/);
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });
});
