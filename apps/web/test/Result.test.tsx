import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { ResultQuestion, ResultView } from "@ttc/core";
import { mockApi, renderRoute, student, teacher } from "./helpers";

const t = (s: string) => [{ type: "text" as const, text: s }];
const choices = (["A", "B", "C", "D"] as const).map((k) => ({ key: k, content: t(`phuong an ${k}`) }));

function questions(reveal: "full" | "pending" | "score_only"): ResultQuestion[] {
  const full = reveal === "full";
  const mk = (n: number, correct: boolean, response: ResultQuestion["response"]): ResultQuestion => ({
    position: n, number: n, type: "mcq", groupKey: null, content: t(`Noi dung cau ${n}`), choices,
    response, correct, points: correct ? 1 : 0,
    ...(full ? { answer: "B" as const, solution: t(`Loi giai cau ${n}`) } : {}),
  });
  return [mk(1, true, { choice: "B" }), mk(2, true, { choice: "B" }), mk(3, false, { choice: "A" }), mk(4, false, null)];
}

function result(reveal: "full" | "pending" | "score_only", score = 38, extra: Partial<ResultView["attempt"]> = {}): ResultView {
  return {
    attempt: { id: "at1", mode: "test", startedAt: "2026-12-12T13:32:00Z", submittedAt: "2026-12-12T14:40:00Z",
      autoSubmitted: false, durationSeconds: 68 * 60, score, status: "submitted", maxScore: 50, examTitle: "De minh hoa", studentName: "Minh Anh", ...extra },
    summary: { correct: 38, wrong: 9, blank: 3 },
    byTag: [{ tag: "Hàm số", correct: 9, total: 10 }],
    reveal, revealAt: reveal === "pending" ? "2026-12-20T15:00:00Z" : null,
    questions: reveal === "score_only" ? [] : questions(reveal),
  };
}

describe("Result", () => {
  beforeEach(() => localStorage.clear());

  it("shows full result, expands a question with Bạn chọn / Đáp án đúng", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/at1/result": { json: result("full") } });
    renderRoute("/attempts/at1/result");
    expect(await screen.findByText("/ 50")).toBeTruthy();
    expect(screen.getByLabelText("Điểm").textContent).toContain("38");
    expect(screen.getByText("Làm trong 68 phút", { exact: false })).toBeTruthy();
    expect(screen.getByText(/Nộp 12\/12, 21:40/)).toBeTruthy();
    for (const [label, n] of [["Đúng", "38"], ["Sai", "9"], ["Bỏ trống", "3"]]) {
      expect(within(document.querySelector("header")!).getByText(label).previousElementSibling?.textContent).toBe(n);
    }
    expect(screen.getByText("9/10")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Câu 4" }));
    expect(screen.getByText("Bỏ trống", { selector: "span span" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Câu 3" }));
    expect(screen.getByText("Bạn chọn")).toBeTruthy();
    expect(screen.getByText("Đáp án đúng")).toBeTruthy();
    expect(screen.queryByText("Loi giai cau 3")).toBeNull();
    fireEvent.click(screen.getByText("Xem lời giải chi tiết ›"));
    expect(screen.getByText("Loi giai cau 3")).toBeTruthy();
  });

  it.each([
    [0, 0, "Sai"], [1, 0.1, "Đúng một phần – 1/4 ý – 0,10 điểm"], [2, 0.25, "Đúng một phần – 2/4 ý – 0,25 điểm"],
    [3, 0.5, "Đúng một phần – 3/4 ý – 0,50 điểm"], [4, 1, "Đúng"],
  ])("true/false cluster with %i right statements", async (k, points, label) => {
    const answer = [true, false, true, false];
    const r = result("full");
    r.questions = [{ position: 1, number: 13, type: "true_false", groupKey: null, content: t("Cum"), statements: ["a", "b", "c", "d"].map(t),
      response: { tf: answer.map((v, i) => (i < k ? v : !v)) }, correct: k === 4, points, tfCorrect: k, answer }];
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /attempts/at1/result": { json: r } });
    renderRoute("/teacher/attempts/at1");
    expect((await screen.findByText(/^Câu 1 ·/)).textContent).toBe(`Câu 1 · ${label}`);
    const cell = screen.getByRole("button", { name: "Câu 1" });
    expect(cell).toHaveClass(k === 0 ? "bg-bad-bg" : k === 4 ? "bg-ok-bg" : "bg-warn-bg");
    expect(screen.getAllByText(/^Bạn chọn: /).filter((e) => e.classList.contains("text-ok"))).toHaveLength(k);
  });

  it("groups the grid by part when the exam has parts", async () => {
    const r = result("full");
    r.questions = r.questions.map((q, i) => (i < 2 ? { ...q, section: 1 } : { ...q, section: 2, type: "short_answer", choices: undefined, answer: "5", response: { text: "5" } }));
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/at1/result": { json: r } });
    renderRoute("/attempts/at1/result");
    const grid = await screen.findByLabelText("Lưới câu");
    expect([...grid.children].map((e) => e.textContent)).toEqual(["Phần I · Trắc nghiệm", "1", "2", "Phần II · Trả lời ngắn", "3", "4"]);
  });

  it("pending: colored grid only, no answers, shows reveal time", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/at1/result": { json: result("pending") } });
    renderRoute("/attempts/at1/result");
    expect(await screen.findByText(/mở sau 20\/12, 22:00/)).toBeTruthy();
    expect(screen.queryByText(/Đáp án đúng/)).toBeNull();
    expect(screen.queryByText(/Xem lời giải/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Câu 3" })).toBeNull();
    expect(screen.getByLabelText("Lưới câu").children.length).toBe(4);
  });

  it("score_only: no grid, shows notice", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/at1/result": { json: result("score_only") } });
    renderRoute("/attempts/at1/result");
    expect(await screen.findByText("Thầy chỉ cho xem điểm ở bài này")).toBeTruthy();
    expect(screen.queryByLabelText("Lưới câu")).toBeNull();
    expect(screen.queryByText("Xem lại từng câu")).toBeNull();
  });

  it("formats 7.5 as 7,5 and marks auto submit", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } },
      "GET /attempts/at1/result": { json: result("full", 7.5, { autoSubmitted: true }) } });
    renderRoute("/attempts/at1/result");
    expect(await screen.findByText(/tự nộp/)).toBeTruthy();
    expect(screen.getByLabelText("Điểm").textContent).toContain("7,5");
  });

  it("not submitted: friendly message with link to continue", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } },
      "GET /attempts/at1/result": { status: 409, json: { error: "not_submitted" } } });
    renderRoute("/attempts/at1/result");
    const link = await screen.findByRole("link", { name: "Tiếp tục làm bài" });
    expect(link.getAttribute("href")).toBe("/attempts/at1");
    expect(document.body.textContent).not.toContain("not_submitted");
  });

  it("teacher route hides student chrome, back goes to scores, shows student name", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /attempts/at1/result": { json: result("full") } });
    renderRoute("/teacher/attempts/at1");
    expect(await screen.findByText("/ 50")).toBeTruthy();
    expect(screen.getByText("Minh Anh")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Quay lại" }).getAttribute("href")).toBe("/teacher/scores");
    await waitFor(() => expect(within(document.body).queryByRole("navigation", { name: /tab/i })).toBeNull());
  });
});
