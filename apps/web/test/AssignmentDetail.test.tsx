import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { StudentAssignmentDetail } from "@ttc/core";
import { mockApi, renderRoute, student } from "./helpers";

const base: StudentAssignmentDetail = {
  id: "a1", examTitle: "Đề có tự luận", mode: "test", className: "10A1", questionCount: 3, durationMinutes: 45, opensAt: "2026-12-01T00:00:00Z",
  dueAt: "2099-12-20T15:00:00Z", maxAttempts: 2, attemptsUsed: 0, pendingReview: false, tags: [], topics: [], state: "not_started", current: null, best: null,
  description: null, reveal: "after_submit", shuffleQuestions: false, shuffleChoices: false,
};

describe("assignment detail notes", () => {
  it("says the teacher grades essays instead of promising answers on submit", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a1": { json: { ...base, hasEssay: true } } });
    renderRoute("/assignments/a1");
    await screen.findByText("Đề có tự luận");
    expect(screen.queryByText("Xem đáp án ngay khi nộp.")).toBeNull();
    expect(screen.getByText(/thầy chấm/i)).toBeInTheDocument();
  });

  it("keeps the immediate-answers note for exams without essays", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a1": { json: { ...base, hasEssay: false } } });
    renderRoute("/assignments/a1");
    expect(await screen.findByText("Xem đáp án ngay khi nộp.")).toBeInTheDocument();
  });
});
