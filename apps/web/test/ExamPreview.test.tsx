import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

const t = (text: string) => [{ type: "text", text }];

function detail(over: Record<string, unknown> = {}, flagged = true) {
  return {
    exam: {
      id: "e1", code: "ai-de21", title: "Đề số 21 — HSA Toán (AI)", status: "draft", source: "api",
      durationMinutes: 75, tags: ["hsa", "de-ai"], createdAt: "2026-12-16T02:12:00Z", publishedAt: null, ...over,
    },
    groups: [{ id: "g1", content: t("Dùng chung cho câu 6 và 7: bảng số liệu") }],
    questions: [
      { type: "mcq", number: 3, content: t("Tổng hoành độ là $x$:"), choices: [t("0"), t("4"), t("5"), t("9")], answer: "C", tags: ["hinh-hoc-oxy"], level: "VD" },
      { type: "short_answer", number: 4, content: t("Tính trung bình"), answer: "B", tags: flagged ? ["can-kiem-tra"] : [] },
      { type: "true_false", number: 5, content: t("Cho hàm số"), statements: [t("m1"), t("m2"), t("m3"), t("m4")], answer: [true, false, true, true] },
      { type: "short_answer", number: 6, groupId: "g1", content: t("Câu nhóm 1"), answer: "1" },
      { type: "short_answer", number: 7, groupId: "g1", content: t("Câu nhóm 2"), answer: "2" },
    ],
  };
}

function setup(d = detail()) {
  let current = d;
  const api = mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /exams/e1": () => ({ json: current }),
    "GET /exams": { json: { items: [] } },
  });
  return { api, set: (n: ReturnType<typeof detail>) => (current = n) };
}

describe("ExamPreview page", () => {
  it("renders the header, questions with answers, and the flagged banner", async () => {
    setup();
    renderRoute("/teacher/exams/e1");
    expect(await screen.findByRole("heading", { name: "Đề số 21 — HSA Toán (AI)" })).toBeInTheDocument();
    expect(screen.getByText("Nháp")).toBeInTheDocument();
    expect(screen.getByText(/ai-de21 · 5 câu · nhập qua API · 16\/12\/2026 09:12/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "‹ Đề thi" })).toHaveAttribute("href", "/teacher/exams");
    // correct choice highlighted
    const q3 = document.getElementById("q-3")!;
    expect(q3.querySelector("[data-correct='true']")).toHaveTextContent("C.");
    expect(within(q3).getByText("hinh-hoc-oxy · VD")).toBeInTheDocument();
    // flagged banner
    expect(screen.getByText("Còn 1 câu cần kiểm tra")).toBeInTheDocument();
    expect(screen.getByText(/\(câu 4\)/)).toBeInTheDocument();
    // sidebar summary
    expect(screen.getByText("1 trắc nghiệm · 1 đúng/sai · 3 trả lời ngắn")).toBeInTheDocument();
    expect(screen.getByLabelText("Thời gian mặc định (phút)")).toHaveValue("75");
    expect(screen.getByText("de-ai")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tới câu 4 (cần kiểm tra)" })).toHaveAttribute("href", "#q-4");
  });

  it("labels parts I, II, III like the student attempt, and not when the exam has none", async () => {
    const d = detail();
    setup({ ...d, questions: d.questions.filter((q) => q.number !== 4) }); // trắc nghiệm, đúng/sai, rồi trả lời ngắn
    const { unmount } = renderRoute("/teacher/exams/e1");
    const heads = await screen.findAllByRole("heading", { name: /^Phần / });
    expect(heads.map((e) => e.textContent)).toEqual(["Phần I · Trắc nghiệm", "Phần II · Đúng / Sai", "Phần III · Trả lời ngắn"]);
    unmount();
    setup(); // trả lời ngắn nằm hai khối: không chia phần
    renderRoute("/teacher/exams/e1");
    await screen.findByText("Còn 1 câu cần kiểm tra");
    expect(screen.queryByRole("heading", { name: /^Phần / })).toBeNull();
  });

  it("offers placing the exam into the library", async () => {
    setup();
    renderRoute("/teacher/exams/e1");
    expect(await screen.findByRole("heading", { name: "Xếp vào mục" })).toBeInTheDocument();
  });

  it("renders the group passage once, before the first question of the group", async () => {
    setup();
    renderRoute("/teacher/exams/e1");
    await screen.findByRole("heading", { name: /Đề số 21/ });
    expect(screen.getAllByText(/Dùng chung cho câu 6 và 7/)).toHaveLength(1);
    expect(screen.getByText("Đoạn dẫn chung · câu 6–7")).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Đoạn dẫn chung" });
    expect(section.nextElementSibling).toBe(document.getElementById("q-6"));
  });

  it("filters to flagged questions only", async () => {
    setup();
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Chỉ xem 1 câu này" }));
    expect(document.getElementById("q-4")).not.toBeNull();
    expect(document.getElementById("q-3")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Xem tất cả câu" }));
    expect(document.getElementById("q-3")).not.toBeNull();
  });

  it("publishes a clean draft", async () => {
    const s = setup(detail({}, false));
    s.api.set("POST /exams/e1/publish", () => {
      s.set(detail({ status: "published" }, false));
      return { json: { status: "published" } };
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Xuất bản" }));
    expect(await screen.findByRole("button", { name: "Gỡ xuất bản" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Giao đề" }).map((a) => a.getAttribute("href"))).toContain("/teacher/assign?exam=e1");
    expect(screen.getByText("Đã xuất bản")).toBeInTheDocument();
    expect(s.api.to("POST", "/exams/e1/publish")[0]!.search).toBe("");
    expect(screen.queryByRole("button", { name: "Xoá nháp" })).toBeNull();
  });

  it("draft has no Giao đề link", async () => {
    setup();
    renderRoute("/teacher/exams/e1");
    await screen.findByRole("button", { name: "Xuất bản" });
    expect(screen.queryAllByRole("link", { name: "Giao đề" }).map((a) => a.getAttribute("href"))).not.toContain("/teacher/assign?exam=e1");
  });

  it("409 has_flagged_questions shows the count and Vẫn xuất bản retries with force=true", async () => {
    const s = setup();
    s.api.set("POST /exams/e1/publish", (req) => {
      if (req.search === "?force=true") {
        s.set(detail({ status: "published" }));
        return { json: { status: "published" } };
      }
      return { status: 409, json: { error: "has_flagged_questions", count: 3 } };
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Xuất bản" }));
    expect(await screen.findByText("Còn 3 câu cần kiểm tra")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vẫn xuất bản" }));
    expect(await screen.findByRole("button", { name: "Gỡ xuất bản" })).toBeInTheDocument();
    expect(s.api.to("POST", "/exams/e1/publish").map((c) => c.search)).toEqual(["", "?force=true"]);
  });

  it("shows an error for other publish failures", async () => {
    const s = setup(detail({}, false));
    s.api.set("POST /exams/e1/publish", { status: 500, text: "x" });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Xuất bản" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Không xuất bản được");
    expect(screen.queryByRole("button", { name: "Vẫn xuất bản" })).toBeNull();
  });

  it("unpublishes a published exam", async () => {
    const s = setup(detail({ status: "published" }, false));
    s.api.set("POST /exams/e1/unpublish", () => {
      s.set(detail({ status: "draft" }, false));
      return { json: { status: "draft" } };
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Gỡ xuất bản" }));
    expect(await screen.findByRole("button", { name: "Xuất bản" })).toBeInTheDocument();
    expect(screen.getByText("Nháp")).toBeInTheDocument();
  });

  it("maps 409 exam_assigned on unpublish and delete to Vietnamese", async () => {
    const s = setup(detail({ status: "published" }, false));
    s.api.set("POST /exams/e1/unpublish", { status: 409, json: { error: "exam_assigned" } });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Gỡ xuất bản" }));
    const a = await screen.findByRole("alert");
    expect(a).toHaveTextContent("Đề đã được giao cho học sinh nên không gỡ xuất bản hay xoá được.");
    expect(a.textContent).not.toMatch(/exam_assigned|409/);
  });

  it("maps 409 exam_assigned on delete to Vietnamese", async () => {
    const s = setup(detail({ status: "draft" }, false));
    s.api.set("DELETE /exams/e1", { status: 409, json: { error: "exam_assigned" } });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Xoá nháp" }));
    fireEvent.click(screen.getByRole("button", { name: "Xoá hẳn" }));
    const a = await screen.findByRole("alert");
    expect(a).toHaveTextContent("Đề đã được giao cho học sinh nên không gỡ xuất bản hay xoá được.");
    expect(a.textContent).not.toMatch(/exam_assigned|409/);
  });

  it("quick-edit: PATCHes the answer and removes the flag tag", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1/questions/4", () => {
      const d = detail({}, false);
      (d.questions[1] as { answer: string }).answer = "13/4";
      s.set(d);
      return { json: {} };
    });
    renderRoute("/teacher/exams/e1");
    const form = await screen.findByRole("form", { name: "Sửa đáp án câu 4" });
    fireEvent.change(within(form).getByLabelText("Đáp án"), { target: { value: " 13/4 " } });
    fireEvent.change(within(form).getByLabelText(/Chấp nhận thêm/), { target: { value: "3,25; 3.25" } });
    fireEvent.click(within(form).getByRole("button", { name: "Lưu & bỏ cờ" }));
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/4")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/4")[0]!.body).toEqual({ answer: "13/4", accept: ["3,25", "3.25"], tags: [] });
    // flag gone after refetch
    await waitFor(() => expect(screen.queryByText("Cần kiểm tra")).toBeNull());
    expect(screen.queryByText(/Còn 1 câu cần kiểm tra/)).toBeNull();
    expect(screen.getByText("13/4")).toBeInTheDocument();
  });

  it("regression: with the flagged-only filter on, clearing the last flag shows all questions again", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1/questions/4", () => {
      s.set(detail({}, false));
      return { json: {} };
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Chỉ xem 1 câu này" }));
    expect(document.getElementById("q-3")).toBeNull();
    const form = await screen.findByRole("form", { name: "Sửa đáp án câu 4" });
    fireEvent.click(within(form).getByRole("button", { name: "Lưu & bỏ cờ" }));
    await waitFor(() => expect(document.getElementById("q-3")).not.toBeNull());
    expect(document.getElementById("q-7")).not.toBeNull();
  });

  it("quick-edit keeps other tags when removing the flag", async () => {
    const d = detail();
    (d.questions[1] as { tags: string[] }).tags = ["ham-so", "can-kiem-tra"];
    const s = setup(d);
    s.api.set("PATCH /exams/e1/questions/4", { json: {} });
    renderRoute("/teacher/exams/e1");
    const form = await screen.findByRole("form", { name: "Sửa đáp án câu 4" });
    fireEvent.click(within(form).getByRole("button", { name: "Lưu & bỏ cờ" }));
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/4")).toHaveLength(1));
    expect((s.api.to("PATCH", "/exams/e1/questions/4")[0]!.body as { tags: string[] }).tags).toEqual(["ham-so"]);
  });

  it("quick-edit mcq: choose another letter", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1/questions/3", { json: {} });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Sửa đáp án câu 3" }));
    const form = screen.getByRole("form", { name: "Sửa đáp án câu 3" });
    expect(within(form).getByRole("radio", { name: "C" })).toBeChecked();
    fireEvent.click(within(form).getByRole("radio", { name: "B" }));
    fireEvent.click(within(form).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/3")).toHaveLength(1));
    // not flagged: no tags in the patch
    expect(s.api.to("PATCH", "/exams/e1/questions/3")[0]!.body).toEqual({ answer: "B" });
  });

  it("quick-edit true/false: toggle the four statements", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1/questions/5", { json: {} });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Sửa đáp án câu 5" }));
    const form = screen.getByRole("form", { name: "Sửa đáp án câu 5" });
    expect(within(form).getByRole("checkbox", { name: "Ý a đúng" })).toBeChecked();
    expect(within(form).getByRole("checkbox", { name: "Ý b đúng" })).not.toBeChecked();
    fireEvent.click(within(form).getByRole("checkbox", { name: "Ý b đúng" }));
    fireEvent.click(within(form).getByRole("checkbox", { name: "Ý d đúng" }));
    fireEvent.click(within(form).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/5")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/5")[0]!.body).toEqual({ answer: [true, true, true, false] });
  });

  it("quick-edit rejects an empty short answer and shows save errors", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1/questions/4", { status: 400, json: { error: "invalid_bundle" } });
    renderRoute("/teacher/exams/e1");
    const form = await screen.findByRole("form", { name: "Sửa đáp án câu 4" });
    fireEvent.change(within(form).getByLabelText("Đáp án"), { target: { value: "  " } });
    expect(within(form).getByRole("button", { name: "Lưu & bỏ cờ" })).toBeDisabled();
    fireEvent.change(within(form).getByLabelText("Đáp án"), { target: { value: "9" } });
    fireEvent.click(within(form).getByRole("button", { name: "Lưu & bỏ cờ" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("Không lưu được");
  });

  it("deletes a draft after confirmation and returns to the list", async () => {
    const s = setup();
    s.api.set("DELETE /exams/e1", { status: 204 });
    const { router } = renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Xoá nháp" }));
    expect(s.api.to("DELETE", "/exams/e1")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Xoá hẳn" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher/exams"));
    expect(s.api.to("DELETE", "/exams/e1")).toHaveLength(1);
  });

  it("saves the default duration on blur", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1", { json: {} });
    renderRoute("/teacher/exams/e1");
    const input = await screen.findByLabelText("Thời gian mặc định (phút)");
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.blur(input);
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1")[0]!.body).toEqual({ durationMinutes: 90 });
  });

  it("shows not-found for a missing exam", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /exams/zzz": { status: 404, json: { error: "not_found" } } });
    renderRoute("/teacher/exams/zzz");
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy đề này.");
  });
});

describe("ExamPreview: sửa câu", () => {
  const open = async (n: number) => {
    fireEvent.click(await screen.findByRole("button", { name: `Sửa câu ${n}` }));
    return screen.getByRole("dialog", { name: `Sửa câu ${n}` });
  };
  const type = (root: HTMLElement, label: string, value: string) =>
    fireEvent.change(within(root).getByLabelText(label), { target: { value } });
  const save = (root: HTMLElement) => fireEvent.click(within(root).getByRole("button", { name: "Lưu câu" }));

  it("sends only the changed fields and keeps figures; preview follows the source", async () => {
    const d = detail();
    const figure = { type: "image", src: "asset:11111111-1111-4111-8111-111111111111", alt: "Đồ thị" };
    (d.questions[0] as { content: unknown[] }).content = [...t("Tổng hoành độ là $x$:"), figure];
    const s = setup(d);
    s.api.set("PATCH /exams/e1/questions/3", { json: {} });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    expect(within(dlg).getByLabelText("Đề bài")).toHaveValue("Tổng hoành độ là $x$:");
    expect(within(dlg).getByLabelText("Đề bài")).toHaveFocus();
    type(dlg, "Đề bài", "Tổng tung độ là:");
    type(dlg, "Phương án B", "**bảy**");
    type(dlg, "Lời giải", "Vì $5=5$");
    type(dlg, "Nhãn (cách nhau bằng dấu ;)", "hinh-hoc-oxy; vectơ ;");
    fireEvent.change(within(dlg).getByLabelText("Mức độ"), { target: { value: "VDC" } });
    const preview = within(dlg).getByRole("region", { name: "Xem trước" });
    expect(preview).toHaveTextContent("Tổng tung độ là:");
    expect(preview.querySelector("strong")).toHaveTextContent("bảy");
    expect(within(preview).getByRole("img", { name: "Đồ thị" })).toBeInTheDocument();
    save(dlg);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(s.api.to("PATCH", "/exams/e1/questions/3")[0]!.body).toEqual({
      content: [...t("Tổng tung độ là:"), figure],
      choices: [t("0"), t("**bảy**"), t("5"), t("9")],
      solution: t("Vì $5=5$"),
      tags: ["hinh-hoc-oxy", "vectơ"],
      level: "VDC",
    });
  });

  it("edits true/false statements, table cells and the answer", async () => {
    const d = detail();
    const table = { type: "table", rows: [[{ text: "x" }, { text: "1" }]] };
    (d.questions[2] as { content: unknown[] }).content = [...t("Cho hàm số"), table];
    const s = setup(d);
    s.api.set("PATCH /exams/e1/questions/5", { json: {} });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(5);
    type(dlg, "Đề bài – ô hàng 1, cột 2", "2");
    type(dlg, "Ý c", "m3 sửa");
    fireEvent.click(within(dlg).getByRole("checkbox", { name: "Ý b đúng" }));
    save(dlg);
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/5")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/5")[0]!.body).toEqual({
      content: [...t("Cho hàm số"), { type: "table", rows: [[{ text: "x" }, { text: "2" }]] }],
      statements: [t("m1"), t("m2"), t("m3 sửa"), t("m4")],
      answer: [true, true, true, true],
    });
  });

  it("fixing text on a flagged question keeps the flag and sends no tags", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1/questions/4", { json: {} });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(4);
    expect(within(dlg).getByRole("checkbox", { name: "Bỏ cờ “Cần kiểm tra”" })).not.toBeChecked();
    type(dlg, "Đề bài", "Tính số trung bình");
    save(dlg);
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/4")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/4")[0]!.body).toEqual({ content: t("Tính số trung bình") });
  });

  it("never sends untouched tags, even ones the tag box cannot round-trip", async () => {
    const d = detail();
    (d.questions[0] as { tags: string[] }).tags = [" a;b ", "x", "x"];
    const s = setup(d);
    s.api.set("PATCH /exams/e1/questions/3", { json: {} });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    type(dlg, "Đề bài", "khác");
    save(dlg);
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/3")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/3")[0]!.body).toEqual({ content: t("khác") });
  });

  it("a draft saves directly as before without confirm or dryRun", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const s = setup(detail({ status: "draft" }, false));
    s.api.set("PATCH /exams/e1/questions/3", { json: {} });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    type(dlg, "Phương án A", "-1");
    save(dlg);
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/3")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/3")[0]!.search).toBe("");
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it("a published exam is checked first, then published", async () => {
    const base = detail({ status: "published" }, false);
    const updatedQ = { ...base.questions[0]!, content: t("Tổng tung độ là:") };
    const s = setup(base);
    s.api.set("PATCH /exams/e1/questions/3", (req) => ({
      json: {
        question: updatedQ,
        regraded: 0,
        skipped: 0,
        warnings: req.search === "?dryRun=true" ? [{ path: "content[0]", message: "Hình chưa có mô tả." }] : [],
        impact: { attempts: 3, inProgress: 1, newRevision: true },
      },
    }));
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    type(dlg, "Đề bài", "Tổng tung độ là:");
    fireEvent.click(within(dlg).getByRole("button", { name: "Kiểm tra trước khi xuất bản" }));
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/3")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/3")[0]!.search).toBe("?dryRun=true");
    expect(await within(dlg).findByText("Đang dùng")).toBeInTheDocument();
    expect(within(dlg).getByText("Bản sửa")).toBeInTheDocument();
    expect(within(dlg).getByText("3 bài đã làm hoặc đang làm giữ nguyên câu và đáp án cũ.")).toBeInTheDocument();
    expect(within(dlg).getByText("Hình chưa có mô tả.")).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("button", { name: "Xuất bản bản sửa" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const calls = s.api.to("PATCH", "/exams/e1/questions/3");
    expect(calls).toHaveLength(2);
    expect(calls[1]!.search).toBe("");
    expect(calls[1]!.body).not.toHaveProperty("regrade");
  });

  it("a key change asks: chỉ áp dụng cho bài làm mới, or chấm lại", async () => {
    const base = detail({ status: "published" }, false);
    const updatedQ = { ...base.questions[0]!, answer: "B" };
    const s = setup(base);
    s.api.set("PATCH /exams/e1/questions/3", (req) => ({
      json: {
        question: updatedQ,
        regraded: req.search === "?dryRun=true" ? 0 : 2,
        skipped: req.search === "?dryRun=true" ? 0 : 1,
        warnings: [],
        impact: { attempts: 3, inProgress: 0, newRevision: req.search === "?dryRun=true" },
      },
    }));
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    fireEvent.click(within(dlg).getByRole("radio", { name: "B" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Kiểm tra trước khi xuất bản" }));
    const publishBtn = await within(dlg).findByRole("button", { name: "Xuất bản bản sửa" });
    expect(publishBtn).toBeDisabled();
    expect(within(dlg).getByRole("radio", { name: /Chỉ áp dụng cho bài làm mới/ })).not.toBeChecked();
    const regradeRadio = within(dlg).getByRole("radio", { name: /Chấm lại bài cũ/ });
    fireEvent.click(regradeRadio);
    expect(publishBtn).toBeEnabled();
    fireEvent.click(publishBtn);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const calls = s.api.to("PATCH", "/exams/e1/questions/3");
    expect(calls).toHaveLength(2);
    expect((calls[1]!.body as { regrade?: boolean }).regrade).toBe(true);
    expect(await screen.findByText("Đã chấm lại 2 bài. 1 bài thuộc phiên bản có phương án khác nên giữ nguyên.")).toBeInTheDocument();
  });

  it("the quick answer edit shows the same choice on 409 regrade_choice_required", async () => {
    const base = detail({ status: "published" }, false);
    const updatedQ = { ...base.questions[0]!, answer: "B" };
    const s = setup(base);
    s.api.set("PATCH /exams/e1/questions/3", (req) => {
      const b = req.body as { regrade?: boolean };
      if (b.regrade === undefined) return { status: 409, json: { error: "regrade_choice_required", attempts: 3 } };
      return {
        json: {
          question: updatedQ,
          regraded: 2,
          skipped: 1,
          warnings: [],
          impact: { attempts: 3, inProgress: 0, newRevision: false },
        },
      };
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Sửa đáp án câu 3" }));
    const form = screen.getByRole("form", { name: "Sửa đáp án câu 3" });
    fireEvent.click(within(form).getByRole("radio", { name: "B" }));
    fireEvent.click(within(form).getByRole("button", { name: "Lưu" }));
    const q3 = document.getElementById("q-3")!;
    const confirmBtn = await within(q3).findByRole("button", { name: "Xác nhận" });
    expect(confirmBtn).toBeDisabled();
    expect(within(q3).getByRole("radio", { name: /Chỉ áp dụng cho bài làm mới/ })).not.toBeChecked();
    fireEvent.click(within(q3).getByRole("radio", { name: /Chấm lại bài cũ/ }));
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/3")).toHaveLength(2));
    expect(s.api.to("PATCH", "/exams/e1/questions/3")[1]!.body).toEqual({ answer: "B", regrade: true });
    expect(await screen.findByText("Đã chấm lại 2 bài. 1 bài thuộc phiên bản có phương án khác nên giữ nguyên.")).toBeInTheDocument();
  });

  it("quick answer edit shows an error alert when confirming regrade fails with 500", async () => {
    const s = setup(detail({ status: "published" }, false));
    s.api.set("PATCH /exams/e1/questions/3", (req) => {
      const b = req.body as { regrade?: boolean };
      if (b.regrade === undefined) return { status: 409, json: { error: "regrade_choice_required", attempts: 3 } };
      return { status: 500, json: { error: "internal" } };
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Sửa đáp án câu 3" }));
    const form = screen.getByRole("form", { name: "Sửa đáp án câu 3" });
    fireEvent.click(within(form).getByRole("radio", { name: "B" }));
    fireEvent.click(within(form).getByRole("button", { name: "Lưu" }));
    const q3 = document.getElementById("q-3")!;
    fireEvent.click(await within(q3).findByRole("radio", { name: /Chấm lại bài cũ/ }));
    fireEvent.click(within(q3).getByRole("button", { name: "Xác nhận" }));
    expect(await within(q3).findByRole("alert")).toHaveTextContent("Không lưu được.");
  });

  it("draft QuestionEditor surfaces regrade choice on 409 regrade_choice_required and submits with regrade", async () => {
    const base = detail({ status: "draft" }, false);
    const updatedQ = { ...base.questions[0]!, answer: "B" };
    const s = setup(base);
    s.api.set("PATCH /exams/e1/questions/3", (req) => {
      const b = req.body as { regrade?: boolean };
      if (b.regrade === undefined) return { status: 409, json: { error: "regrade_choice_required", attempts: 2 } };
      return {
        json: {
          question: updatedQ,
          regraded: 2,
          skipped: 0,
          warnings: [],
          impact: { attempts: 2, inProgress: 0, newRevision: false },
        },
      };
    });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    fireEvent.click(within(dlg).getByRole("radio", { name: "B" }));
    save(dlg);
    const confirmBtn = await within(dlg).findByRole("button", { name: "Xác nhận" });
    expect(confirmBtn).toBeDisabled();
    fireEvent.click(within(dlg).getByRole("radio", { name: /Chấm lại bài cũ/ }));
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const calls = s.api.to("PATCH", "/exams/e1/questions/3");
    expect(calls).toHaveLength(2);
    expect(calls[0]!.search).toBe("");
    expect(calls[1]!.body).toEqual({ answer: "B", regrade: true });
    expect(await screen.findByText("Đã chấm lại 2 bài.")).toBeInTheDocument();
  });

  it("published PublishCheck surfaces regrade choice if publish races into 409 after dryRun saw 0 attempts", async () => {
    const base = detail({ status: "published" }, false);
    const updatedQ = { ...base.questions[0]!, answer: "B" };
    const s = setup(base);
    s.api.set("PATCH /exams/e1/questions/3", (req) => {
      if (req.search === "?dryRun=true") {
        return {
          json: {
            question: updatedQ,
            regraded: 0,
            skipped: 0,
            warnings: [],
            impact: { attempts: 0, inProgress: 0, newRevision: true },
          },
        };
      }
      const b = req.body as { regrade?: boolean };
      if (b.regrade === undefined) return { status: 409, json: { error: "regrade_choice_required", attempts: 1 } };
      return {
        json: {
          question: updatedQ,
          regraded: 0,
          skipped: 0,
          warnings: [],
          impact: { attempts: 1, inProgress: 1, newRevision: true },
        },
      };
    });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    fireEvent.click(within(dlg).getByRole("radio", { name: "B" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Kiểm tra trước khi xuất bản" }));
    const publishBtn = await within(dlg).findByRole("button", { name: "Xuất bản bản sửa" });
    expect(publishBtn).toBeEnabled();
    fireEvent.click(publishBtn);
    // 409 arrives -> PublishCheck now asks for regrade choice and disables publish button until selected
    const keepOldRadio = await within(dlg).findByRole("radio", { name: /Chỉ áp dụng cho bài làm mới/ });
    expect(publishBtn).toBeDisabled();
    fireEvent.click(keepOldRadio);
    expect(publishBtn).toBeEnabled();
    fireEvent.click(publishBtn);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const calls = s.api.to("PATCH", "/exams/e1/questions/3");
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body).toEqual({ answer: "B", regrade: false });
  });

  it("warns when a formula does not render", async () => {
    const base = detail({ status: "published" }, false);
    const updatedQ = { ...base.questions[0]!, content: t("Tính $\\khongco{1}$") };
    const s = setup(base);
    s.api.set("PATCH /exams/e1/questions/3", {
      json: {
        question: updatedQ,
        regraded: 0,
        skipped: 0,
        warnings: [],
        impact: { attempts: 0, inProgress: 0, newRevision: true },
      },
    });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    type(dlg, "Đề bài", "Tính $\\khongco{1}$");
    fireEvent.click(within(dlg).getByRole("button", { name: "Kiểm tra trước khi xuất bản" }));
    expect(await within(dlg).findByText("Bản sửa")).toBeInTheDocument();
    expect(await within(dlg).findByText(/Có công thức không hiển thị được/)).toBeInTheDocument();
  });

  it("history lists old versions with date and attempt count, and opens one read-only", async () => {
    const s = setup(detail({ status: "published" }, false));
    s.api.set("GET /exams/e1/questions/3/revisions", {
      json: {
        items: [
          {
            lastRevision: 1,
            replacedAt: "2026-12-27T08:00:00Z",
            replacedBy: "t1",
            attempts: 4,
            question: {
              type: "mcq",
              number: 3,
              content: t("Đề bài bản cũ"),
              choices: [t("0"), t("4"), t("5"), t("9")],
              answer: "A",
            },
          },
        ],
      },
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Lịch sử câu 3" }));
    const dlg = await screen.findByRole("dialog", { name: "Lịch sử câu 3" });
    const revBtn = await within(dlg).findByRole("button", { name: /Dùng đến 27\/12\/2026 · 4 bài/ });
    fireEvent.click(revBtn);
    expect(await within(dlg).findByText("Đề bài bản cũ")).toBeInTheDocument();
    expect(within(dlg).queryByRole("button", { name: /Sửa/ })).toBeNull();
  });

  it("cannot be closed while saving", async () => {
    const s = setup();
    let finish!: () => void;
    s.api.set("PATCH /exams/e1/questions/3", () => new Promise((r) => (finish = () => r({ json: {} }))));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    type(dlg, "Đề bài", "khác");
    save(dlg);
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Huỷ" })).toBeDisabled());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    confirm.mockRestore();
  });

  it("removes a solution that was emptied; ticking the box removes the flag", async () => {
    const d = detail();
    (d.questions[1] as { solution?: unknown }).solution = t("cũ");
    const s = setup(d);
    s.api.set("PATCH /exams/e1/questions/4", { json: {} });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(4);
    fireEvent.click(within(dlg).getByRole("checkbox", { name: "Bỏ cờ “Cần kiểm tra”" }));
    type(dlg, "Lời giải", "  ");
    save(dlg);
    await waitFor(() => expect(s.api.to("PATCH", "/exams/e1/questions/4")).toHaveLength(1));
    expect(s.api.to("PATCH", "/exams/e1/questions/4")[0]!.body).toEqual({ solution: null, tags: [] });
  });

  it("blocks blank texts in Vietnamese and maps server errors without API codes", async () => {
    const s = setup();
    s.api.set("PATCH /exams/e1/questions/3", {
      status: 400,
      json: { error: "invalid_question", issues: [{ path: "choices[1][0].src", message: "asset không tồn tại" }] },
    });
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    type(dlg, "Phương án C", "   ");
    save(dlg);
    expect(within(dlg).getByRole("alert")).toHaveTextContent("Không được để trống: phương án C.");
    expect(s.api.to("PATCH", "/exams/e1/questions/3")).toHaveLength(0);
    type(dlg, "Phương án C", "6");
    save(dlg);
    await waitFor(() => expect(within(dlg).getByRole("alert")).toHaveTextContent("Không lưu được. Kiểm tra lại: phương án B."));
    expect(dlg.textContent).not.toMatch(/invalid_question|400|choices/);
  });

  it("Escape closes; with unsaved changes it asks first", async () => {
    setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderRoute("/teacher/exams/e1");
    let dlg = await open(3);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
    dlg = await open(3);
    type(dlg, "Đề bài", "khác");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    confirm.mockReturnValue(true);
    fireEvent.click(within(dlg).getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    confirm.mockRestore();
  });

  it("warns on a published exam that edits apply only to new attempts", async () => {
    setup(detail({ status: "published" }, false));
    renderRoute("/teacher/exams/e1");
    const dlg = await open(3);
    expect(dlg).toHaveTextContent("Đề đã xuất bản: bản sửa chỉ áp dụng cho lượt làm mới. Bài đã làm và đang làm giữ câu cũ.");
  });
});

describe("ExamPreview essay rubric", () => {
  const essay = {
    type: "essay", number: 2, content: t("Chứng minh đẳng thức vectơ"), points: 2,
    rubric: [{ text: "MA + MC = 2·MO", points: 0.75 }, { text: "MB + MD = 2·MO", points: 0.75 }, { text: "Kết luận", points: 0.5 }],
  };
  const withEssay = () => {
    const d = detail({}, false);
    return { ...d, questions: [...d.questions, essay] };
  };

  it("lists the rubric steps with their points and has no answer quick-edit", async () => {
    setup(withEssay() as never);
    renderRoute("/teacher/exams/e1");
    const q2 = await waitFor(() => {
      const el = document.getElementById("q-2");
      expect(el).not.toBeNull();
      return el!;
    });
    const rubric = within(q2).getByRole("region", { name: "Thang chấm" });
    expect(rubric).toHaveTextContent("Thang chấm · tối đa 2 điểm");
    expect(rubric).toHaveTextContent("Bước 1. MA + MC = 2·MO");
    expect(within(rubric).getAllByText("0,75", { selector: "b" })).toHaveLength(2);
    expect(within(q2).queryByRole("button", { name: "Sửa đáp án câu 2" })).toBeNull();
    expect(within(q2).getByText("Câu 2 · Tự luận")).toBeInTheDocument();
  });

  it("edits the rubric and sends PATCH { rubric }", async () => {
    const { api } = setup(withEssay() as never);
    api.set("PATCH /exams/e1/questions/2", { json: { question: essay, regraded: 0 } });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Sửa thang chấm câu 2" }));
    fireEvent.change(screen.getByLabelText("Điểm bước 3"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm bước" }));
    fireEvent.change(screen.getByLabelText("Nội dung bước 4"), { target: { value: "Trình bày" } });
    fireEvent.change(screen.getByLabelText("Điểm bước 4"), { target: { value: "0,25" } });
    expect(screen.getByText("Tổng 2,75 điểm")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Lưu thang chấm" }));
    await waitFor(() => expect(api.to("PATCH", "/exams/e1/questions/2")).toHaveLength(1));
    expect(api.to("PATCH", "/exams/e1/questions/2")[0]!.body).toEqual({
      rubric: [
        { text: "MA + MC = 2·MO", points: 0.75 },
        { text: "MB + MD = 2·MO", points: 0.75 },
        { text: "Kết luận", points: 1 },
        { text: "Trình bày", points: 0.25 },
      ],
    });
  });

  it("rejects points that are not a multiple of 0,25 before sending", async () => {
    const { api } = setup(withEssay() as never);
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Sửa thang chấm câu 2" }));
    fireEvent.change(screen.getByLabelText("Điểm bước 1"), { target: { value: "0,6" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thang chấm" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Điểm bước 1 phải là bội của 0,25");
    expect(api.to("PATCH", "/exams/e1/questions/2")).toHaveLength(0);
  });

  it("explains 409 rubric_locked", async () => {
    const { api } = setup(withEssay() as never);
    api.set("PATCH /exams/e1/questions/2", { status: 409, json: { error: "rubric_locked" } });
    renderRoute("/teacher/exams/e1");
    fireEvent.click(await screen.findByRole("button", { name: "Sửa thang chấm câu 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu thang chấm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Đã có bài nộp cho câu này nên không sửa được thang chấm.");
  });
});

