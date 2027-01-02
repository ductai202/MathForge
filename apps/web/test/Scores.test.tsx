import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

const asg = (id: string, title: string) => ({
  id, examId: "e1", examTitle: title, mode: "test", targetsLabel: "HSA K25", opensAt: "2026-12-18T12:30:00Z",
  dueAt: "2026-12-20T15:00:00Z", submitted: 2, targeted: 3, avgScore: 31.5, maxScore: 50,
});
const view = {
  assignment: asg("a2", "Đề số 02"),
  stats: { submitted: 2, targeted: 3, avgScore: 31.5, topScore: 44, avgDurationMinutes: 63 },
  rows: [
    { studentId: "s1", name: "Trần Quốc Huy", username: "TTC-1", attemptId: "t1", score: 44, durationMinutes: 71, submittedAt: "2026-12-18T13:44:00Z", autoSubmitted: false },
    { studentId: "s2", name: "Phạm Thu Hà", username: "TTC-2", attemptId: "t2", score: 19, durationMinutes: 75, submittedAt: "2026-12-18T13:45:00Z", autoSubmitted: true },
    { studentId: "s3", name: "Vũ Đức Thắng", username: "TTC-3", attemptId: null, score: null, durationMinutes: null, submittedAt: null, autoSubmitted: false },
  ],
};

function setup() {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /assignments": { json: [asg("a2", "Đề số 02"), asg("a1", "Đề số 01")] },
    "GET /assignments/a2/scores": { json: view },
    "GET /assignments/a2/question-stats": { json: { assignment: asg("a2", "Đề số 02"), counted: 0, questions: [], mostMissed: [] } },
    "GET /assignments/a1/question-stats": { json: { assignment: asg("a1", "Đề số 01"), counted: 0, questions: [], mostMissed: [] } },
    "GET /assignments/a1/scores": { json: { ...view, assignment: asg("a1", "Đề số 01") } },
  });
}

describe("Teacher Scores", () => {
  it("defaults to the newest assignment and shows stats", async () => {
    setup();
    renderRoute("/teacher/scores");
    expect(await screen.findByText("31,5/50 (6,3/10)")).toBeInTheDocument();
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getAllByText("44/50 (8,8/10)").length).toBeGreaterThan(0);
    expect(screen.getByText("63 phút")).toBeInTheDocument();
  });

  it("shows Chưa làm, auto-submitted marker and links rows to the attempt", async () => {
    setup();
    renderRoute("/teacher/scores?assignment=a2");
    await screen.findByText("Trần Quốc Huy");
    const rows = screen.getAllByRole("row");
    expect(within(rows[3]!).getByText("Chưa làm")).toBeInTheDocument();
    expect(screen.getByText(/· tự nộp/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Trần Quốc Huy" })).toHaveAttribute("href", "/teacher/attempts/t1");
    expect(screen.queryByRole("link", { name: "Vũ Đức Thắng" })).toBeNull();
  });

  it("clicking a row goes to the attempt result", async () => {
    setup();
    const { router } = renderRoute("/teacher/scores?assignment=a2");
    fireEvent.click((await screen.findByText("Trần Quốc Huy")).closest("tr")!);
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher/attempts/t1"));
  });

  it("switching the select loads another assignment", async () => {
    const api = setup();
    renderRoute("/teacher/scores?assignment=a2");
    await screen.findByText("Trần Quốc Huy");
    fireEvent.change(screen.getByLabelText("Chọn bài giao"), { target: { value: "a1" } });
    await waitFor(() => expect(api.to("GET", "/assignments/a1/scores").length).toBeGreaterThan(0));
  });

  it("shows an empty state when there are no assignments", async () => {
    const api = setup();
    api.set("GET /assignments", { json: [] });
    renderRoute("/teacher/scores");
    expect(await screen.findByText(/Chưa có bài giao nào/)).toBeInTheDocument();
  });
});
