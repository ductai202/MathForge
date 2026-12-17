import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
