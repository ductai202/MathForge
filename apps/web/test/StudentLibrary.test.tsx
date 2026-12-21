import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LibraryExam, StudentLibraryNode, StudentLibraryTree } from "@ttc/core";
import { mockApi, renderRoute, stubViewport, student } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const tree: StudentLibraryTree = {
  tracks: [
    { track: "toan10", label: "Toán 10", unlocked: true },
    { track: "toan11", label: "Toán 11", unlocked: true },
    { track: "toan12", label: "Toán 12", unlocked: false },
    { track: "thptqg", label: "THPTQG", unlocked: false },
    { track: "hsa", label: "HSA", unlocked: false },
  ],
  nodes: [
    { id: "n1", parentId: null, track: "toan10", title: "Ôn tập", sortOrder: 1, opened: false, counts: { documents: 0, practice: 0, selftest: 0 } },
    { id: "n2", parentId: "n1", track: "toan10", title: "Chương 4. Vectơ", sortOrder: 1, opened: true, counts: { documents: 0, practice: 0, selftest: 1 } },
    { id: "n3", parentId: "n2", track: "toan10", title: "Bài 1. Các khái niệm mở đầu", sortOrder: 1, opened: true, counts: { documents: 2, practice: 3, selftest: 0 } },
  ],
};
const exam = (o: Partial<LibraryExam>): LibraryExam => ({
  itemId: "i-p1", examId: "e1", title: "Luyện nhanh: phương, hướng, độ dài", purpose: "practice", badge: "ÔN TẬP", questionCount: 12, hasEssay: false,
  durationMinutes: null, current: null, best: null, ...o,
});
const nodeN2: StudentLibraryNode = {
  node: { id: "n2", track: "toan10", title: "Chương 4. Vectơ", path: ["Toán 10", "Ôn tập", "Chương 4. Vectơ"] },
  children: [tree.nodes[2]!], graded: [], documents: [], practice: [], selftest: [],
};
const nodeN3: StudentLibraryNode = {
  node: { id: "n3", track: "toan10", title: "Bài 1. Các khái niệm mở đầu", path: ["Toán 10", "Ôn tập", "Chương 4. Vectơ", "Bài 1. Các khái niệm mở đầu"] },
  children: [],
  graded: [{
    id: "a7", examTitle: "Kiểm tra 15 phút — Chương 4. Vectơ", mode: "test", className: "10A1", questionCount: 10, durationMinutes: 15, opensAt: "2026-12-20T00:00:00Z",
    dueAt: "2026-12-24T15:00:00Z", maxAttempts: 1, attemptsUsed: 0, pendingReview: false, tags: [], topics: [], state: "not_started", current: null, best: null,
  }],
  documents: [
    { itemId: "i-d1", documentId: "d1", title: "Lý thuyết: Các khái niệm mở đầu về vectơ", category: "Sách lý thuyết", badge: "LÝ THUYẾT", kind: "pdf", pageCount: 6, videoUrl: null, videoMinutes: null, fileUrl: "/api/v1/documents/d1/file" },
    { itemId: "i-d2", documentId: "d2", title: "Tóm tắt công thức và dạng bài", category: "Sách tóm tắt", badge: "TÓM TẮT", kind: "pdf", pageCount: 2, videoUrl: null, videoMinutes: null, fileUrl: "/api/v1/documents/d2/file" },
  ],
  practice: [exam({}), exam({ itemId: "i-p2", title: "Vectơ bằng nhau, vectơ đối", questionCount: 10, current: { attemptId: "a5", answered: 4 } })],
  selftest: [exam({ itemId: "i-s1", title: "Tự kiểm tra 15 phút — Bài 1", purpose: "selftest", badge: "THI THỬ", questionCount: 10, durationMinutes: 15 })],
};

it("phone: tab bar starts with Thư viện; locked tracks are marked; sections list child nodes", async () => {
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: tree }, "GET /me/library/nodes/n2": { json: nodeN2 } });
  renderRoute("/library");
  const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
  expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Thư viện", "Đề được giao", "Kết quả", "Tài khoản"]);
  expect(await screen.findByRole("button", { name: "Toán 12, chưa được mở" })).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(await screen.findByRole("button", { name: /Chương 4\. Vectơ/ }));
  expect(await screen.findByText("2 tài liệu · 3 bộ ôn")).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Đường dẫn" })).toHaveTextContent("Toán 10 › Ôn tập › Chương 4. Vectơ");
  expect(screen.getByRole("link", { name: "Tìm bài, đề, sách" })).toHaveAttribute("href", "/search");
});

it("a graded item with its attempts used up links to the result", async () => {
  stubViewport(1280);
  const done = { ...nodeN3.graded[0]!, attemptsUsed: 1, state: "done" as const, best: { attemptId: "at1", score: 8, maxScore: 10, submittedAt: "2026-12-21T01:00:00Z", durationMinutes: 12 } };
  mockApi({
    "GET /auth/me": { json: { user: student } },
    "GET /me/library": { json: tree },
    "GET /me/library/nodes/n3": { json: { ...nodeN3, graded: [done] } },
  });
  renderRoute("/library/n3");
  expect(await screen.findByRole("link", { name: "Xem kết quả" })).toHaveAttribute("href", "/attempts/at1/result");
  expect(screen.queryByRole("link", { name: "Vào làm" })).toBeNull();
});

it("desktop: aside tree + node page with filters and graded banner; starting practice navigates to /practice", async () => {
  stubViewport(1280);
  const api = mockApi({
    "GET /auth/me": { json: { user: student } },
    "GET /me/library": { json: tree },
    "GET /me/library/nodes/n3": { json: nodeN3 },
    "POST /me/library/items/i-p1/attempts": { status: 201, json: { attemptId: "a9", mode: "practice" } },
    "GET /attempts/a9": { status: 404, json: { error: "not_found" } },
  });
  const { router } = renderRoute("/library/n3");
  const aside = await screen.findByRole("complementary", { name: "Danh mục" });
  expect(await within(aside).findByRole("link", { name: "Bài 1. Các khái niệm mở đầu" })).toHaveAttribute("aria-current", "page");
  expect(within(aside).queryByRole("link", { name: "Ôn tập" })).toBeNull();
  expect(await screen.findByRole("heading", { level: 1, name: "Bài 1. Các khái niệm mở đầu" })).toBeInTheDocument();
  expect(screen.getByText(/KIỂM TRA LẤY ĐIỂM · hạn/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Vào làm" })).toHaveAttribute("href", "/assignments/a7");
  fireEvent.click(screen.getByRole("button", { name: "Sách tóm tắt" }));
  expect(screen.queryByText("Lý thuyết: Các khái niệm mở đầu về vectơ")).toBeNull();
  expect(screen.getByText("Tóm tắt công thức và dạng bài")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Tất cả" }));
  expect(screen.getByRole("button", { name: /Vectơ bằng nhau/ })).toHaveTextContent("4/10 câu · Ôn tiếp ›");
  fireEvent.click(screen.getByRole("button", { name: /Luyện nhanh: phương, hướng, độ dài/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/practice/a9"));
  expect(api.to("POST", "/me/library/items/i-p1/attempts")).toHaveLength(1);
  expect(screen.getAllByRole("navigation", { name: "Điều hướng chính" }).length).toBeLessThanOrEqual(1);
});

it("desktop: /library redirects to the first opened node", async () => {
  stubViewport(1280);
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: tree }, "GET /me/library/nodes/n2": { json: nodeN2 } });
  const { router } = renderRoute("/library");
  await waitFor(() => expect(router.state.location.pathname).toBe("/library/n2"));
});

it("a node the student cannot see shows the not-found screen", async () => {
  stubViewport(1280);
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: tree }, "GET /me/library/nodes/zz": { status: 404, json: { error: "not_found" } } });
  renderRoute("/library/zz");
  expect(await screen.findByRole("heading", { name: "Không tìm thấy nội dung" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Về thư viện" })).toHaveAttribute("href", "/library");
});

it("a starting 404 sends the student to the not-found screen", async () => {
  stubViewport(1280);
  mockApi({
    "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: tree }, "GET /me/library/nodes/n3": { json: nodeN3 },
    "POST /me/library/items/i-p1/attempts": { status: 404, json: { error: "not_found" } },
    "GET /me/library/nodes/khong-tim-thay": { status: 404, json: { error: "not_found" } },
  });
  renderRoute("/library/n3");
  fireEvent.click(await screen.findByRole("button", { name: /Luyện nhanh/ }));
  expect(await screen.findByRole("heading", { name: "Không tìm thấy nội dung" })).toBeInTheDocument();
});

it("no grade yet: explains how to get access", async () => {
  const none: StudentLibraryTree = { tracks: tree.tracks.map((t) => ({ ...t, unlocked: false })), nodes: [] };
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: none } });
  renderRoute("/library");
  expect(await screen.findByText("Lớp của em chưa được chọn khối. Em nhắn thầy để mở thư viện.")).toBeInTheDocument();
});

it("unlocked track without opened nodes says so", async () => {
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: { ...tree, nodes: [] } } });
  renderRoute("/library");
  expect(await screen.findByText("Thầy chưa mở mục nào trong khối này.")).toBeInTheDocument();
});

it("phone node page: Quay lại goes to /library when there is no history", async () => {
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: tree }, "GET /me/library/nodes/n3": { json: nodeN3 } });
  const { router } = renderRoute("/library/n3");
  fireEvent.click(await screen.findByRole("button", { name: "Quay lại" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/library"));
});

it("highlights the item named in ?item=", async () => {
  stubViewport(1280);
  mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/library": { json: tree }, "GET /me/library/nodes/n3": { json: nodeN3 } });
  renderRoute("/library/n3?item=i-p1");
  expect(await screen.findByRole("button", { name: /Luyện nhanh: phương, hướng, độ dài/ })).toHaveAttribute("aria-current", "true");
});
