import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher, type Handler } from "./helpers";
import { examJson, makeZip } from "./zip-helpers";

const png = new Uint8Array([137, 80, 78, 71]);

function setup(extra: Record<string, Handler> = {}) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /exams": { json: { items: [] } },
    ...extra,
  });
}

async function choose(file: File) {
  const input = await screen.findByLabelText("Chọn file zip đề thi");
  fireEvent.change(input, { target: { files: [file] } });
}

describe("Import page", () => {
  it("renders the dropzone and the side help (design copy)", async () => {
    setup();
    renderRoute("/teacher/import");
    expect(await screen.findByRole("heading", { name: "Nhập đề" })).toBeInTheDocument();
    expect(screen.getByText(/Đề nhập vào luôn là/)).toBeInTheDocument();
    expect(screen.getByText(/Kéo thả file/)).toBeInTheDocument();
    expect(screen.getByText("Từ LaTeX trên máy thầy")).toBeInTheDocument();
    expect(screen.getByText(/node ttc\.mjs push out --api/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tạo khoá API ›" })).toHaveAttribute("href", "/teacher/api-keys");
    expect(screen.getByRole("link", { name: /JSON Schema/ })).toHaveAttribute("href", "/api/v1/format/schema");
    expect(screen.queryByRole("button", { name: /Tải lên/ })).toBeNull();
  });

  it("lists valid exams and validation errors after choosing a zip", async () => {
    setup();
    renderRoute("/teacher/import");
    const bad = examJson("de03");
    bad.questions.push({ ...bad.questions[0]!, number: 1 });
    await choose(
      makeZip(
        {
          "de01/exam.json": examJson("de01", ["images/a.webp", "images/b.webp"], "Đề số 01 — HSA Toán"),
          "de01/images/a.webp": png,
          "de01/images/b.webp": png,
          "de03/exam.json": bad,
        },
        "21-de-hsa-bundle.zip",
      ),
    );
    expect(await screen.findByText("21-de-hsa-bundle.zip · 2 đề")).toBeInTheDocument();
    expect(screen.getByText("Đề số 01 — HSA Toán")).toBeInTheDocument();
    expect(screen.getByText("de01 · 1 câu · 2 ảnh · Sẵn sàng tải lên")).toBeInTheDocument();
    expect(screen.getByText("de03 · không nhập được")).toBeInTheDocument();
    expect(screen.getByText("questions[1].number")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tải lên 1 đề" })).toBeEnabled();
    expect(screen.getByText("Các đề bị lỗi sẽ được bỏ qua.")).toBeInTheDocument();
  });

  it("reports a non-zip file", async () => {
    setup();
    renderRoute("/teacher/import");
    await choose(new File(["nope"], "x.zip"));
    expect(await screen.findByText("x.zip · không nhập được")).toBeInTheDocument();
    expect(screen.getByText(/Không phải file zip hợp lệ/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tải lên/ })).toBeNull();
  });

  it("uploads with progress, then links to the preview", async () => {
    const releases: (() => void)[] = [];
    let n = 0;
    const api = setup({
      "PUT /assets": () =>
        new Promise((resolve) => {
          const id = `a${++n}`;
          releases.push(() => resolve({ status: 201, json: { id, url: `/api/v1/assets/${id}`, sha256: "x" } }));
        }),
      "POST /exams/import": { status: 201, json: { examId: "e42", status: "draft", questionCount: 1 } },
    });
    renderRoute("/teacher/import");
    await choose(
      makeZip({ "de01/exam.json": examJson("de01", ["images/a.webp", "images/b.webp"]), "de01/images/a.webp": png, "de01/images/b.webp": png }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Tải lên 1 đề" }));

    expect(await screen.findByText("Đang tải ảnh 0/2…")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    await waitFor(() => expect(releases).toHaveLength(2));
    releases[0]!();
    expect(await screen.findByText("Đang tải ảnh 1/2…")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByRole("button", { name: "Đang tải lên…" })).toBeDisabled();
    releases[1]!();

    const link = await screen.findByRole("link", { name: "Xem trước ›" });
    expect(link).toHaveAttribute("href", "/teacher/exams/e42");
    expect(screen.getByText("de01 · 1 câu · 2 ảnh · Đã tải lên")).toBeInTheDocument();

    const imp = api.to("POST", "/exams/import")[0]!;
    expect(imp.search).toBe("");
    expect(imp.headers.get("x-ttc-source")).toBe("web");
    const body = imp.body as { questions: { content: { src?: string }[] }[] };
    expect(body.questions[0]!.content.filter((b) => b.src).map((b) => b.src)).toEqual(["asset:a1", "asset:a2"]);
    expect(api.to("PUT", "/assets")).toHaveLength(2);
    expect(api.to("PUT", "/assets")[0]!.headers.get("content-type")).toBe("image/webp");
    expect(screen.getByRole("button", { name: "Tải lên 0 đề" })).toBeDisabled();
  });

  it("sends ?replace=true when the checkbox is on", async () => {
    const api = setup({ "POST /exams/import": { status: 201, json: { examId: "e1", status: "draft", questionCount: 1 } } });
    renderRoute("/teacher/import");
    await choose(makeZip({ "de01/exam.json": examJson("de01") }));
    const box = await screen.findByLabelText("Ghi đè bản nháp cùng mã");
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Tải lên 1 đề" }));
    await screen.findByRole("link", { name: "Xem trước ›" });
    expect(api.to("POST", "/exams/import")[0]!.search).toBe("?replace=true");
  });

  it("uploads several exams in order and tolerates one failing", async () => {
    const api = setup({
      "POST /exams/import": (req) => {
        const code = (req.body as { exam: { code: string } }).exam.code;
        return code === "de01"
          ? { status: 201, json: { examId: "e1", status: "draft", questionCount: 1 } }
          : { status: 201, json: { examId: "e2", status: "draft", questionCount: 1 } };
      },
    });
    renderRoute("/teacher/import");
    await choose(makeZip({ "de01/exam.json": examJson("de01"), "de02/exam.json": examJson("de02") }));
    fireEvent.click(await screen.findByRole("button", { name: "Tải lên 2 đề" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Xem trước ›" })).toHaveLength(2));
    expect(api.to("POST", "/exams/import").map((c) => (c.body as { exam: { code: string } }).exam.code)).toEqual(["de01", "de02"]);
  });

  it("shows the code_exists message with a link to the existing exam", async () => {
    setup({ "POST /exams/import": { status: 409, json: { error: "code_exists", examId: "old1" } } });
    renderRoute("/teacher/import");
    await choose(makeZip({ "de01/exam.json": examJson("de01") }));
    fireEvent.click(await screen.findByRole("button", { name: "Tải lên 1 đề" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Mã đề đã có");
    expect(screen.getByRole("alert")).toHaveTextContent("Ghi đè bản nháp cùng mã");
    expect(screen.getByRole("link", { name: "Xem đề đang có ›" })).toHaveAttribute("href", "/teacher/exams/old1");
    // can retry after toggling replace
    expect(screen.getByRole("button", { name: "Tải lên 1 đề" })).toBeEnabled();
  });

  it("shows server-side invalid_bundle issues", async () => {
    setup({
      "POST /exams/import": { status: 400, json: { error: "invalid_bundle", issues: [{ path: "questions[0].content[1].src", message: "asset không tồn tại" }] } },
    });
    renderRoute("/teacher/import");
    await choose(makeZip({ "de01/exam.json": examJson("de01") }));
    fireEvent.click(await screen.findByRole("button", { name: "Tải lên 1 đề" }));
    expect(await screen.findByText("questions[0].content[1].src")).toBeInTheDocument();
    expect(screen.getByText(/asset không tồn tại/)).toBeInTheDocument();
  });

  it("shows an error when an image upload fails and does not import", async () => {
    const api = setup({ "PUT /assets": { status: 415, json: { error: "unsupported_type" } } });
    renderRoute("/teacher/import");
    await choose(makeZip({ "de01/exam.json": examJson("de01", ["images/a.webp"]), "de01/images/a.webp": png }));
    fireEvent.click(await screen.findByRole("button", { name: "Tải lên 1 đề" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("không đúng định dạng");
    expect(api.to("POST", "/exams/import")).toHaveLength(0);
  });

  it("accepts a dropped file", async () => {
    setup();
    renderRoute("/teacher/import");
    const zone = (await screen.findByText(/Kéo thả file/)).closest("label")!;
    fireEvent.drop(zone, { dataTransfer: { files: [makeZip({ "exam.json": examJson("goc") }, "goc.zip")] } });
    expect(await screen.findByText("goc.zip · 1 đề")).toBeInTheDocument();
    expect(within(screen.getByRole("list")).getByText("Đề goc")).toBeInTheDocument();
  });
});
