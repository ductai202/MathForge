import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

const t = (text: string) => [{ type: "text", text }];
const detail = {
  exam: { id: "e1", code: "de02", title: "Đề số 02", status: "published", source: "api", durationMinutes: 75, tags: [], createdAt: "2026-12-16T02:12:00Z", publishedAt: null },
  groups: [],
  questions: [
    { type: "mcq", number: 1, content: t("Câu một"), choices: [t("0"), t("4"), t("5"), t("9")], answer: "B" },
    { type: "true_false", number: 2, content: t("Câu hai"), statements: [t("m1"), t("m2"), t("m3"), t("m4")], answer: [true, false, true, true] },
    { type: "short_answer", number: 3, content: t("Câu ba"), answer: "4" },
  ],
};
const base = { tags: [], level: null, counted: 8, correct: 2, blank: 1, commonWrong: null };
const stats = (counted = 8) => ({
  assignment: { id: "a1", examId: "e1", examTitle: "Đề số 02", mode: "test", targetsLabel: "HSA K25", opensAt: "2026-12-18T12:30:00Z", dueAt: null, submitted: 8, targeted: 8, avgScore: 3, maxScore: 3 },
  counted,
  questions: [
    { ...base, number: 1, type: "mcq", pctCorrect: 25, choices: { A: 1, B: 2, C: 4, D: 0 }, counted },
    { ...base, number: 2, type: "true_false", pctCorrect: 12, statementsWrong: [0, 1, 5, 2], counted },
    { ...base, number: 3, type: "short_answer", pctCorrect: 50, topWrongTexts: [{ text: "12", count: 3 }, { text: "4,5", count: 1 }], counted },
  ],
  mostMissed: [2, 1, 3],
});

function setup(st: unknown) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /exams/e1": { json: detail },
    "GET /exams": { json: { items: [] } },
    "GET /assignments/a1/question-stats": st as never,
  });
}

describe("ExamPreview with ?assignment=", () => {
  it("shows the banner and per-question stats lines", async () => {
    setup({ json: stats() });
    renderRoute("/teacher/exams/e1?assignment=a1");
    expect(await screen.findByText("Thống kê theo bài giao · HSA K25 · 8 bài")).toBeInTheDocument();
    const q1 = await screen.findByTestId("qstat-1");
    expect(q1).toHaveTextContent("25% đúng · bỏ trống 1");
    expect(q1).toHaveTextContent("A 1 · B 2 · C 4 · D 0");
    expect(within(q1).getByText("B 2").tagName).toBe("B"); // phương án đúng in đậm
    expect(screen.getByTestId("qstat-2")).toHaveTextContent("Sai theo ý: a 0 · b 1 · c 5 · d 2");
    expect(screen.getByTestId("qstat-3")).toHaveTextContent("Hay ghi sai: 12 (3), 4,5 (1)");
  });

  it("shows Chưa có bài nộp lines when counted is 0, without NaN", async () => {
    const s = stats(0);
    s.questions = s.questions.map((x) => ({ ...x, pctCorrect: null, counted: 0 })) as never;
    setup({ json: s });
    renderRoute("/teacher/exams/e1?assignment=a1");
    expect(await screen.findByText("Thống kê theo bài giao · HSA K25 · 0 bài")).toBeInTheDocument();
    expect(screen.getByTestId("qstat-1")).toHaveTextContent("Chưa có bài nộp");
    expect(document.body.textContent).not.toMatch(/NaN/);
  });

  it("hides the banner on 404 and leaves the page intact", async () => {
    setup({ status: 404, json: { error: "not_found" } });
    renderRoute("/teacher/exams/e1?assignment=a1");
    expect(await screen.findByRole("heading", { name: "Đề số 02" })).toBeInTheDocument();
    await screen.findByText("Câu một");
    expect(screen.queryByText(/Thống kê theo bài giao/)).toBeNull();
    expect(screen.queryByTestId("qstat-1")).toBeNull();
  });

  it("does not call question-stats without the query param", async () => {
    const api = setup({ json: stats() });
    renderRoute("/teacher/exams/e1");
    await screen.findByText("Câu một");
    expect(api.to("GET", "/assignments/a1/question-stats")).toHaveLength(0);
    expect(screen.queryByTestId("qstat-1")).toBeNull();
  });
});
