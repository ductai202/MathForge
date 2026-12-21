import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const t = (text: string) => [{ type: "text", text }];
const detail = (status: string, catalogPath: string[] | null = null) => ({
  exam: { id: "e1", code: "de-01", title: "Đẳng thức vectơ", status, source: "web", durationMinutes: 15, tags: [], createdAt: "2026-12-16T02:12:00Z", publishedAt: null, catalogPath },
  groups: [],
  questions: [{ type: "short_answer", number: 1, content: t("x"), answer: "1" }],
});
const nodes = [
  { id: "n1", parentId: null, track: "toan10", title: "Ôn tập", sortOrder: 1, itemCount: 0, openClassIds: [] },
  { id: "n2", parentId: "n1", track: "toan10", title: "Chương 4. Vectơ", sortOrder: 1, itemCount: 0, openClassIds: [] },
];

describe("PlaceInCatalog on exam preview", () => {
  it("draft with a new suggested path: publishes, then places by path", async () => {
    const path = ["Toán 10", "Ôn tập", "Chương 5. Số đặc trưng"];
    const api = mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /exams/e1": { json: detail("draft", path) },
      "GET /exams": { json: { items: [] } },
      "GET /catalog": { json: nodes },
      "POST /exams/e1/publish": { json: { status: "published" } },
      "POST /catalog/items": { status: 201, json: {} },
    });
    renderRoute("/teacher/exams/e1");
    expect(await screen.findByRole("heading", { name: "Xếp vào mục" })).toBeInTheDocument();
    const mucOption = await screen.findByRole("option", { name: "Tạo mới: Ôn tập › Chương 5. Số đặc trưng" });
    expect((mucOption as HTMLOptionElement).selected).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Xuất bản và xếp vào mục" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Đã xếp vào Toán 10 › Ôn tập › Chương 5. Số đặc trưng.");
    const order = api.calls.filter((c) => c.method === "POST").map((c) => c.path);
    expect(order).toEqual(["/exams/e1/publish", "/catalog/items"]);
    expect(api.to("POST", "/catalog/items")[0]!.body).toEqual({ path: { track: "toan10", titles: ["Ôn tập", "Chương 5. Số đặc trưng"] }, examId: "e1", purpose: "practice" });
  });

  it("existing suggested node is preselected; selftest purpose is sent", async () => {
    const api = mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /exams/e1": { json: detail("published", ["Toán 10", "Ôn tập", "Chương 4. Vectơ"]) },
      "GET /exams": { json: { items: [] } },
      "GET /catalog": { json: nodes },
      "POST /catalog/items": { status: 201, json: {} },
    });
    renderRoute("/teacher/exams/e1");
    fireEvent.change(await screen.findByLabelText("Dùng làm"), { target: { value: "selftest" } });
    await waitFor(() => expect(((screen.getByLabelText("Mục") as HTMLSelectElement).value)).toBe("n2"));
    fireEvent.click(screen.getByRole("button", { name: "Xếp vào mục" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Đã xếp vào Toán 10 › Ôn tập › Chương 4. Vectơ.");
    expect(api.to("POST", "/catalog/items")[0]!.body).toEqual({ nodeId: "n2", examId: "e1", purpose: "selftest" });
  });

  it("reports an exam that is already in the node", async () => {
    mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /exams/e1": { json: detail("published") },
      "GET /exams": { json: { items: [] } },
      "GET /catalog": { json: nodes },
      "POST /catalog/items": { status: 409, json: { error: "already_placed" } },
    });
    renderRoute("/teacher/exams/e1");
    await waitFor(() => expect((screen.getByLabelText("Mục") as HTMLSelectElement).value).toBe("n1"));
    fireEvent.click(screen.getByRole("button", { name: "Xếp vào mục" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Đề đã có trong mục này.");
  });
});

describe("PlaceInCatalog on documents", () => {
  it("has no purpose select and sends only the node and document", async () => {
    const api = mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /documents": { json: { items: [{ id: "d1", title: "Tóm tắt vectơ", category: "Sách tóm tắt", kind: "pdf", bytes: 1000, pageCount: 2, videoUrl: null, videoMinutes: null, visibility: "students", classId: null, className: null, downloads: 0, createdAt: "2026-12-14T03:00:00Z", updatedAt: "2026-12-14T03:00:00Z" }], usedBytes: 0, quotaBytes: 1 } },
      "GET /classes": { json: [] },
      "GET /catalog": { json: nodes },
      "POST /catalog/items": { status: 201, json: {} },
    });
    renderRoute("/teacher/docs");
    fireEvent.click(await screen.findByRole("button", { name: "Xếp Tóm tắt vectơ vào mục" }));
    expect(await screen.findByRole("dialog", { name: "Xếp tài liệu vào mục" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Dùng làm")).toBeNull();
    await waitFor(() => expect((screen.getByLabelText("Mục") as HTMLSelectElement).value).toBe("n1"));
    fireEvent.click(screen.getByRole("button", { name: "Xếp vào mục" }));
    await waitFor(() => expect(api.to("POST", "/catalog/items")).toHaveLength(1));
    expect(api.to("POST", "/catalog/items")[0]!.body).toEqual({ nodeId: "n1", documentId: "d1" });
  });
});
