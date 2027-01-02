import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

const items = [
  { id: "e1", code: "ai-de21", title: "Đề số 21 — HSA Toán (AI)", status: "draft", source: "api", questionCount: 50, flaggedCount: 3, createdAt: "2026-12-16T02:12:00Z", publishedAt: null },
  { id: "e2", code: "hsa21-de01", title: "Đề số 01 — HSA Toán", status: "published", source: "cli", questionCount: 50, flaggedCount: 0, createdAt: "2026-12-15T02:00:00Z", publishedAt: "2026-12-15T03:00:00Z" },
  { id: "e3", code: "hsa21-demh", title: "Đề minh họa — HSA Toán", status: "published", source: "web", questionCount: 1000, flaggedCount: 0, createdAt: "2026-12-14T02:00:00Z", publishedAt: "2026-12-14T03:00:00Z" },
];

function setup(list: unknown[] = items) {
  return mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /exams": { json: { items: list } } });
}

describe("Exams page", () => {
  it("renders the exam table per design", async () => {
    setup();
    renderRoute("/teacher/exams");
    expect(await screen.findByRole("heading", { name: "Đề thi" })).toBeInTheDocument();
    expect(await screen.findByText("3 đề · 1.100 câu hỏi")).toBeInTheDocument();
    const table = screen.getByRole("table");
    for (const h of ["Tên đề", "Mã", "Số câu", "Cần kiểm tra", "Nguồn", "Trạng thái", "Ngày tạo"]) {
      expect(within(table).getByRole("columnheader", { name: h })).toHaveAttribute("scope", "col");
    }
    const row = within(table).getByRole("rowheader", { name: "Đề số 21 — HSA Toán (AI)" }).closest("tr")!;
    expect(within(row).getByRole("link", { name: "Đề số 21 — HSA Toán (AI)" })).toHaveAttribute("href", "/teacher/exams/e1");
    expect(within(row).getByText("ai-de21")).toBeInTheDocument();
    expect(within(row).getByText("50")).toBeInTheDocument();
    expect(within(row).getByText("3 câu")).toBeInTheDocument();
    expect(within(row).getByText("API")).toBeInTheDocument();
    expect(within(row).getByText("Nháp")).toBeInTheDocument();
    expect(within(row).getByText("16/12/2026")).toBeInTheDocument();
    const row2 = within(table).getByRole("rowheader", { name: "Đề số 01 — HSA Toán" }).closest("tr")!;
    expect(within(row2).getByText("—")).toBeInTheDocument();
    expect(within(row2).getByText("Đã xuất bản")).toBeInTheDocument();
    expect(within(row2).getByText("CLI")).toBeInTheDocument();
  });

  it("links to the import page", async () => {
    setup();
    renderRoute("/teacher/exams");
    await screen.findByRole("table");
    const links = screen.getAllByRole("link", { name: /Nhập đề/ });
    expect(links.some((l) => l.getAttribute("href") === "/teacher/import")).toBe(true);
  });

  it("shows counts on the status filter tabs and filters rows", async () => {
    setup();
    renderRoute("/teacher/exams");
    await screen.findByRole("table");
    expect(screen.getByRole("button", { name: "Tất cả · 3" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Nháp · 1" }));
    expect(screen.getByRole("button", { name: "Nháp · 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("row")).toHaveLength(2); // header + 1
    expect(within(screen.getByRole("table")).getByText("Đề số 21 — HSA Toán (AI)")).toBeInTheDocument();
    expect(screen.queryByText("Đề số 01 — HSA Toán")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Đã xuất bản · 2" }));
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.queryByText("Đề số 21 — HSA Toán (AI)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tất cả · 3" }));
    expect(screen.getAllByRole("row")).toHaveLength(4);
  });

  it("searches by title or code", async () => {
    setup();
    renderRoute("/teacher/exams");
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Tìm đề"), { target: { value: "DEMH" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(within(screen.getByRole("table")).getByText("Đề minh họa — HSA Toán")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Tìm đề"), { target: { value: "de số 01" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Tìm đề"), { target: { value: "de so 01" } }); // không dấu
    expect(screen.getAllByRole("row")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Tìm đề"), { target: { value: "zzz" } });
    expect(screen.getByText("Không có đề nào khớp.")).toBeInTheDocument();
  });

  it("shows an empty state when there are no exams", async () => {
    setup([]);
    renderRoute("/teacher/exams");
    expect(await screen.findByText(/Chưa có đề nào/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows an error when the list fails", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /exams": { status: 500, text: "x" } });
    renderRoute("/teacher/exams");
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tải được danh sách đề");
  });
});

describe("Exams page: Giao đề", () => {
  it("published exams link to the assign page, drafts do not", async () => {
    setup();
    renderRoute("/teacher/exams");
    const table = await screen.findByRole("table");
    const pub = within(table).getByRole("rowheader", { name: "Đề số 01 — HSA Toán" }).closest("tr")!;
    expect(within(pub).getByRole("link", { name: "Giao đề" })).toHaveAttribute("href", "/teacher/assign?exam=e2");
    const draft = within(table).getByRole("rowheader", { name: "Đề số 21 — HSA Toán (AI)" }).closest("tr")!;
    expect(within(draft).queryByRole("link", { name: "Giao đề" })).toBeNull();
  });
});
