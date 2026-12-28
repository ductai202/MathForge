import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClassSummary, TeacherDocument, TeacherDocumentList } from "@ttc/core";
import { mockApi, renderRoute, teacher, type Handler } from "./helpers";

const doc = (o: Partial<TeacherDocument> = {}): TeacherDocument => ({
  id: "d1", title: "Tổng hợp công thức mũ – logarit", category: "Sách tóm tắt", kind: "pdf", bytes: 1_258_291, pageCount: 8,
  videoUrl: null, videoMinutes: null, visibility: "class", classes: [{ id: "c1", name: "HSA K25" }], downloads: 31,
  createdAt: "2026-12-14T03:00:00Z", updatedAt: "2026-12-14T03:00:00Z", ...o,
});
const list = (items: TeacherDocument[]): TeacherDocumentList => ({ items, usedBytes: 327_155_712, quotaBytes: 10 * 1024 ** 3 });
const cls = { id: "c1", name: "HSA K25", code: "HSA-K25", grade: "hsa", selfRegister: true, archivedAt: null, studentCount: 3, pendingCount: 0, openAssignments: 0, avg10: null } as ClassSummary;
const cls2 = { id: "c2", name: "12A1", code: "12A1", grade: "12", selfRegister: true, archivedAt: null, studentCount: 2, pendingCount: 0, openAssignments: 0, avg10: null } as ClassSummary;

const items = [
  doc(),
  doc({ id: "d2", title: "Bài giảng: Thể tích khối chóp", kind: "video", bytes: null, pageCount: null, videoUrl: "https://youtu.be/abc", videoMinutes: 32, visibility: "public", classes: [], downloads: 0, category: "Sách lý thuyết" }),
];

function setup(extra: Record<string, Handler> = {}) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /documents": { json: list(items) },
    "GET /classes": { json: [cls, cls2] },
    ...extra,
  });
}

const pdfFile = (name = "Chuyên đề hàm số.pdf") => new File(["%PDF-1.4 /Type /Page /Type /Page"], name, { type: "application/pdf" });
const pick = (f: File) => fireEvent.change(screen.getByLabelText("Chọn file PDF"), { target: { files: [f] } });

afterEach(() => vi.unstubAllGlobals());

describe("Teacher Documents", () => {
  it("lists documents with usage, sub lines and download counts", async () => {
    setup();
    renderRoute("/teacher/docs");
    expect(await screen.findByText(/đã dùng 312 MB \/ 10 GB/)).toBeInTheDocument();
    expect(screen.getByText("PDF · 1,2 MB · 14/12")).toBeInTheDocument();
    expect(screen.getByText("YouTube · 32 phút · 14/12")).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    const video = rows.find((r) => r.textContent?.includes("Thể tích khối chóp"))!;
    expect(within(video).getByText("Công khai (cả khách)")).toBeInTheDocument();
    expect(within(video).getAllByRole("cell")[2]).toHaveTextContent("—");
    const pdf = rows.find((r) => r.textContent?.includes("công thức mũ"))!;
    expect(within(pdf).getByText("Lớp HSA K25")).toBeInTheDocument();
    expect(within(pdf).getByText("31")).toBeInTheDocument();
  });

  it("uploads a picked PDF with metadata in the query and the file as body", async () => {
    const api = setup({ "POST /documents/pdf": { status: 201, json: doc({ id: "d9" }) } });
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    const f = pdfFile();
    pick(f);
    const dialog = await screen.findByRole("dialog", { name: "Đăng tài liệu PDF" });
    expect(within(dialog).getByLabelText("Tên tài liệu")).toHaveValue("Chuyên đề hàm số");
    fireEvent.change(within(dialog).getByLabelText("Nhóm"), { target: { value: "Sách tóm tắt" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(api.to("POST", "/documents/pdf")).toHaveLength(1));
    const req = api.to("POST", "/documents/pdf")[0]!;
    expect(req.search).toBe(
      `?title=${encodeURIComponent("Chuyên đề hàm số")}&category=${encodeURIComponent("Sách tóm tắt")}&visibility=class&classIds=c1&pageCount=2`,
    );
    expect(req.body).toBe(f);
    expect(req.headers.get("Content-Type")).toBe("application/pdf");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("rejects a non-PDF file locally without calling the API", async () => {
    const api = setup();
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    pick(new File(["\x89PNG"], "anh.png", { type: "image/png" }));
    expect(await screen.findByText("Chỉ nhận file PDF")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("rejects an oversized file locally", async () => {
    setup();
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    const big = pdfFile("lon.pdf");
    Object.defineProperty(big, "size", { value: 52_428_801 });
    pick(big);
    expect(await screen.findByText("File lớn hơn 50 MB")).toBeInTheDocument();
  });

  it.each([
    [507, "storage_full", "Kho lưu trữ sắp đầy (giới hạn 9 GB)"],
    [415, "not_pdf", "File không phải PDF"],
    [413, "too_large", "File lớn hơn 50 MB"],
  ])("maps upload error %i %s to Vietnamese", async (status, code, text) => {
    setup({ "POST /documents/pdf": { status, json: { error: code } } });
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    pick(pdfFile());
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Lưu" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(alert).not.toHaveTextContent(code);
  });

  it("adds a YouTube link via POST /documents/video", async () => {
    const api = setup({ "POST /documents/video": { status: 201, json: items[1] } });
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    fireEvent.click(screen.getByRole("button", { name: "+ Link video" }));
    const dialog = await screen.findByRole("dialog", { name: "Thêm link video" });
    fireEvent.change(within(dialog).getByLabelText("Tên tài liệu"), { target: { value: "Bài giảng mới" } });
    fireEvent.change(within(dialog).getByLabelText("Link YouTube"), { target: { value: "https://youtu.be/xyz" } });
    fireEvent.change(within(dialog).getByLabelText(/Thời lượng/), { target: { value: "32" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(api.to("POST", "/documents/video")).toHaveLength(1));
    expect(api.to("POST", "/documents/video")[0]!.body).toEqual({
      title: "Bài giảng mới", category: "Sách lý thuyết", visibility: "class", classIds: ["c1"], videoUrl: "https://youtu.be/xyz", videoMinutes: 32,
    });
  });

  it("blocks saving a video with an invalid link", async () => {
    setup();
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    fireEvent.click(screen.getByRole("button", { name: "+ Link video" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Tên tài liệu"), { target: { value: "x" } });
    fireEvent.change(within(dialog).getByLabelText("Link YouTube"), { target: { value: "khong phai link" } });
    expect(within(dialog).getByRole("button", { name: "Lưu" })).toBeDisabled();
  });

  it("deletes only after confirming", async () => {
    const api = setup({ "DELETE /documents/d1": { status: 204 } });
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: /^Xoá Tổng hợp/ }));
    expect(screen.getByText("Xoá tài liệu “Tổng hợp công thức mũ – logarit”? Học sinh sẽ không tải được nữa.")).toBeInTheDocument();
    expect(api.to("DELETE", "/documents/d1")).toHaveLength(0);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Xoá" }));
    await waitFor(() => expect(api.to("DELETE", "/documents/d1")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("cancelling the confirm does not delete", async () => {
    const api = setup();
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: /^Xoá Tổng hợp/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.to("DELETE", "/documents/d1")).toHaveLength(0);
  });

  it("edits a PDF with PATCH and can replace the file", async () => {
    const api = setup({
      "PATCH /documents/d1": { json: doc({ title: "Tên mới" }) },
      "PUT /documents/d1/file": { json: doc() },
    });
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: /^Sửa Tổng hợp/ }));
    const dialog = await screen.findByRole("dialog", { name: "Sửa tài liệu" });
    fireEvent.change(within(dialog).getByLabelText("Tên tài liệu"), { target: { value: "Tên mới" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(api.to("PATCH", "/documents/d1")).toHaveLength(1));
    expect(api.to("PATCH", "/documents/d1")[0]!.body).toMatchObject({ title: "Tên mới", visibility: "class", classIds: ["c1"] });

    fireEvent.click(await screen.findByRole("button", { name: /^Sửa Tổng hợp/ }));
    const d2 = await screen.findByRole("dialog", { name: "Sửa tài liệu" });
    expect(within(d2).getByRole("button", { name: "Thay file PDF" })).toBeInTheDocument();
    fireEvent.change(within(d2).getByLabelText("Chọn file PDF thay thế"), { target: { files: [pdfFile("moi.pdf")] } });
    await waitFor(() => expect(api.to("PUT", "/documents/d1/file")).toHaveLength(1));
    expect(api.to("PUT", "/documents/d1/file")[0]!.search).toBe("?pageCount=2");
  });

  it("filters by class from ?class= and shows a removable chip", async () => {
    const api = setup();
    renderRoute("/teacher/docs?class=c1");
    expect(await screen.findByText("Lớp HSA K25", { selector: "span" })).toBeInTheDocument();
    await waitFor(() => expect(api.to("GET", "/documents")[0]!.search).toBe("?classId=c1"));
    fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc lớp" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Bỏ lọc lớp" })).toBeNull());
    await waitFor(() => expect(api.to("GET", "/documents").some((c) => c.search === "")).toBe(true));
  });

  it("shows an empty state", async () => {
    setup({ "GET /documents": { json: list([]) } });
    renderRoute("/teacher/docs");
    expect(await screen.findByText("Chưa có tài liệu nào.")).toBeInTheDocument();
  });

  it("sidebar links to /teacher/docs and marks it active", async () => {
    setup();
    renderRoute("/teacher/docs");
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    const link = within(nav).getByRole("link", { name: "Tài liệu" });
    expect(link).toHaveAttribute("href", "/teacher/docs");
    expect(link).toHaveAttribute("aria-current", "page");
  });

  it("shows a Vietnamese message when the network fails", async () => {
    const api = setup();
    api.set("POST /documents/pdf", () => {
      throw new TypeError("Failed to fetch");
    });
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    pick(pdfFile());
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Lưu" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Không kết nối được mạng");
    expect(alert).not.toHaveTextContent("Failed to fetch");
  });

  it.each([
    ["http://youtu.be/abc", true],
    ["https://vimeo.com/123", true],
    ["https://user:pw@youtu.be/abc", true],
    ["https://youtu.be/abc", false],
    ["https://www.youtube.com/watch?v=abc", false],
  ])("video link %s: hint shown=%s", async (url, hint) => {
    setup();
    renderRoute("/teacher/docs");
    await screen.findByText("PDF · 1,2 MB · 14/12");
    fireEvent.click(screen.getByRole("button", { name: "+ Link video" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Tên tài liệu"), { target: { value: "x" } });
    fireEvent.change(within(dialog).getByLabelText("Link YouTube"), { target: { value: url } });
    expect(!!within(dialog).queryByText("Chỉ nhận link YouTube (https)")).toBe(hint);
    expect(within(dialog).getByRole("button", { name: "Lưu" }).hasAttribute("disabled")).toBe(hint);
  });

  it("dialogs: Escape closes, Tab is trapped, focus returns to the opener", async () => {
    setup();
    renderRoute("/teacher/docs");
    const opener = await screen.findByRole("button", { name: /^Xoá Tổng hợp/ });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "Xác nhận xoá tài liệu" });
    const cancel = within(dialog).getByRole("button", { name: "Huỷ" });
    const del = within(dialog).getByRole("button", { name: "Xoá" });
    expect(cancel).toHaveFocus();
    del.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(del).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(opener).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "+ Link video" }));
    const d2 = await screen.findByRole("dialog", { name: "Thêm link video" });
    const items = d2.querySelectorAll<HTMLElement>("button, input, select");
    expect(items[0]).toHaveFocus();
    items[items.length - 1]!.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shares one PDF with two classes", async () => {
    const api = setup({ "PATCH /documents/d1": { json: doc({ classes: [{ id: "c1", name: "HSA K25" }, { id: "c2", name: "12A1" }] }) } });
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: /^Sửa Tổng hợp/ }));
    const dialog = await screen.findByRole("dialog", { name: "Sửa tài liệu" });
    expect(within(dialog).getByRole("radio", { name: "Theo lớp" })).toBeChecked();
    expect(within(dialog).getByRole("checkbox", { name: /Lớp HSA K25/ })).toBeChecked();
    expect(within(dialog).getByText("Lớp ôn HSA")).toBeInTheDocument();
    expect(within(dialog).getByText("Khối 12")).toBeInTheDocument();
    expect(within(dialog).getByText("Muốn hiện trong cây thư viện thì xếp tài liệu vào mục rồi mở mục cho lớp.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Lớp 12A1/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(api.to("PATCH", "/documents/d1")).toHaveLength(1));
    expect(api.to("PATCH", "/documents/d1")[0]!.body).toMatchObject({ visibility: "class", classIds: ["c1", "c2"] });
  });

  it("cannot save with no class ticked", async () => {
    setup();
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: /^Sửa Tổng hợp/ }));
    const dialog = await screen.findByRole("dialog", { name: "Sửa tài liệu" });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Lớp HSA K25/ }));
    expect(within(dialog).getByText("Chọn ít nhất một lớp")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Lưu" })).toBeDisabled();
  });

  it("Mọi học sinh sends no classes", async () => {
    const api = setup({ "PATCH /documents/d1": { json: doc({ visibility: "students", classes: [] }) } });
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: /^Sửa Tổng hợp/ }));
    const dialog = await screen.findByRole("dialog", { name: "Sửa tài liệu" });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Mọi học sinh" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(api.to("PATCH", "/documents/d1")).toHaveLength(1));
    const body = api.to("PATCH", "/documents/d1")[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({ visibility: "students" });
    expect(body).not.toHaveProperty("classIds");
  });

  it("lists the classes in the table, shortened after two", async () => {
    setup({
      "GET /documents": {
        json: list([
          doc({
            id: "d3",
            title: "Tài liệu nhiều lớp",
            classes: [
              { id: "c1", name: "HSA K25" },
              { id: "c2", name: "12A1" },
              { id: "c3", name: "11A2" },
            ],
          }),
        ]),
      },
    });
    renderRoute("/teacher/docs");
    expect(await screen.findByText("Lớp HSA K25, Lớp 12A1 và 1 lớp khác")).toBeInTheDocument();
  });

  it("keeps an archived class that is already attached", async () => {
    const archivedDoc = doc({ id: "d4", title: "Tài liệu lớp cũ", classes: [{ id: "c9", name: "10A9 cũ" }] });
    const api = setup({
      "GET /documents": { json: list([archivedDoc]) },
      "PATCH /documents/d4": { json: archivedDoc },
    });
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: /^Sửa Tài liệu lớp cũ/ }));
    const dialog = await screen.findByRole("dialog", { name: "Sửa tài liệu" });
    const cb = within(dialog).getByRole("checkbox", { name: /Lớp 10A9 cũ/ });
    expect(cb).toBeChecked();
    expect(within(dialog).getByText("Chưa chọn khối")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu" }));
    await waitFor(() => expect(api.to("PATCH", "/documents/d4")).toHaveLength(1));
    expect(api.to("PATCH", "/documents/d4")[0]!.body).toMatchObject({ visibility: "class", classIds: ["c9"] });
  });
});
