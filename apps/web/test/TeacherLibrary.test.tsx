import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogNode } from "@ttc/core";
import { mockApi, renderRoute, teacher } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const nodes: CatalogNode[] = [
  { id: "n1", parentId: null, track: "toan10", title: "Ôn tập", sortOrder: 1, itemCount: 0, openClassIds: [] },
  { id: "n2", parentId: "n1", track: "toan10", title: "Chương 4. Vectơ", sortOrder: 1, itemCount: 2, openClassIds: ["c1"] },
  { id: "n9", parentId: null, track: "toan12", title: "Chương 1. Ứng dụng đạo hàm", sortOrder: 1, itemCount: 0, openClassIds: [] },
];
const docItem = { id: "i1", nodeId: "n2", kind: "document", examId: null, documentId: "d1", title: "Lý thuyết: khái niệm mở đầu (PDF)", purpose: null, category: "Sách lý thuyết", badge: "LÝ THUYẾT", sortOrder: 1 };
const base = {
  "GET /auth/me": { json: { user: teacher } },
  "GET /catalog": { json: nodes },
  "GET /catalog/nodes/n2/items": { json: [docItem] },
  "GET /catalog/nodes/n2/classes": { json: [{ classId: "c1", name: "10A1", grade: "10", opened: true }, { classId: "c2", name: "10A2", grade: "10", opened: false }] },
};

it("shows the menu entry, tracks and the tree of the selected track", async () => {
  mockApi({ ...base });
  renderRoute("/teacher/library");
  expect(await screen.findByRole("heading", { name: "Thư viện theo khối" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Thư viện theo khối" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("button", { name: "Toán 10" })).toHaveAttribute("aria-pressed", "true");
  expect(await screen.findByText("Ôn tập")).toBeInTheDocument();
  expect(screen.queryByText("Chương 1. Ứng dụng đạo hàm")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Toán 12" }));
  expect(screen.getByText("Chương 1. Ứng dụng đạo hàm")).toBeInTheDocument();
});

describe("selected node", () => {
  it("shows breadcrumb, items and class toggles; toggling opens the node for a class", async () => {
    const api = mockApi({ ...base, "PUT /catalog/nodes/n2/classes/c2": { status: 204 }, "DELETE /catalog/nodes/n2/classes/c1": { status: 204 } });
    renderRoute("/teacher/library");
    fireEvent.click(await screen.findByRole("button", { name: "Chương 4. Vectơ" }));
    expect(await screen.findByRole("navigation", { name: "Đường dẫn" })).toHaveTextContent("Toán 10 › Ôn tập › Chương 4. Vectơ");
    expect(await screen.findByText("LÝ THUYẾT")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Quyền lớp" }));
    expect(await screen.findByRole("checkbox", { name: "10A1 · Khối 10" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "10A2 · Khối 10" }));
    await waitFor(() => expect(api.to("PUT", "/catalog/nodes/n2/classes/c2")).toHaveLength(1));
    fireEvent.click(screen.getByRole("checkbox", { name: "10A1 · Khối 10" }));
    await waitFor(() => expect(api.to("DELETE", "/catalog/nodes/n2/classes/c1")).toHaveLength(1));
  });

  it("adds a child node and reports duplicate titles", async () => {
    const api = mockApi({ ...base, "POST /catalog/nodes": { status: 409, json: { error: "node_title_exists" } } });
    renderRoute("/teacher/library");
    fireEvent.click(await screen.findByRole("button", { name: "Chương 4. Vectơ" }));
    fireEvent.click(screen.getByRole("tab", { name: "Danh mục" }));
    fireEvent.click(await screen.findByRole("button", { name: "+ Thêm mục con" }));
    fireEvent.change(screen.getByLabelText("Tên mục"), { target: { value: "Bài 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Đã có mục cùng tên ở đây.");
    expect(api.to("POST", "/catalog/nodes")[0]!.body).toEqual({ parentId: "n2", title: "Bài 1" });
  });

  it("places a published exam as practice from the dialog", async () => {
    const api = mockApi({
      ...base,
      "GET /exams": { json: { items: [{ id: "e1", code: "e1", title: "Luyện nhanh: phương, hướng", status: "published", source: "web", questionCount: 12 }, { id: "e2", code: "e2", title: "Đề nháp", status: "draft", source: "web", questionCount: 3 }] } },
      "GET /documents": { json: { items: [], usedBytes: 0, quotaBytes: 1 } },
      "POST /catalog/items": { status: 201, json: { ...docItem, id: "i2", kind: "exam" } },
    });
    renderRoute("/teacher/library");
    fireEvent.click(await screen.findByRole("button", { name: "Chương 4. Vectơ" }));
    fireEvent.click(await screen.findByRole("button", { name: "+ Xếp đề hoặc tài liệu" }));
    const dialog = await screen.findByRole("dialog", { name: "Xếp đề hoặc tài liệu" });
    expect(await within(dialog).findByText("Luyện nhanh: phương, hướng")).toBeInTheDocument();
    expect(within(dialog).queryByText("Đề nháp")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Xếp đề Luyện nhanh: phương, hướng" }));
    await waitFor(() => expect(api.to("POST", "/catalog/items")).toHaveLength(1));
    expect(api.to("POST", "/catalog/items")[0]!.body).toEqual({ nodeId: "n2", examId: "e1", purpose: "practice" });
  });

  it("retries with force after the exposed-answers warning", async () => {
    let n = 0;
    const api = mockApi({
      ...base,
      "GET /exams": { json: { items: [{ id: "e1", code: "e1", title: "Đề một", status: "published", source: "web", questionCount: 1 }] } },
      "GET /documents": { json: { items: [], usedBytes: 0, quotaBytes: 1 } },
      "POST /catalog/items": () => (n++ === 0 ? { status: 409, json: { error: "exam_answers_exposed", reason: "test" } } : { status: 201, json: docItem }),
    });
    renderRoute("/teacher/library");
    fireEvent.click(await screen.findByRole("button", { name: "Chương 4. Vectơ" }));
    fireEvent.click(await screen.findByRole("button", { name: "+ Xếp đề hoặc tài liệu" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xếp đề Đề một" }));
    fireEvent.click(await screen.findByRole("button", { name: "Vẫn tiếp tục" }));
    await waitFor(() => expect(api.to("POST", "/catalog/items")).toHaveLength(2));
    expect(api.to("POST", "/catalog/items")[1]!.body).toMatchObject({ force: true });
  });

  it("removes an item after confirmation", async () => {
    const api = mockApi({ ...base, "DELETE /catalog/items/i1": { status: 204 } });
    renderRoute("/teacher/library");
    fireEvent.click(await screen.findByRole("button", { name: "Chương 4. Vectơ" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Gỡ / }));
    expect(api.to("DELETE", "/catalog/items/i1")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận gỡ" }));
    await waitFor(() => expect(api.to("DELETE", "/catalog/items/i1")).toHaveLength(1));
  });
});
