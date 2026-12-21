import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BankFacets, BankPage, BankQuestion, BankQuestionDetail } from "@ttc/core";
import { toggleSelection } from "../src/pages/teacher/Bank";
import { mockApi, renderRoute, teacher, type Handler } from "./helpers";

const facets: BankFacets = {
  totalQuestions: 1100,
  totalExams: 22,
  tags: [
    { key: "hàm số", label: "Hàm số", count: 214, variants: ["Hàm số", " hàm  số"] },
    { key: "mũ – logarit", label: "Mũ – logarit", count: 168, variants: ["Mũ – logarit", "mũ – logarit"] },
    ...Array.from({ length: 12 }, (_, i) => ({ key: `chủ đề ${i}`, label: `Chủ đề ${i}`, count: 100 - i, variants: [`Chủ đề ${i}`] })),
  ],
  levels: [{ level: "NB", count: 3 }],
};

const qn = (id: string, o: Partial<BankQuestion> = {}): BankQuestion => ({
  id, examId: "e1", examTitle: "Đề 01", number: 12, type: "mcq", tags: ["Mũ – logarit"], level: "TH",
  content: [{ type: "text", text: `Đạo hàm của $y=\\ln(3^x+2)$ là ${id}` }], groupRange: null, groupMemberIds: null, flagged: false, counted: 0, pctCorrect: null, ...o,
});

const page = (items: BankQuestion[], o: Partial<BankPage> = {}): BankPage => ({ total: items.length, items, nextOffset: null, ...o });

const detail: BankQuestionDetail = {
  examId: "e1", examTitle: "Đề 01", group: [{ type: "text", text: "Đoạn dẫn chung" }],
  question: {
    number: 12, type: "mcq", content: [{ type: "text", text: "Nội dung chi tiết" }], tags: ["Mũ – logarit"], level: "TH",
    choices: [[{ type: "text", text: "1" }], [{ type: "text", text: "2" }], [{ type: "text", text: "3" }], [{ type: "text", text: "4" }]], answer: "B",
  } as BankQuestionDetail["question"],
};

const KEY = "ttc:bank:selected";

function setup(extra: Record<string, Handler> = {}) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /bank/facets": { json: facets },
    "GET /bank/questions": { json: page([qn("a", { pctCorrect: 71, counted: 7 }), qn("b", { number: 13, type: "short_answer", level: "VD", flagged: true, groupRange: [13, 15] })]) },
    ...extra,
  });
}

const listCalls = (api: ReturnType<typeof mockApi>) => api.to("GET", "/bank/questions");

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.useRealTimers());

describe("toggleSelection", () => {
  const g = { id: "g2", groupMemberIds: ["g1", "g2", "g3"] };
  it("adds and removes whole clusters, keeps singles as before", () => {
    expect(toggleSelection(["x"], g, 200)).toEqual(["x", "g1", "g2", "g3"]);
    expect(toggleSelection(["g3", "x"], g, 200)).toEqual(["x"]); // có một phần cụm thì bỏ cả cụm
    expect(toggleSelection(["x", "g1", "g2", "g3"], g, 200)).toEqual(["x"]);
    expect(toggleSelection(["x"], { id: "y", groupMemberIds: null }, 200)).toEqual(["x", "y"]);
    expect(toggleSelection(["x", "y"], { id: "y", groupMemberIds: null }, 200)).toEqual(["x"]);
    expect(toggleSelection(["a", "b"], g, 4)).toBe("too_many");
  });
});

describe("Bank page", () => {
  it("the filter card spans the full width on narrow screens", async () => {
    setup();
    renderRoute("/teacher/bank");
    await screen.findByRole("heading", { name: "Ngân hàng câu hỏi" });
    expect(document.querySelector("aside")).toHaveClass("max-w-none");
  });

  it("selecting one question of a cluster selects the whole cluster and compose sends all of it", async () => {
    const api = setup({
      "GET /bank/questions": { json: page([
        qn("a"),
        qn("c10", { number: 10, groupRange: [9, 11], groupMemberIds: ["c9", "c10", "c11"] }),
      ]) },
      "POST /bank/compose": { status: 201, json: { examId: "e9", questionCount: 4 } },
    });
    renderRoute("/teacher/bank");
    const box = await screen.findByRole("checkbox", { name: "Chọn cả nhóm câu 9–11" });
    fireEvent.click(box);
    expect(screen.getByText("3 câu đã chọn")).toBeInTheDocument();
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn câu 12" }));
    fireEvent.click(screen.getByRole("button", { name: "Tạo đề từ câu đã chọn" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(api.to("POST", "/bank/compose")).toHaveLength(1));
    expect((api.to("POST", "/bank/compose")[0]!.body as { questionIds: string[] }).questionIds).toEqual(["c9", "c10", "c11", "a"]);
  });

  it("unchecking a cluster removes all of it", async () => {
    sessionStorage.setItem(KEY, JSON.stringify(["c9", "c10", "c11", "a"]));
    setup({ "GET /bank/questions": { json: page([qn("a"), qn("c10", { number: 10, groupRange: [9, 11], groupMemberIds: ["c9", "c10", "c11"] })]) } });
    renderRoute("/teacher/bank");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn cả nhóm câu 9–11" }));
    expect(screen.getByText("1 câu đã chọn")).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(KEY)!)).toEqual(["a"]);
  });

  it("partial_group from the server shows a Vietnamese message", async () => {
    setup({ "POST /bank/compose": { status: 400, json: { error: "partial_group" } } });
    renderRoute("/teacher/bank");
    fireEvent.click((await screen.findAllByRole("checkbox", { name: /^Chọn câu \d+$/ }))[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Tạo đề từ câu đã chọn" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/chọn lại cả nhóm câu/);
    expect(dialog).not.toHaveTextContent("partial_group");
  });

  it("shows header counts, cards with chips, meta link and pct", async () => {
    setup();
    renderRoute("/teacher/bank");
    expect(await screen.findByRole("heading", { name: "Ngân hàng câu hỏi" })).toBeInTheDocument();
    expect(await screen.findByText("1.100 câu từ 22 đề · lọc theo nhãn để ra đề mới")).toBeInTheDocument();
    expect(await screen.findByText(/71% làm đúng/)).toBeInTheDocument();
    expect(screen.getByText(/nhóm câu 13–15/)).toBeInTheDocument();
    expect(screen.getByText("Cần kiểm tra")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Xem ở đề gốc: Đề 01, câu 12/ })[0]).toHaveAttribute("href", "/teacher/exams/e1#q-12");
    expect(screen.getByText("Trả lời ngắn", { selector: "span.bg-tab" })).toBeInTheDocument();
    // LaTeX được dựng bằng KaTeX, không để lộ mã.
    expect(document.querySelector(".katex")).not.toBeNull();
    const nav = screen.getByRole("navigation", { name: "Menu giáo viên" });
    expect(within(nav).getByRole("link", { name: "Ngân hàng câu hỏi" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText(/0 câu đã chọn/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tạo đề từ câu đã chọn" })).toBeDisabled();
  });

  it("topic checkbox sends every variant, encoded", async () => {
    const api = setup();
    renderRoute("/teacher/bank");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Mũ – logarit/ }));
    await waitFor(() => expect(listCalls(api).some((c) => c.search.includes("tags="))).toBe(true));
    const c = listCalls(api).find((x) => x.search.includes("tags="))!;
    expect(c.search).toBe("?tags=M%C5%A9%20%E2%80%93%20logarit&tags=m%C5%A9%20%E2%80%93%20logarit");
  });

  it("filter changes push history (Back undoes them); search typing replaces", async () => {
    setup();
    const { router } = renderRoute("/teacher/bank");
    fireEvent.click(await screen.findByRole("button", { name: "VD" }));
    await waitFor(() => expect(router.state.location.search).toBe("?levels=VD"));
    expect(router.state.historyAction).toBe("PUSH");
    await act(async () => { await router.navigate(-1); });
    expect(router.state.location.search).toBe("");
    await act(async () => { await router.navigate(1); });
    const input = await screen.findByLabelText("Tìm câu hỏi");
    fireEvent.change(input, { target: { value: "sin" } });
    await waitFor(() => expect(router.state.location.search).toContain("q=sin"));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("an unknown ?tag key shows a removable chip so the list is never filtered by an invisible tag", async () => {
    const api = setup();
    const { router } = renderRoute("/teacher/bank?tag=kh%C3%B4ng%20c%C3%B3");
    const remove = await screen.findByRole("button", { name: "Bỏ nhãn không có" });
    expect(screen.getByText(/không có \(không còn trong ngân hàng\)/)).toBeInTheDocument();
    fireEvent.click(remove);
    await waitFor(() => expect(router.state.location.search).toBe(""));
    await waitFor(() => expect(listCalls(api).some((c) => c.search === "")).toBe(true));
    expect(screen.queryByRole("button", { name: "Bỏ nhãn không có" })).toBeNull();
  });

  it("facets failure with a tag in the URL: the list still loads (unfiltered by tag) and Thử lại refetches facets", async () => {
    const api = setup({ "GET /bank/facets": { status: 500, json: { error: "internal" } } });
    renderRoute("/teacher/bank?tag=h%C3%A0m%20s%E1%BB%91");
    expect(await screen.findByText(/Không tải được bộ lọc\. Máy chủ đang gặp sự cố/)).toBeInTheDocument();
    expect(screen.getByText(/chưa lọc theo nhãn/)).toBeInTheDocument();
    expect(await screen.findByText(/71% làm đúng/)).toBeInTheDocument();
    expect(listCalls(api).every((c) => !c.search.includes("tags="))).toBe(true);
    api.set("GET /bank/facets", { json: facets });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(listCalls(api).some((c) => c.search.includes("tags=H%C3%A0m"))).toBe(true));
    expect(screen.queryByText(/Không tải được bộ lọc/)).toBeNull();
  });

  it("sends each variant once and caps at 100 with a Vietnamese notice", async () => {
    const many = Array.from({ length: 120 }, (_, i) => `Nhãn ${i}`);
    const api = setup({
      "GET /bank/facets": { json: { ...facets, tags: [{ key: "nhiều", label: "Nhiều", count: 5, variants: [...many, ...many] }] } },
    });
    renderRoute("/teacher/bank?tag=nhi%E1%BB%81u");
    expect(await screen.findByText("Chỉ lọc theo 100 cách viết nhãn đầu tiên. Hãy bỏ bớt nhãn đã chọn.")).toBeInTheDocument();
    await waitFor(() => expect(listCalls(api).some((c) => c.search.includes("tags="))).toBe(true));
    const sent = listCalls(api).find((c) => c.search.includes("tags="))!.search.split("&").filter((x) => x.includes("tags="));
    expect(sent).toHaveLength(100);
    expect(new Set(sent).size).toBe(100);
  });

  it("a single topic variant containing a comma is sent twice so the server does not split it", async () => {
    const api = setup({
      "GET /bank/facets": { json: { ...facets, tags: [{ key: "a, b", label: "A, B", count: 2, variants: ["A, B"] }] } },
    });
    renderRoute("/teacher/bank");
    fireEvent.click(await screen.findByRole("checkbox", { name: /A, B/ }));
    await waitFor(() => expect(listCalls(api).some((c) => c.search.includes("tags="))).toBe(true));
    expect(listCalls(api).find((c) => c.search.includes("tags="))!.search).toBe("?tags=A%2C%20B&tags=A%2C%20B");
  });

  it("an expanded card does not collapse when its content is clicked (only Thu gọn collapses)", async () => {
    setup({ "GET /bank/questions/a": { json: detail } });
    renderRoute("/teacher/bank");
    const content = (await screen.findAllByTestId("bank-card-content"))[0]!;
    fireEvent.click(content);
    expect(await screen.findByText("Đoạn dẫn chung")).toBeInTheDocument();
    fireEvent.click(content);
    expect(screen.getByText("Đoạn dẫn chung")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Thu gọn" })[0]!);
    expect(screen.queryByText("Đoạn dẫn chung")).toBeNull();
  });

  it("checkbox label carries the question number", async () => {
    setup();
    renderRoute("/teacher/bank");
    expect(await screen.findByRole("checkbox", { name: "Chọn câu 12" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Chọn câu 13" })).toBeInTheDocument();
  });

  it("level button toggles aria-pressed and sends levels", async () => {
    const api = setup();
    renderRoute("/teacher/bank");
    const vd = await screen.findByRole("button", { name: "VD" });
    expect(vd).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(vd);
    expect(await screen.findByRole("button", { name: "VD" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(listCalls(api).some((c) => c.search === "?levels=VD")).toBe(true));
  });

  it("type checkboxes default to all and the last one cannot be unchecked", async () => {
    const api = setup();
    renderRoute("/teacher/bank");
    const mcq = await screen.findByRole("checkbox", { name: "Trắc nghiệm" });
    const tf = screen.getByRole("checkbox", { name: "Đúng / Sai" });
    const sa = screen.getByRole("checkbox", { name: "Trả lời ngắn" });
    const essay = screen.getByRole("checkbox", { name: "Tự luận" });
    expect([mcq, tf, sa, essay].every((x) => (x as HTMLInputElement).checked)).toBe(true);
    expect(listCalls(api)[0]!.search).toBe("");
    fireEvent.click(mcq);
    fireEvent.click(tf);
    fireEvent.click(essay);
    await waitFor(() => expect(sa).toBeDisabled());
    await waitFor(() => expect(listCalls(api).some((c) => c.search === "?types=short_answer")).toBe(true));
  });

  it("debounces the search: exactly one request with q after 300 ms", async () => {
    const api = setup();
    renderRoute("/teacher/bank");
    const input = await screen.findByLabelText("Tìm câu hỏi");
    await screen.findByText(/71% làm đúng/);
    const before = listCalls(api).length;
    vi.useFakeTimers();
    for (const v of ["l", "lo", "log", "logarit"]) fireEvent.change(input, { target: { value: v } });
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(listCalls(api).length).toBe(before);
    await act(async () => { vi.advanceTimersByTime(150); });
    vi.useRealTimers();
    await waitFor(() => expect(listCalls(api).filter((c) => c.search.includes("q=logarit")).length).toBe(1));
    expect(listCalls(api).length).toBe(before + 1);
  });

  it("a level clicked during the search debounce is kept when the search fires", async () => {
    const api = setup();
    renderRoute("/teacher/bank");
    const input = await screen.findByLabelText("Tìm câu hỏi");
    await screen.findByText(/71% làm đúng/);
    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: "sin" } });
    fireEvent.click(screen.getByRole("button", { name: "NB" }));
    await act(async () => { vi.advanceTimersByTime(350); });
    vi.useRealTimers();
    await waitFor(() => expect(listCalls(api).some((c) => c.search.includes("q=sin") && c.search.includes("levels=NB"))).toBe(true));
  });

  it("keeps the selection across a filter change and a reload, in selection order", async () => {
    setup();
    const { unmount } = renderRoute("/teacher/bank");
    const boxes = await screen.findAllByRole("checkbox", { name: /^Chọn câu \d+$/ });
    fireEvent.click(boxes[1]!);
    fireEvent.click(boxes[0]!);
    expect(screen.getByText("2 câu đã chọn")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "TH" }));
    expect(await screen.findByText("2 câu đã chọn")).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(KEY)!)).toEqual(["b", "a"]);
    unmount();
    renderRoute("/teacher/bank");
    expect(await screen.findByText("2 câu đã chọn")).toBeInTheDocument();
    expect((await screen.findAllByRole("checkbox", { name: /^Chọn câu \d+$/ })).every((c) => (c as HTMLInputElement).checked)).toBe(true);
  });

  it("refuses the 201st question with a Vietnamese notice", async () => {
    sessionStorage.setItem(KEY, JSON.stringify(Array.from({ length: 200 }, (_, i) => `x${i}`)));
    setup();
    renderRoute("/teacher/bank");
    const boxes = await screen.findAllByRole("checkbox", { name: /^Chọn câu \d+$/ });
    fireEvent.click(boxes[0]!);
    expect(await screen.findByText("Tối đa 200 câu mỗi đề")).toBeInTheDocument();
    expect(screen.getByText("200 câu đã chọn")).toBeInTheDocument();
    expect((boxes[0] as HTMLInputElement).checked).toBe(false);
  });

  it("compose posts title and ids in order, clears the selection and opens the draft", async () => {
    const api = setup({ "POST /bank/compose": { status: 201, json: { examId: "e9", questionCount: 2 } } });
    const { router } = renderRoute("/teacher/bank");
    const boxes = await screen.findAllByRole("checkbox", { name: /^Chọn câu \d+$/ });
    fireEvent.click(boxes[1]!);
    fireEvent.click(boxes[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Tạo đề từ câu đã chọn" }));
    const dialog = await screen.findByRole("dialog", { name: "Tạo đề từ câu đã chọn" });
    const title = within(dialog).getByLabelText("Tên đề");
    expect((title as HTMLInputElement).value).toMatch(/^Đề tự tạo \d{2}\/\d{2}$/);
    fireEvent.change(title, { target: { value: "  Ôn mũ log  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher/exams/e9"));
    expect(api.to("POST", "/bank/compose")[0]!.body).toEqual({ title: "Ôn mũ log", questionIds: ["b", "a"] });
    expect(sessionStorage.getItem(KEY)).toBe("[]");
  });

  it("compose failure shows a Vietnamese message and keeps the selection", async () => {
    setup({ "POST /bank/compose": { status: 400, json: { error: "invalid_body" } } });
    renderRoute("/teacher/bank");
    fireEvent.click((await screen.findAllByRole("checkbox", { name: /^Chọn câu \d+$/ }))[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Tạo đề từ câu đã chọn" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/không còn trong ngân hàng/);
    expect(dialog).not.toHaveTextContent("invalid_body");
    expect(sessionStorage.getItem(KEY)).toBe('["a"]');
  });

  it("compose 500 and 429 are mapped, Escape closes the dialog", async () => {
    const api = setup({ "POST /bank/compose": { status: 500, json: { error: "internal" } } });
    renderRoute("/teacher/bank");
    fireEvent.click((await screen.findAllByRole("checkbox", { name: /^Chọn câu \d+$/ }))[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Tạo đề từ câu đã chọn" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    expect(await within(dialog).findByText("Máy chủ đang gặp sự cố. Thử lại sau ít phút.")).toBeInTheDocument();
    api.set("POST /bank/compose", { status: 429, json: { error: "too_many_attempts", retryAfterSec: 120 } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    expect(await within(dialog).findByText("Bạn thử quá nhiều lần. Vui lòng đợi 2 phút rồi thử lại.")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("clicking the content loads the detail and shows answer and group passage", async () => {
    const api = setup({ "GET /bank/questions/a": { json: detail } });
    renderRoute("/teacher/bank");
    fireEvent.click((await screen.findAllByTestId("bank-card-content"))[0]!);
    expect(await screen.findByText("Đoạn dẫn chung")).toBeInTheDocument();
    expect(screen.getByLabelText("đáp án đúng")).toBeInTheDocument();
    expect(api.to("GET", "/bank/questions/a")).toHaveLength(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Thu gọn" })[0]!);
    expect(screen.queryByText("Đoạn dẫn chung")).toBeNull();
  });

  it("the Xem đáp án button works from the keyboard path and a failed detail is mapped", async () => {
    setup({ "GET /bank/questions/a": { status: 500, json: { error: "internal" } } });
    renderRoute("/teacher/bank");
    fireEvent.click((await screen.findAllByRole("button", { name: "Xem đáp án" }))[0]!);
    expect(await screen.findByText(/Không tải được đáp án\. Máy chủ đang gặp sự cố/)).toBeInTheDocument();
    expect(screen.queryByText(/internal/)).toBeNull();
  });

  it("Tải thêm appends the next page", async () => {
    const api = setup();
    api.set("GET /bank/questions", (req) =>
      req.search.includes("offset=30")
        ? { json: page([qn("c", { number: 40 })], { total: 31 }) }
        : { json: page([qn("a"), qn("b", { number: 13 })], { total: 31, nextOffset: 30 }) },
    );
    renderRoute("/teacher/bank");
    expect(await screen.findByText(/31 câu khớp bộ lọc/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Tải thêm" }));
    await waitFor(() => expect(screen.getAllByRole("checkbox", { name: /^Chọn câu \d+$/ })).toHaveLength(3));
    expect(listCalls(api).some((c) => c.search === "?offset=30")).toBe(true);
    expect(screen.queryByRole("button", { name: "Tải thêm" })).toBeNull();
  });

  it("shows 12 topics then Xem thêm reveals the rest", async () => {
    setup();
    renderRoute("/teacher/bank");
    await screen.findByRole("checkbox", { name: /Hàm số/ });
    expect(screen.queryByRole("checkbox", { name: /Chủ đề 11/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Xem thêm" }));
    expect(screen.getByRole("checkbox", { name: /Chủ đề 11/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xem thêm" })).toBeNull();
  });

  it("empty result shows the empty state", async () => {
    setup({ "GET /bank/questions": { json: page([]) } });
    renderRoute("/teacher/bank?q=zzz");
    expect(await screen.findByText(/Không có câu nào khớp bộ lọc/)).toBeInTheDocument();
    expect(screen.getByLabelText("Tìm câu hỏi")).toHaveValue("zzz");
  });

  it("an empty bank explains how to fill it", async () => {
    setup({ "GET /bank/facets": { json: { ...facets, totalQuestions: 0, totalExams: 0, tags: [] } }, "GET /bank/questions": { json: page([]) } });
    renderRoute("/teacher/bank");
    expect(await screen.findByText(/Ngân hàng chưa có câu nào/)).toBeInTheDocument();
  });

  it("list 500 and 429 are mapped, never raw codes", async () => {
    const api = setup({ "GET /bank/questions": { status: 500, json: { error: "internal" } } });
    renderRoute("/teacher/bank");
    expect(await screen.findByText(/Không tải được danh sách câu hỏi\. Máy chủ đang gặp sự cố/)).toBeInTheDocument();
    expect(screen.queryByText(/internal/)).toBeNull();
    api.set("GET /bank/questions", { status: 429, json: { error: "too_many_attempts", retryAfterSec: 60 } });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText(/Bạn thử quá nhiều lần\. Vui lòng đợi 1 phút/)).toBeInTheDocument();
  });

  it("facets failure and a 400 invalid_query are mapped", async () => {
    setup({ "GET /bank/facets": { status: 500, json: { error: "internal" } }, "GET /bank/questions": { status: 400, json: { error: "invalid_query" } } });
    renderRoute("/teacher/bank");
    expect(await screen.findByText(/Không tải được bộ lọc\. Máy chủ đang gặp sự cố/)).toBeInTheDocument();
    expect(await screen.findByText(/Không tải được danh sách câu hỏi\. Thông tin gửi lên chưa hợp lệ/)).toBeInTheDocument();
    expect(screen.queryByText(/invalid_query/)).toBeNull();
  });
});
