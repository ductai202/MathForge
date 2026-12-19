import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";
import { commonWrongText } from "../src/lib/format";
import { filenameFromDisposition } from "../src/lib/download";

const asg = {
  id: "a1", examId: "e1", examTitle: "Đề số 02", mode: "test", targetsLabel: "HSA K25", opensAt: "2026-12-18T12:30:00Z",
  dueAt: null, submitted: 2, targeted: 3, avgScore: 31.5, maxScore: 50,
};
const scores = {
  assignment: asg, stats: { submitted: 2, targeted: 3, avgScore: 31.5, topScore: 44, avgDurationMinutes: 63 },
  rows: [{ studentId: "s1", name: "Trần Quốc Huy", username: "TTC-1", attemptId: "t1", score: 44, durationMinutes: 71, submittedAt: "2026-12-18T13:44:00Z", autoSubmitted: false }],
};
const q = (number: number, pct: number | null, extra: Record<string, unknown> = {}) => ({
  number, type: "mcq", tags: [], level: null, counted: 8, correct: 2, blank: 0, pctCorrect: pct, commonWrong: null, ...extra,
});
const stats = (over: Record<string, unknown> = {}) => ({
  assignment: asg, counted: 9,
  questions: [
    q(13, 22, { type: "short_answer", tags: ["Bất phương trình mũ"], commonWrong: { kind: "text", text: "12", count: 5 } }),
    q(31, 35, { tags: ["Hàm số"], commonWrong: { kind: "choice", letter: "B", count: 4, majority: true } }),
    q(44, 42, { type: "true_false", commonWrong: { kind: "statement", index: 2, count: 3 } }),
  ],
  mostMissed: [13, 31, 44], ...over,
});

function setup(st: unknown = stats()) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /assignments": { json: [asg] },
    "GET /assignments/a1/scores": { json: scores },
    "GET /assignments/a1/question-stats": typeof st === "function" ? (st as () => never) : { json: st as object },
  });
}

describe("commonWrongText", () => {
  it("uses the specified wording", () => {
    expect(commonWrongText({ kind: "choice", letter: "B", count: 3, majority: true })).toBe("đa số chọn B");
    expect(commonWrongText({ kind: "choice", letter: "C", count: 3, majority: false })).toBe("nhiều em chọn C");
    expect(commonWrongText({ kind: "statement", index: 2, count: 3 })).toBe("ý c sai nhiều");
    expect(commonWrongText({ kind: "text", text: "12", count: 5 })).toBe("nhiều em ghi 12");
  });
});

describe("filenameFromDisposition", () => {
  it("prefers filename*=UTF-8'' and falls back to ASCII", () => {
    expect(filenameFromDisposition(`attachment; filename="a.xlsx"; filename*=UTF-8''b%C3%A0.xlsx`, "x")).toBe("bà.xlsx");
    expect(filenameFromDisposition(`attachment; filename="a.xlsx"`, "x")).toBe("a.xlsx");
    expect(filenameFromDisposition(null, "x.xlsx")).toBe("x.xlsx");
  });
});

describe("Scores P4: most missed + export", () => {
  it("lists the most-missed questions with percent, bar and note", async () => {
    setup();
    renderRoute("/teacher/scores?assignment=a1");
    const block = await screen.findByRole("region", { name: "Câu sai nhiều nhất" });
    expect(await within(block).findByText("Câu 13")).toBeInTheDocument();
    expect(within(block).getByText("78% sai")).toBeInTheDocument();
    expect(within(block).getByText("Bất phương trình mũ · nhiều em ghi 12")).toBeInTheDocument();
    expect(within(block).getByText("Hàm số · đa số chọn B")).toBeInTheDocument();
    // không có chuyên đề: không còn dấu · thừa
    expect(within(block).getByText("ý c sai nhiều")).toBeInTheDocument();
    expect(within(block).getByRole("img", { name: /78% bài làm sai câu 13/ })).toBeInTheDocument();
  });

  it("shows Chưa có bài nộp when nobody submitted", async () => {
    setup(stats({ counted: 0, questions: [], mostMissed: [] }));
    renderRoute("/teacher/scores?assignment=a1");
    expect(await screen.findByText("Chưa có bài nộp")).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).toBeNull();
    // Thiết kế luôn có liên kết này, kể cả khi chưa ai nộp.
    expect(screen.getByRole("link", { name: "Xem thống kê từng câu ›" })).toHaveAttribute("href", "/teacher/exams/e1?assignment=a1");
  });

  it("shows Chưa có câu nào bị sai when everyone got everything right", async () => {
    setup(stats({ mostMissed: [] }));
    renderRoute("/teacher/scores?assignment=a1");
    expect(await screen.findByText("Chưa có câu nào bị sai")).toBeInTheDocument();
  });

  it("shows an error in the block when stats fail, rest of page intact", async () => {
    setup(() => ({ status: 500, json: { error: "server_error" } }));
    renderRoute("/teacher/scores?assignment=a1");
    expect(await screen.findByText(/Không tải được thống kê câu hỏi/)).toBeInTheDocument();
    expect(screen.getByText("Trần Quốc Huy")).toBeInTheDocument();
  });

  it("has export links and a link to per-question stats", async () => {
    setup();
    renderRoute("/teacher/scores?assignment=a1");
    const xl = await screen.findByRole("link", { name: "Xuất Excel" });
    expect(xl.getAttribute("href")).toMatch(/\/assignments\/a1\/export\?format=xlsx$/);
    expect(screen.getByRole("link", { name: "CSV" }).getAttribute("href")).toMatch(/format=csv$/);
    expect(await screen.findByRole("link", { name: "Xem thống kê từng câu ›" })).toHaveAttribute("href", "/teacher/exams/e1?assignment=a1");
  });
});

describe("Scores P4: download behaviour", () => {
  let blobs: Blob[];
  let revoked: string[];
  const origCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const origRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
  const restore = (k: "createObjectURL" | "revokeObjectURL", d: PropertyDescriptor | undefined) =>
    d ? Object.defineProperty(URL, k, d) : delete (URL as unknown as Record<string, unknown>)[k];
  beforeEach(() => {
    blobs = [];
    revoked = [];
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: (b: Blob) => (blobs.push(b), "blob:x") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: (u: string) => void revoked.push(u) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    // Không để các stub URL rò sang test file khác.
    restore("createObjectURL", origCreate);
    restore("revokeObjectURL", origRevoke);
  });

  it("downloads via fetch with the Content-Disposition filename, revokes the URL after 10 s", async () => {
    const api = setup();
    api.set("GET /assignments/a1/export", () =>
      new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="bang-diem-de02-20261218.xlsx"; filename*=UTF-8''bang-diem-de02-20261218.xlsx`,
        },
      }),
    );
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      if (this.download) names.push(this.download);
    });
    renderRoute("/teacher/scores?assignment=a1");
    await screen.findByText("Trần Quốc Huy");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByRole("link", { name: "Xuất Excel" }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(api.to("GET", "/assignments/a1/export")[0]!.search).toBe("?format=xlsx");
    expect(names).toContain("bang-diem-de02-20261218.xlsx");
    expect(revoked).toHaveLength(0);
    vi.advanceTimersByTime(10_000);
    expect(revoked).toEqual(["blob:x"]);
    click.mockRestore();
  });

  it.each([
    [401, "unauthorized", /Phiên đăng nhập đã hết/],
    [403, "forbidden", /không có quyền tải file/],
    [404, "not_found", /Không tìm thấy/],
    [400, "invalid_query", /chưa hợp lệ/],
    [429, "too_many", /quá nhanh/],
    [500, "server_error", /Máy chủ đang gặp sự cố/],
  ])("shows a Vietnamese message and saves nothing on %i", async (status, error, msg) => {
    const api = setup();
    api.set("GET /assignments/a1/export", { status, json: { error } });
    renderRoute("/teacher/scores?assignment=a1");
    await screen.findByText("Trần Quốc Huy");
    fireEvent.click(screen.getByRole("link", { name: "Xuất Excel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(msg);
    expect(blobs).toHaveLength(0);
  });

  it("never saves a 200 JSON body as a file", async () => {
    const api = setup();
    api.set("GET /assignments/a1/export", () => new Response(JSON.stringify({ error: "oops" }), { status: 200, headers: { "Content-Type": "application/json" } }));
    renderRoute("/teacher/scores?assignment=a1");
    await screen.findByText("Trần Quốc Huy");
    fireEvent.click(screen.getByRole("link", { name: "CSV" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(blobs).toHaveLength(0);
  });
});
