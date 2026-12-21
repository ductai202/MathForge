import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudentDocument } from "@ttc/core";
import { mockApi, renderRoute, student } from "./helpers";

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const doc = (o: Partial<StudentDocument>): StudentDocument => ({
  id: "d1", title: "Tổng hợp công thức mũ – lôgarit", category: "Sách tóm tắt", kind: "pdf", bytes: 1_258_291, pageCount: 8,
  videoUrl: null, videoMinutes: null, audience: "Lớp HSA K25", fileUrl: "/api/v1/documents/d1/file", createdAt: ago(2), ...o,
});
const docs = [
  doc({}),
  doc({ id: "d2", title: "Bài giảng: Thể tích khối chóp", category: "Sách lý thuyết", kind: "video", bytes: null, pageCount: null,
    videoUrl: "https://youtu.be/abc", videoMinutes: 32, audience: "Công khai", fileUrl: null, createdAt: ago(20) }),
];

function setup(data: StudentDocument[] = docs) {
  return mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/documents": { json: data } });
}
afterEach(() => vi.unstubAllGlobals());

describe("Student Documents", () => {
  it("splits into MỚI TUẦN NÀY and TRƯỚC ĐÓ", async () => {
    setup();
    renderRoute("/docs");
    const fresh = await screen.findByText("MỚI TUẦN NÀY");
    const older = screen.getByText("TRƯỚC ĐÓ");
    const t1 = screen.getByText("Tổng hợp công thức mũ – lôgarit");
    const t2 = screen.getByText("Bài giảng: Thể tích khối chóp");
    expect(fresh.compareDocumentPosition(t1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(t1.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(older.compareDocumentPosition(t2) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("8 trang · 1,2 MB · Lớp HSA K25")).toBeInTheDocument();
    expect(screen.getByText("YouTube · 32 phút · Công khai")).toBeInTheDocument();
  });

  it("hides an empty section", async () => {
    setup([docs[1]!]);
    renderRoute("/docs");
    await screen.findByText("TRƯỚC ĐÓ");
    expect(screen.queryByText("MỚI TUẦN NÀY")).toBeNull();
  });

  it("searches ignoring Vietnamese diacritics", async () => {
    setup();
    renderRoute("/docs");
    await screen.findByText("Bài giảng: Thể tích khối chóp");
    fireEvent.change(screen.getByLabelText("Tìm tài liệu"), { target: { value: "logarit" } });
    expect(screen.getByText("Tổng hợp công thức mũ – lôgarit")).toBeInTheDocument();
    expect(screen.queryByText("Bài giảng: Thể tích khối chóp")).toBeNull();
  });

  it("filters by category chip, only categories present, in DOC_CATEGORIES order", async () => {
    setup();
    renderRoute("/docs");
    await screen.findByText("Bài giảng: Thể tích khối chóp");
    expect(screen.queryByRole("button", { name: "Đề thi" })).toBeNull();
    const chips = screen.getAllByRole("button").map((b) => b.textContent);
    expect(chips).toEqual(["Tất cả", "Sách lý thuyết", "Sách tóm tắt"]);
    fireEvent.click(screen.getByRole("button", { name: "Sách tóm tắt" }));
    expect(screen.queryByText("Bài giảng: Thể tích khối chóp")).toBeNull();
    expect(screen.getByText("Tổng hợp công thức mũ – lôgarit")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tất cả" }));
    expect(screen.getByText("Bài giảng: Thể tích khối chóp")).toBeInTheDocument();
  });

  it("links the PDF to the API download URL and the video to YouTube in a new tab", async () => {
    setup();
    renderRoute("/docs");
    const pdf = (await screen.findByText("Tổng hợp công thức mũ – lôgarit")).closest("a")!;
    expect(pdf).toHaveAttribute("href", "/api/v1/documents/d1/file");
    expect(pdf).toHaveAttribute("target", "_blank");
    expect(pdf).toHaveAttribute("rel", "noopener");
    expect(within(pdf).getByText("PDF")).toBeInTheDocument();
    const video = screen.getByText("Bài giảng: Thể tích khối chóp").closest("a")!;
    expect(video).toHaveAttribute("href", "https://youtu.be/abc");
    expect(within(video).getByText("VIDEO")).toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    setup([]);
    renderRoute("/docs");
    expect(await screen.findByText("Thầy chưa đăng tài liệu nào.")).toBeInTheDocument();
  });

  it("shows a Vietnamese error with retry", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/documents": { status: 500, json: { error: "internal" } } });
    renderRoute("/docs");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Máy chủ đang gặp sự cố");
    expect(alert).not.toHaveTextContent("internal");
  });

  it("tab bar has four tabs in order; Tài liệu is no longer a tab", async () => {
    setup();
    renderRoute("/docs");
    const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
    expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Thư viện", "Đề được giao", "Kết quả", "Tài khoản"]);
    expect(within(nav).queryByRole("link", { name: "Tài liệu" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "Đề được giao" })).not.toHaveClass("font-bold");
  });
});
