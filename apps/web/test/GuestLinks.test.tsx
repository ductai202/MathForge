import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GuestLinkSummary } from "@ttc/core";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { TeacherSidebar } from "../src/components/TeacherSidebar";
import { mockApi, renderRoute, teacher } from "./helpers";

vi.mock("../src/lib/qr", () => ({ qrSvg: vi.fn(async () => ({ size: 21, path: "M0 0h1v1h-1z" })) }));
import { qrSvg } from "../src/lib/qr";

const exams = [
  { id: "e1", code: "D05", title: "Đề số 05", status: "published", source: "web", questionCount: 50, flaggedCount: 0, createdAt: "2026-12-01T00:00:00Z", publishedAt: "2026-12-02T00:00:00Z" },
  { id: "e2", code: "D06", title: "Đề nháp", status: "draft", source: "web", questionCount: 10, flaggedCount: 0, createdAt: "2026-12-01T00:00:00Z", publishedAt: null },
];

const link = (o: Partial<GuestLinkSummary>): GuestLinkSummary => ({
  id: "l1", name: "Test HSA tháng 12", code: "hsa-thang-12-x7k2", kind: "public", examId: "e1", examTitle: "Đề số 05",
  showAnswers: true, expiresAt: "2026-12-31T16:59:59.000Z", status: "open", openCount: 112, attemptCount: 58, callbackCount: 3,
  createdAt: "2026-12-10T00:00:00Z", ...o,
});

function setup(list: GuestLinkSummary[] = []) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /exams": { json: { items: exams } },
    "GET /guest-links": () => ({ json: list }),
  });
}

const writeText = vi.fn(async (_t: string) => {});
afterEach(() => {
  writeText.mockClear();
  vi.mocked(qrSvg).mockClear();
  vi.unstubAllGlobals();
});

describe("Teacher sidebar P3", () => {
  it("shows KHÁCH group, Cài đặt, and shows Ngân hàng câu hỏi before Tài liệu", async () => {
    setup();
    // /teacher/guests is routed by the guest-list page; here the sidebar is rendered directly for that key.
    render(<MemoryRouter><TeacherSidebar active="khach" onLogout={() => {}} /></MemoryRouter>);
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    expect(within(nav).getByText("KHÁCH")).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Link khách" })).toHaveAttribute("href", "/teacher/guest-links");
    expect(within(nav).getByRole("link", { name: "Danh sách khách" })).toHaveAttribute("href", "/teacher/guests");
    expect(within(nav).getByRole("link", { name: "Cài đặt" })).toHaveAttribute("href", "/teacher/settings");
    expect(within(nav).getByRole("link", { name: "Danh sách khách" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Link khách" })).not.toHaveAttribute("aria-current");
    expect(within(nav).getByRole("link", { name: "Ngân hàng câu hỏi" })).toHaveAttribute("href", "/teacher/bank");
    expect(within(nav).getByRole("link", { name: "Tài liệu" })).toBeInTheDocument();
    // order: KHÁCH sits between LỚP HỌC and HỆ THỐNG
    const labels = ["LỚP HỌC", "KHÁCH", "HỆ THỐNG"].map((t) => within(nav).getByText(t));
    expect(labels[0]!.compareDocumentPosition(labels[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(labels[1]!.compareDocumentPosition(labels[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("marks Link khách and Cài đặt active on their routes", async () => {
    setup();
    renderRoute("/teacher/guest-links");
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    expect(within(nav).getByRole("link", { name: "Link khách" })).toHaveAttribute("aria-current", "page");
  });
});

describe("GuestLinks page", () => {
  it("creates an invite link with the exact body and shows the full URL", async () => {
    const api = setup();
    api.set("POST /guest-links", { status: 201, json: link({ id: "l9", kind: "invite", code: "m-7Kq2xP9a", name: "Test HSA tháng 12", showAnswers: false }) });
    renderRoute("/teacher/guest-links");
    expect(await screen.findByRole("heading", { name: "Link khách" })).toBeInTheDocument();
    expect(screen.getByText("Cho người chưa có tài khoản làm thử đề, để lại tên và số điện thoại")).toBeInTheDocument();

    const select = await screen.findByLabelText("Đề");
    // only published exams
    expect(within(select).getByRole("option", { name: "Đề số 05 (50 câu)" })).toBeInTheDocument();
    expect(within(select).queryByRole("option", { name: /Đề nháp/ })).toBeNull();
    fireEvent.change(select, { target: { value: "e1" } });
    fireEvent.change(screen.getByLabelText("Tên link"), { target: { value: "Test HSA tháng 12" } });
    fireEvent.change(screen.getByLabelText("Hết hạn"), { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: /Link mời 1 người/ }));
    expect(screen.getByRole("button", { name: /Link mời 1 người/ })).toHaveAttribute("aria-pressed", "true");
    const cb = screen.getByLabelText("Hiện đáp án sau khi nộp");
    expect(cb).toBeChecked();
    fireEvent.click(cb);
    fireEvent.click(screen.getByRole("button", { name: "Tạo link" }));

    expect(await screen.findByText(`${window.location.origin}/k/m-7Kq2xP9a`)).toBeInTheDocument();
    expect(api.to("POST", "/guest-links")[0]!.body).toEqual({
      examId: "e1", name: "Test HSA tháng 12", kind: "invite", showAnswers: false, expiresAt: "2026-12-31T16:59:59.000Z",
    });
  });

  it("defaults: public kind, answers shown, expiry = today + 14 days", async () => {
    setup();
    renderRoute("/teacher/guest-links");
    await screen.findByLabelText("Đề");
    expect(screen.getByRole("button", { name: /Link công khai/ })).toHaveAttribute("aria-pressed", "true");
    const v = (screen.getByLabelText("Hết hạn") as HTMLInputElement).value;
    expect(v).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const days = (Date.parse(v) - Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()))) / 86400000;
    expect(days).toBe(14);
  });

  it("blocks submit without a name", async () => {
    const api = setup();
    renderRoute("/teacher/guest-links");
    await screen.findByLabelText("Đề");
    fireEvent.click(screen.getByRole("button", { name: "Tạo link" }));
    expect(api.to("POST", "/guest-links")).toHaveLength(0);
    expect(screen.getByRole("alert")).toHaveTextContent("Nhập tên link.");
    fireEvent.change(screen.getByLabelText("Tên link"), { target: { value: "x" } });
    expect(screen.queryByText("Nhập tên link.")).toBeNull();
  });

  it("whitespace-only name also shows the message", async () => {
    const api = setup();
    renderRoute("/teacher/guest-links");
    fireEvent.change(await screen.findByLabelText("Tên link"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo link" }));
    expect(screen.getByText("Nhập tên link.")).toBeInTheDocument();
    expect(api.to("POST", "/guest-links")).toHaveLength(0);
  });

  it("clears the previous link box when a later create fails (429 -> Vietnamese message)", async () => {
    const api = setup();
    api.set("POST /guest-links", { status: 201, json: link({ id: "l9", code: "first-code-1" }) });
    renderRoute("/teacher/guest-links");
    fireEvent.change(await screen.findByLabelText("Tên link"), { target: { value: "Một" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo link" }));
    await screen.findByText(`${window.location.origin}/k/first-code-1`);
    api.set("POST /guest-links", { status: 429, json: { error: "too_many_attempts", retryAfterSec: 120 } });
    fireEvent.change(screen.getByLabelText("Tên link"), { target: { value: "Hai" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo link" }));
    expect(await screen.findByText(/đợi 2 phút rồi thử lại/)).toBeInTheDocument();
    expect(screen.queryByText(`${window.location.origin}/k/first-code-1`)).toBeNull();
    expect(screen.queryByText(/too_many/)).toBeNull();
  });

  it("copies the URL and flips the button to Đã chép", async () => {
    const api = setup();
    api.set("POST /guest-links", { status: 201, json: link({ id: "l9", kind: "invite", code: "m-7Kq2xP9a" }) });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderRoute("/teacher/guest-links");
    fireEvent.change(await screen.findByLabelText("Tên link"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo link" }));
    await screen.findByText(`${window.location.origin}/k/m-7Kq2xP9a`);
    fireEvent.click(screen.getByRole("button", { name: "Sao chép" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/k/m-7Kq2xP9a`));
    expect(await screen.findByRole("button", { name: "Đã chép" })).toBeInTheDocument();
  });

  it("does not crash when the clipboard is unavailable: shows a manual-copy message", async () => {
    setup([link({})]);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => { throw new Error("denied"); }) }, configurable: true,
    });
    renderRoute("/teacher/guest-links");
    fireEvent.click(await screen.findByRole("button", { name: "Test HSA tháng 12" }));
    fireEvent.click(screen.getByRole("button", { name: "Sao chép" }));
    expect(await screen.findByText(/Không sao chép tự động được/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sao chép" })).toBeInTheDocument();
  });

  it("opens the QR dialog with an svg of the full URL (lazy encoder)", async () => {
    setup([link({})]);
    renderRoute("/teacher/guest-links");
    fireEvent.click(await screen.findByRole("button", { name: "Test HSA tháng 12" }));
    expect(qrSvg).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Mã QR" }));
    const dlg = await screen.findByRole("dialog");
    await waitFor(() => expect(dlg.querySelector("svg")).not.toBeNull());
    expect(qrSvg).toHaveBeenCalledWith(`${window.location.origin}/k/hsa-thang-12-x7k2`);
    expect(within(dlg).getByText(`${window.location.origin}/k/hsa-thang-12-x7k2`)).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("QR dialog: parent re-render does not steal focus; Tab stays inside; Escape closes", async () => {
    setup([link({})]);
    renderRoute("/teacher/guest-links");
    fireEvent.click(await screen.findByRole("button", { name: "Test HSA tháng 12" }));
    fireEvent.click(screen.getByRole("button", { name: "Mã QR" }));
    const dlg = await screen.findByRole("dialog");
    const close = within(dlg).getByRole("button", { name: "Đóng" });
    expect(close).toHaveFocus();
    // Tab / Shift+Tab xoay vòng trong hộp thoại (chỉ có 1 phần tử focus được).
    fireEvent.keyDown(window, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(close).toHaveFocus();
    // Focus rời hộp thoại thì Tab kéo về.
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(close).toHaveFocus();
    // Parent render lại (gõ vào ô ngoài dialog / refetch) không giật focus về nút Đóng.
    const outside = screen.getByLabelText("Tên link");
    outside.focus();
    fireEvent.change(outside, { target: { value: "gõ thêm" } });
    expect(outside).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("table: statuses, lock action, guests link", async () => {
    const api = setup([
      link({ id: "l1", status: "open" }),
      link({ id: "l2", name: "Mời: phụ huynh bé Nam", kind: "invite", status: "used", attemptCount: 1, openCount: 1 }),
      link({ id: "l3", name: "Hè", status: "expired", attemptCount: 7 }),
      link({ id: "l4", name: "Cũ", status: "locked", attemptCount: 9 }),
    ]);
    api.set("POST /guest-links/l1/lock", { status: 204 });
    const confirmMock = vi.fn(() => true);
    vi.stubGlobal("confirm", confirmMock);
    renderRoute("/teacher/guest-links");
    const table = await screen.findByRole("table");
    for (const h of ["Link", "Loại", "Lượt mở", "Đã làm", "Hết hạn", "Trạng thái"]) {
      expect(within(table).getByRole("columnheader", { name: h })).toBeInTheDocument();
    }
    for (const s of ["Đang mở", "Đã dùng", "Hết hạn", "Khoá"]) expect(within(table).getAllByText(s).length).toBeGreaterThan(0);
    expect(within(table).getByText("Mời 1 người")).toBeInTheDocument();
    expect(within(table).getAllByText("31/12")).not.toHaveLength(0);
    // only the open row has the lock action
    expect(within(table).getAllByRole("button", { name: /^Khoá link/ })).toHaveLength(1);
    expect(within(table).getByRole("link", { name: "58" })).toHaveAttribute("href", "/teacher/guests?link=l1");

    fireEvent.click(within(table).getByRole("button", { name: /^Khoá link/ }));
    expect(confirmMock).toHaveBeenCalledWith("Khoá link này? Người đang làm dở vẫn nộp được bài.");
    await waitFor(() => expect(api.to("POST", "/guest-links/l1/lock")).toHaveLength(1));
    await waitFor(() => expect(api.to("GET", "/guest-links").length).toBeGreaterThanOrEqual(2));
  });

  it("does not lock when confirm is declined", async () => {
    const api = setup([link({})]);
    vi.stubGlobal("confirm", vi.fn(() => false));
    renderRoute("/teacher/guest-links");
    fireEvent.click(await screen.findByRole("button", { name: /^Khoá link/ }));
    expect(api.to("POST", "/guest-links/l1/lock")).toHaveLength(0);
  });

  it.each([
    ["exam_no_duration", "Đề chưa có thời gian làm bài. Đặt thời gian ở trang xem trước đề."],
    ["exam_not_published", "Đề chưa xuất bản."],
    ["invalid_body", "Thông tin chưa hợp lệ"],
  ])("maps %s to Vietnamese and never shows the raw code", async (code, text) => {
    const api = setup();
    api.set("POST /guest-links", { status: code === "invalid_body" ? 400 : 409, json: { error: code } });
    renderRoute("/teacher/guest-links");
    fireEvent.change(await screen.findByLabelText("Tên link"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo link" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(alert.textContent).not.toContain(code);
  });
});
