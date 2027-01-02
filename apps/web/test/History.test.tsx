import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HistoryItem, StudentStats } from "@ttc/core";
import { formatSigned } from "../src/lib/format";
import { mockApi, renderRoute, student } from "./helpers";

const tests = (scores: number[]): StudentStats["recentTests"] =>
  scores.map((s, i) => ({ attemptId: `t${i}`, examTitle: `Kiểm tra ${i + 1}`, score10: s, submittedAt: "2026-12-10T03:00:00.000Z" }));

const stats = (o: Partial<StudentStats> = {}): StudentStats => ({
  avg10: 7.6, doneCount: 14, delta30d: 0.8, recentTests: tests([6.4, 7, 6.8, 7.4, 7.2, 7.6]),
  topics: [], weakTopics: [{ key: "hinh-hoc-khong-gian", tag: "Hình học không gian", correct: 12, total: 25, pct: 48 }], flaggedCount: 12, ...o,
});

const item = (o: Partial<HistoryItem> = {}): HistoryItem => ({
  attemptId: "at1", examTitle: "Kiểm tra chương Hàm số", mode: "test", score: 36, status: "submitted", hasEssay: false, maxScore: 50,
  submittedAt: "2026-12-05T03:00:00.000Z", durationMinutes: 42, scale: 10, ...o,
});

function setup(s: StudentStats | Response, hist: HistoryItem[] = [item(), item({ attemptId: "at2", examTitle: "Đề minh họa — HSA Toán", score: 38, scale: null, durationMinutes: 68 })]) {
  return mockApi({
    "GET /auth/me": { json: { user: student } },
    "GET /me/attempts": { json: hist },
    "GET /me/stats": s instanceof Response ? s : { json: s },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("student history and statistics", () => {
  it("shows tiles, chart, weak topics and history rows", async () => {
    setup(stats());
    renderRoute("/history");
    expect(await screen.findByRole("heading", { name: "Kết quả của tôi" })).toBeInTheDocument();
    expect(await screen.findByText("Điểm TB /10")).toBeInTheDocument();
    expect(screen.getByText("Điểm TB /10").previousElementSibling).toHaveTextContent("7,6");
    expect(screen.getByText("Bài đã làm").previousElementSibling).toHaveTextContent("14");
    expect(screen.getByText("so với tháng trước").previousElementSibling).toHaveTextContent("+0,8");

    const chart = screen.getByRole("heading", { name: "Điểm 6 bài kiểm tra gần nhất" }).closest("section")!;
    const cols = within(chart).getAllByRole("listitem");
    expect(cols).toHaveLength(6);
    expect(cols[5]).toHaveTextContent("7,6");
    expect(cols[5]).toHaveTextContent("Kiểm tra 6");

    const weak = screen.getByRole("link", { name: /Hình học không gian/ });
    expect(weak).toHaveTextContent("48% đúng ›");
    expect(weak).toHaveAttribute("href", "/?tag=H%C3%ACnh%20h%E1%BB%8Dc%20kh%C3%B4ng%20gian");
    expect(screen.getByText("Câu đã đánh dấu khó")).toBeInTheDocument();
    expect(screen.getByText("12 câu")).toBeInTheDocument();
    expect(screen.queryByText(/\bNaN\b/)).toBeNull();
  });

  it("shows the per-topic breakdown for students, with a low-data note", async () => {
    setup(stats({ topics: [
      { key: "ham-so", tag: "Hàm số", correct: 40, total: 50, pct: 80 },
      { key: "xac-suat", tag: "Xác suất", correct: 2, total: 4, pct: 50 },
    ] }));
    renderRoute("/history");
    const sec = within((await screen.findByRole("heading", { name: "Theo chuyên đề" })).closest("section")!);
    expect(sec.getByRole("row", { name: /Hàm số.*40\/50.*80%/ })).toBeInTheDocument();
    expect(sec.getByRole("row", { name: /Xác suất.*ít dữ liệu.*2\/4.*50%/ })).toBeInTheDocument();
  });

  it("keeps the weak topics in the API order (lowest first)", async () => {
    setup(stats({ weakTopics: [
      { key: "a", tag: "Hình học không gian", correct: 12, total: 25, pct: 48 },
      { key: "b", tag: "Xác suất có điều kiện", correct: 11, total: 20, pct: 55 },
    ] }));
    renderRoute("/history");
    const sec = (await screen.findByRole("heading", { name: "Cần ôn thêm" })).closest("section")!;
    expect(within(sec).getAllByRole("link").map((l) => l.textContent)).toEqual(["Hình học không gian48% đúng ›", "Xác suất có điều kiện55% đúng ›"]);
  });

  it("formats history rows by scale", async () => {
    setup(stats());
    renderRoute("/history");
    const list = await screen.findByRole("list", { name: "Lịch sử làm bài" });
    const [a, b] = within(list).getAllByRole("listitem");
    expect(a).toHaveTextContent("Kiểm tra chương Hàm số");
    expect(a).toHaveTextContent("05/12 · 42 phút");
    expect(a).toHaveTextContent("7,2");
    expect(within(a!).getByRole("link")).toHaveAttribute("href", "/attempts/at1/result");
    expect(b).toHaveTextContent("38/50");
    expect(b).toHaveTextContent("68 phút");
  });

  it("shows catalog path, distinct mode labels and separate self-practice count", async () => {
    setup(
      stats({ selfPracticeCount: 5 }),
      [
        item({ attemptId: "h1", examTitle: "Đề A01 – Cơ bản", mode: "practice", audience: "library", catalogPath: "THPTQG › II.4.3" }),
        item({ attemptId: "h2", examTitle: "Đề A01 – Cơ bản", mode: "test", audience: "library", catalogPath: "THPTQG › II.4.4" }),
        item({ attemptId: "h3", examTitle: "Kiểm tra 15 phút", mode: "test", audience: "students", catalogPath: null }),
      ],
    );
    renderRoute("/history");
    expect(await screen.findByText(/Tự ôn & thi thử trong thư viện:/)).toHaveTextContent("5 lượt");
    const list = screen.getByRole("list", { name: "Lịch sử làm bài" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("THPTQG › II.4.3");
    expect(rows[0]).toHaveTextContent("Ôn tập · 05/12");
    expect(rows[1]).toHaveTextContent("THPTQG › II.4.4");
    expect(rows[1]).toHaveTextContent("Thi thử · 05/12");
    expect(rows[2]).toHaveTextContent("Kiểm tra · 05/12");
  });

  it("hides flagged row at 0 and the whole review block when empty", async () => {
    setup(stats({ flaggedCount: 0 }));
    const { unmount } = renderRoute("/history");
    await screen.findByText("Cần ôn thêm");
    expect(screen.queryByText("Câu đã đánh dấu khó")).toBeNull();
    unmount();
    setup(stats({ flaggedCount: 0, weakTopics: [] }));
    renderRoute("/history");
    await screen.findByText("Điểm TB /10");
    expect(screen.queryByText("Cần ôn thêm")).toBeNull();
  });

  it("shows em dashes for partial stats (null avg and delta) and hides the chart without tests", async () => {
    setup(stats({ avg10: null, delta30d: null, recentTests: [], doneCount: 2, weakTopics: [], flaggedCount: 0 }));
    renderRoute("/history");
    await screen.findByText("Điểm TB /10");
    expect(screen.getByText("Điểm TB /10").previousElementSibling).toHaveTextContent("—");
    expect(screen.getByText("so với tháng trước").previousElementSibling).toHaveTextContent("—");
    expect(screen.queryByText("Điểm 6 bài kiểm tra gần nhất")).toBeNull();
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it("shows a friendly empty state and no stats block when nothing was submitted", async () => {
    const api = setup(stats(), []);
    renderRoute("/history");
    expect(await screen.findByText("Bạn chưa nộp bài nào.")).toBeInTheDocument();
    expect(screen.queryByText("Điểm TB /10")).toBeNull();
    expect(api.to("GET", "/me/stats")).toHaveLength(0);
  });

  it.each([
    [404, "not_found", "Không tìm thấy dữ liệu thống kê."],
    [500, "internal", "Máy chủ đang gặp sự cố. Thử lại sau ít phút."],
    [429, "rate_limited", "Có lỗi xảy ra. Thử lại sau."],
  ])("maps a %i stats error to Vietnamese and keeps the history", async (status, code, text) => {
    setup(new Response(JSON.stringify({ error: code }), { status, headers: status === 429 ? { "Retry-After": "30" } : {} }));
    renderRoute("/history");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(alert.textContent).not.toMatch(/not_found|internal|rate_limited/);
    expect(screen.getByRole("list", { name: "Lịch sử làm bài" })).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
  });
});

describe("formatSigned", () => {
  it("signs, uses the real minus and decimal comma", () => {
    expect(formatSigned(0.8)).toBe("+0,8");
    expect(formatSigned(-0.3)).toBe("−0,3");
    expect(formatSigned(0)).toBe("0");
    expect(formatSigned(-0.04)).toBe("0");
    expect(formatSigned(12)).toBe("+12");
    expect(formatSigned(null)).toBe("—");
    expect(formatSigned(Number.NaN)).toBe("—");
  });
});
