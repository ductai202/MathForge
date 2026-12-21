import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AssignmentSummary, TeacherOverview } from "@ttc/core";
import { greeting } from "../src/pages/teacher/Overview";
import { mockApi, renderRoute, teacher } from "./helpers";

const asg = (o: Partial<AssignmentSummary> = {}): AssignmentSummary => ({
  id: "a1", examId: "e1", examTitle: "Đề số 02", mode: "test", targetsLabel: "HSA K25",
  opensAt: "2026-12-10T00:00:00Z", dueAt: "2026-12-20T15:00:00Z", submitted: 24, targeted: 38, avgScore: 31.5, maxScore: 50, ...o,
});

const overview = (o: Partial<TeacherOverview> = {}): TeacherOverview => ({
  students: 38, openClasses: 2, submissions7d: 126, submissionsPrev7d: 108,
  topClass: { name: "HSA K25", avg10: 7.1 },
  todos: { pendingMembers: 3, pendingClassId: "c1", flaggedExams: 1, flaggedQuestions: 3, resetRequests: 0, pendingEssays: 0 },
  openAssignments: [asg(), asg({ id: "a2", examTitle: "Ôn tập Mũ & logarit", mode: "practice", dueAt: null, submitted: 16, avgScore: null })],
  guests: { new7d: 0, uncontacted: 0 }, openGuestLinks: [],
  ...o,
});

function setup(o?: Partial<TeacherOverview>) {
  return mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { json: overview(o) } });
}

describe("Teacher Overview", () => {
  it("shows the stat cards with decimal comma and week delta", async () => {
    setup();
    renderRoute("/teacher");
    expect(await screen.findByRole("heading", { name: "Chào thầy Long" })).toBeInTheDocument();
    expect(await screen.findByText("+18 so với tuần trước")).toBeInTheDocument();
    expect(screen.getByText("126")).toBeInTheDocument();
    expect(screen.getByText("2 lớp đang mở")).toBeInTheDocument();
    expect(screen.getByText("Điểm TB lớp HSA K25")).toBeInTheDocument();
    expect(screen.getByText("7,1")).toBeInTheDocument();
  });

  it("links pending members to the class and hides zero todos", async () => {
    setup();
    renderRoute("/teacher");
    const row = (await screen.findByText("Học sinh chờ duyệt")).closest("a")!;
    expect(row).toHaveAttribute("href", "/teacher/classes/c1");
    expect(within(row).getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Đề nháp có 3 câu cần kiểm tra").closest("a")).toHaveAttribute("href", "/teacher/exams");
    expect(screen.queryByText(/đặt lại mật khẩu/i)).toBeNull();
  });

  it("shows reset requests linking to the class list", async () => {
    setup({ todos: { pendingMembers: 0, pendingClassId: null, flaggedExams: 0, flaggedQuestions: 0, resetRequests: 2, pendingEssays: 0 } });
    renderRoute("/teacher");
    const row = (await screen.findByText("Yêu cầu đặt lại mật khẩu")).closest("a")!;
    expect(row).toHaveAttribute("href", "/teacher/classes");
    expect(screen.queryByText(/chờ duyệt/)).toBeNull();
  });

  it("lists open assignments with progress and a Giao đề link", async () => {
    setup();
    renderRoute("/teacher");
    expect(await screen.findByText("Đề số 02 — HSA K25")).toBeInTheDocument();
    expect(screen.getByText("hạn 20/12")).toBeInTheDocument();
    expect(screen.getByText("24/38 đã nộp · TB 31,5/50")).toBeInTheDocument();
    expect(screen.getByText("không hạn")).toBeInTheDocument();
    expect(screen.getByText("16/38 đã hoàn thành")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+ Giao đề" })).toHaveAttribute("href", "/teacher/assign");
  });

  it("shows a Vietnamese error, never a raw code", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "internal" } } });
    renderRoute("/teacher");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(/internal|Lỗi \d/);
  });
});

describe("Teacher Overview on phones", () => {
  it("puts the three shortcuts first", async () => {
    setup();
    renderRoute("/teacher");
    const quick = await screen.findByRole("navigation", { name: "Lối tắt" });
    expect(quick).toHaveClass("md:hidden");
    const links = within(quick).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/teacher/exams", "/teacher/assign", "/teacher/scores"]);
    expect(within(quick).getByText("Quản lý đề")).toBeInTheDocument();
    expect(within(quick).getByText("1 đề nháp cần kiểm tra")).toBeInTheDocument();
    expect(within(quick).getByText("126 bài nộp trong 7 ngày")).toBeInTheDocument();
    const todo = screen.getByRole("heading", { name: "Việc cần làm" });
    expect(quick.compareDocumentPosition(todo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Chào thầy Long" }).parentElement).toHaveClass("sr-only", "md:not-sr-only", "md:flex");
  });

  it("collapses the stats and expands them on tap", async () => {
    setup();
    renderRoute("/teacher");
    const toggle = await screen.findByRole("button", { name: /Thống kê/ });
    expect(toggle).toHaveClass("md:hidden");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const grid = document.getElementById("overview-stats")!;
    expect(grid).toHaveClass("hidden", "md:grid");
    expect(screen.getByRole("region", { name: "Thống kê" })).toHaveClass("order-1", "md:order-none");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(grid).toHaveClass("grid");
    expect(grid).not.toHaveClass("hidden");
  });
});

describe("greeting", () => {
  it("lowercases a leading title like the design (Chào thầy Long)", () => {
    expect(greeting("Thầy Long")).toBe("Chào thầy Long");
    expect(greeting("Cô Lan")).toBe("Chào cô Lan");
    expect(greeting("thầy Long")).toBe("Chào thầy Long");
    expect(greeting("Nguyễn Văn Long")).toBe("Chào Nguyễn Văn Long");
    expect(greeting(undefined)).toBe("Chào thầy");
  });

  it("shows guest card, uncontacted todo and open guest links", async () => {
    setup({
      guests: { new7d: 24, uncontacted: 9 },
      openGuestLinks: [{ id: "l1", name: "Test HSA tháng 12", code: "x", kind: "public", examId: "e1", examTitle: "Đề", showAnswers: true,
        expiresAt: "2026-12-31T00:00:00Z", status: "open", openCount: 112, attemptCount: 58, callbackCount: 12, createdAt: "2026-12-01T00:00:00Z" }],
    });
    renderRoute("/teacher");
    expect(await screen.findByText("Khách mới 7 ngày")).toBeInTheDocument();
    expect(screen.getByText("24")).toBeInTheDocument();
    expect(screen.getByText("9 chưa liên hệ")).toBeInTheDocument();
    expect(screen.getByText("Khách chưa được liên hệ").closest("a")).toHaveAttribute("href", "/teacher/guests");
    expect(screen.getByText("Link khách: Test HSA tháng 12")).toBeInTheDocument();
    expect(screen.getByText("công khai")).toBeInTheDocument();
    expect(screen.getByText("112 lượt mở · 58 khách làm bài · 12 bấm nhận tư vấn")).toBeInTheDocument();
    expect(screen.getByText("Link khách: Test HSA tháng 12").closest("a")).toHaveAttribute("href", "/teacher/guest-links");
  });

  it("hides the uncontacted todo when none", async () => {
    setup({ guests: { new7d: 3, uncontacted: 0 } });
    renderRoute("/teacher");
    expect(await screen.findByText("Khách mới 7 ngày")).toBeInTheDocument();
    expect(screen.queryByText("Khách chưa được liên hệ")).toBeNull();
  });
});
