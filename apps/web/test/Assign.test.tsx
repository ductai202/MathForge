import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

const exams = [
  { id: "e1", code: "D03", title: "Đề số 03", status: "published", source: "web", questionCount: 50, flaggedCount: 0, createdAt: "2026-12-01T00:00:00Z", publishedAt: "2026-12-02T00:00:00Z" },
  { id: "e2", code: "D04", title: "Đề nháp 04", status: "draft", source: "web", questionCount: 10, flaggedCount: 0, createdAt: "2026-12-01T00:00:00Z", publishedAt: null },
];
const classes = [
  { id: "c1", name: "Lớp HSA K25", code: "HSA-K25", selfRegister: true, archivedAt: null, studentCount: 38, pendingCount: 0, openAssignments: 0, avg10: null },
];

function setup(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /exams": { json: { items: exams } },
    "GET /exams/e1": { json: { exam: { id: "e1", code: "D03", title: "Đề số 03", durationMinutes: 75 }, groups: [], questions: [] } },
    "GET /classes": { json: classes },
    "GET /students": (req) =>
      req.search.includes("Ha")
        ? { json: [{ userId: "s9", name: "Phạm Thu Hà", username: "TTC-0009", classNames: ["Lớp khác"] }] }
        : { json: [{ userId: "s8", name: "Hà Trong Lớp", username: "TTC-0008", classNames: ["Lớp HSA K25"] }] },
    "POST /assignments": { status: 201, json: { id: "a1" } },
    "GET /assignments": { json: [] },
    ...extra,
  });
}

async function addClass() {
  fireEvent.change(await screen.findByLabelText("Thêm lớp hoặc học sinh"), { target: { value: "HSA" } });
  fireEvent.click(await screen.findByRole("button", { name: /Lớp HSA K25 \(38\)/ }));
}
async function addStudent() {
  fireEvent.change(screen.getByLabelText("Thêm lớp hoặc học sinh"), { target: { value: "Ha" } });
  fireEvent.click(await screen.findByRole("button", { name: /Phạm Thu Hà/ }));
}

describe("Teacher Assign", () => {
  it("applies saved defaults (no choice shuffle, reveal after due)", async () => {
    setup({
      "GET /teacher/settings": {
        json: { displayName: "T", username: "t", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: true, shuffleChoices: false, revealAfterDue: true, autoApprove: false } },
      },
    });
    renderRoute("/teacher/assign?exam=e1");
    await waitFor(() => expect(screen.getByLabelText("Trộn phương án A–D")).not.toBeChecked());
    expect(screen.getByLabelText("Trộn thứ tự câu")).toBeChecked();
    fireEvent.change(screen.getByLabelText("Hạn nộp"), { target: { value: "2030-01-01T10:00" } });
    expect(screen.getByLabelText(/Sau hạn nộp/)).toBeChecked();
  });

  it("a touched shuffle checkbox survives a late settings load", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    setup({
      "GET /teacher/settings": async () => {
        await gate;
        return {
          json: { displayName: "T", username: "t", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: true, shuffleChoices: true, revealAfterDue: true, autoApprove: false } },
        };
      },
    });
    renderRoute("/teacher/assign?exam=e1");
    const questions = await screen.findByLabelText("Trộn thứ tự câu");
    expect(questions).toBeChecked(); // mặc định tạm khi chưa có cài đặt
    fireEvent.click(questions);
    expect(questions).not.toBeChecked();
    release();
    await waitFor(() => expect(screen.getByLabelText("Hạn nộp")).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByLabelText("Trộn thứ tự câu")).not.toBeChecked();
    expect(screen.getByLabelText("Trộn phương án A–D")).toBeChecked();
  });

  it("lists only published exams and preselects ?exam", async () => {
    setup();
    renderRoute("/teacher/assign?exam=e1");
    const sel = (await screen.findByLabelText("Đề")) as HTMLSelectElement;
    await waitFor(() => expect(sel.value).toBe("e1"));
    expect(within(sel).queryByText(/Đề nháp 04/)).toBeNull();
    expect(within(sel).getByText("Đề số 03 — D03 (50 câu)")).toBeInTheDocument();
    await waitFor(() => expect((screen.getByLabelText("Thời gian (phút)") as HTMLInputElement).value).toBe("75"));
  });

  it("summary counts class students plus extra individual students", async () => {
    setup();
    renderRoute("/teacher/assign?exam=e1");
    await addClass();
    expect(await screen.findByText("38 học sinh sẽ nhận đề")).toBeInTheDocument();
    await addStudent();
    expect(await screen.findByText("39 học sinh sẽ nhận đề")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ Phạm Thu Hà" }));
    expect(screen.getByText("38 học sinh sẽ nhận đề")).toBeInTheDocument();
  });

  it("does not double count a student already in a selected class", async () => {
    setup();
    renderRoute("/teacher/assign?exam=e1");
    await addClass();
    fireEvent.change(screen.getByLabelText("Thêm lớp hoặc học sinh"), { target: { value: "Trong" } });
    fireEvent.click(await screen.findByRole("button", { name: /Hà Trong Lớp/ }));
    expect(await screen.findByText("38 học sinh sẽ nhận đề")).toBeInTheDocument();
  });

  it("practice hides the duration field", async () => {
    setup();
    renderRoute("/teacher/assign?exam=e1");
    await screen.findByLabelText("Thời gian (phút)");
    fireEvent.click(screen.getByRole("button", { name: /Ôn tập/ }));
    expect(screen.queryByLabelText("Thời gian (phút)")).toBeNull();
  });

  it("practice hides the reveal options, shows the note, and sends reveal after_submit", async () => {
    const api = setup();
    renderRoute("/teacher/assign?exam=e1");
    await addClass();
    fireEvent.click(screen.getByRole("button", { name: /Ôn tập/ }));
    expect(screen.queryByLabelText(/Ngay khi nộp bài/)).toBeNull();
    expect(screen.queryByLabelText(/Sau hạn nộp/)).toBeNull();
    expect(screen.getAllByText("Ôn tập: đáp án hiện ngay khi học sinh kiểm tra từng câu.").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Lời giải mở/)).toBeNull();
    expect(screen.queryByText(/không hiện lời giải/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Giao đề" }));
    await waitFor(() => expect(api.to("POST", "/assignments")).toHaveLength(1));
    expect(api.to("POST", "/assignments")[0]!.body).toMatchObject({ mode: "practice", reveal: "after_submit" });
  });

  it("409 exam_answers_exposed: dialog by reason; cancel does nothing; confirm resends the same body with force", async () => {
    const api = setup();
    let n = 0;
    api.set("POST /assignments", () =>
      n++ < 2 ? { status: 409, json: { error: "exam_answers_exposed", reason: "guest_link" } } : { status: 201, json: { id: "a1" } },
    );
    renderRoute("/teacher/assign?exam=e1");
    await addClass();
    fireEvent.click(screen.getByRole("button", { name: "Giao đề" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(/link khách hiển thị đáp án/)).toBeInTheDocument();
    expect(screen.queryByText(/exam_answers_exposed/)).toBeNull();
    expect(within(dlg).getByRole("button", { name: "Huỷ" })).toHaveFocus();
    fireEvent.click(within(dlg).getByRole("button", { name: "Huỷ" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.to("POST", "/assignments")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Giao đề" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Vẫn tiếp tục" }));
    await waitFor(() => expect(api.to("POST", "/assignments")).toHaveLength(3));
    const calls = api.to("POST", "/assignments");
    expect(calls[1]!.body).not.toHaveProperty("force");
    expect(calls[2]!.body).toMatchObject({ ...(calls[1]!.body as object), force: true });
  });

  it("other errors keep the inline message and no dialog", async () => {
    const api = setup();
    api.set("POST /assignments", { status: 409, json: { error: "exam_not_published" } });
    renderRoute("/teacher/assign?exam=e1");
    await addClass();
    fireEvent.click(screen.getByRole("button", { name: "Giao đề" }));
    expect(await screen.findByText("Đề này chưa xuất bản nên chưa giao được.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("disables 'Sau hạn nộp' until a due date is set", async () => {
    setup();
    renderRoute("/teacher/assign?exam=e1");
    const radio = (await screen.findByLabelText(/Sau hạn nộp/)) as HTMLInputElement;
    expect(radio).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Hạn nộp"), { target: { value: "2099-12-20T22:00" } });
    expect(radio).not.toBeDisabled();
  });

  it("submits the right body and goes to the scoreboard", async () => {
    const api = setup();
    renderRoute("/teacher/assign?exam=e1");
    await addClass();
    await addStudent();
    fireEvent.change(screen.getByLabelText("Số lần làm tối đa"), { target: { value: "unlimited" } });
    fireEvent.change(screen.getByLabelText("Hạn nộp"), { target: { value: "2099-12-20T22:00" } });
    fireEvent.click(screen.getByLabelText("Trộn thứ tự câu"));
    fireEvent.click(screen.getByLabelText(/Sau hạn nộp/));
    await waitFor(() => expect((screen.getByLabelText("Thời gian (phút)") as HTMLInputElement).value).toBe("75"));
    fireEvent.click(screen.getByRole("button", { name: "Giao đề" }));
    await waitFor(() => expect(api.to("POST", "/assignments")).toHaveLength(1));
    const b = api.to("POST", "/assignments")[0]!.body as Record<string, unknown>;
    expect(b).toMatchObject({
      examId: "e1", mode: "test", durationMinutes: 75, maxAttempts: null, reveal: "after_due",
      shuffleQuestions: false, shuffleChoices: true,
      targets: { classIds: ["c1"], studentIds: ["s9"] },
      dueAt: new Date("2099-12-20T22:00").toISOString(),
    });
    expect(typeof b.opensAt).toBe("string");
    await screen.findByRole("heading", { name: "Bảng điểm" });
  });

  it("shows a Vietnamese error when the API rejects", async () => {
    const api = setup();
    api.set("POST /assignments", { status: 400, json: { error: "invalid_target" } });
    renderRoute("/teacher/assign?exam=e1");
    await addClass();
    fireEvent.click(screen.getByRole("button", { name: "Giao đề" }));
    expect(await screen.findByRole("alert")).not.toHaveTextContent("invalid_target");
  });
});
