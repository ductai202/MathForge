import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, stubViewport, teacher } from "./helpers";

describe("Teacher layout (protected)", () => {
  it("redirects to /login when /auth/me is 401", async () => {
    mockApi({ "GET /auth/me": { status: 401, json: { error: "unauthorized" } } });
    const { router } = renderRoute("/teacher");
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(await screen.findByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
  });

  it("redirects deep links to /login too", async () => {
    mockApi({ "GET /auth/me": { status: 401, json: { error: "unauthorized" } } });
    const { router } = renderRoute("/teacher/exams");
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("redirects / to /teacher", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } } });
    const { router } = renderRoute("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher"));
  });

  it("renders the sidebar with the groups and items shipped so far", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } } });
    renderRoute("/teacher");
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    const links = within(nav).getAllByRole("link").map((l) => l.textContent);
    expect(links).toEqual(expect.arrayContaining(["Tổng quan", "Đề thi", "Nhập đề", "Tài liệu", "Lớp & học sinh", "Giao đề", "Bảng điểm", "Khoá API", "Link khách", "Danh sách khách", "Cài đặt"]));
    expect(within(nav).getByRole("link", { name: "Bảng điểm" })).toHaveAttribute("href", "/teacher/scores");
    expect(within(nav).getByRole("link", { name: "Giao đề" })).toHaveAttribute("href", "/teacher/assign");
    expect(within(nav).getByRole("link", { name: "Lớp & học sinh" })).toHaveAttribute("href", "/teacher/classes");
    for (const g of ["CHUNG", "NỘI DUNG", "LỚP HỌC", "KHÁCH", "HỆ THỐNG"]) expect(within(nav).getByText(g)).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Đăng xuất" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Tài liệu" })).toHaveAttribute("href", "/teacher/docs");
    expect(within(nav).getByRole("link", { name: "Ngân hàng câu hỏi" })).toHaveAttribute("href", "/teacher/bank");
    const order = links.filter((t) => ["Nhập đề", "Ngân hàng câu hỏi", "Tài liệu"].includes(t ?? ""));
    expect(order).toEqual(["Nhập đề", "Ngân hàng câu hỏi", "Tài liệu"]);
    expect(within(nav).getByText("Thầy Long · Giáo viên")).toBeInTheDocument();
  });

  it("puts Đăng xuất above every menu item (no scrolling to log out)", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } } });
    renderRoute("/teacher");
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    const logout = within(nav).getByRole("button", { name: "Đăng xuất" });
    const first = within(nav).getByRole("link", { name: "Tổng quan" });
    expect(logout.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("marks the active item from the route", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /exams": { json: { items: [] } } });
    renderRoute("/teacher/exams");
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    expect(within(nav).getByRole("link", { name: "Đề thi" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Nhập đề" })).not.toHaveAttribute("aria-current");
  });

  it("logs out: POST /auth/logout then goes to /login", async () => {
    const api = mockApi({ "GET /auth/me": { json: { user: teacher } }, "POST /auth/logout": { status: 204 } });
    const { router } = renderRoute("/teacher");
    fireEvent.click(await screen.findByRole("button", { name: "Đăng xuất" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(api.to("POST", "/auth/logout")).toHaveLength(1);
  });

  it("still leaves the session screen when logout request fails", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "POST /auth/logout": { status: 500, text: "x" } });
    const { router } = renderRoute("/teacher");
    fireEvent.click(await screen.findByRole("button", { name: "Đăng xuất" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("blocks non-teacher accounts", async () => {
    mockApi({ "GET /auth/me": { json: { user: { ...teacher, role: "student" } } } });
    renderRoute("/teacher");
    expect(await screen.findByRole("alert")).toHaveTextContent("không có quyền giáo viên");
  });

  it("shows a retry state on server errors", async () => {
    const api = mockApi({ "GET /auth/me": { status: 500, text: "oops" } });
    renderRoute("/teacher");
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tải được");
    api.set("GET /auth/me", { json: { user: teacher } });
    api.set("GET /teacher/overview", { status: 500, json: { error: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Chào thầy Long")).toBeInTheDocument();
  });
});

describe("Teacher layout on phone", () => {
  it("has a top bar with the section title and a closed drawer", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /assignments": { json: [] } });
    renderRoute("/teacher/scores");
    const open = await screen.findByRole("button", { name: "Mở menu" });
    const bar = open.closest("header")!;
    expect(bar).toHaveClass("md:hidden");
    expect(within(bar).getByText("Bảng điểm")).toBeInTheDocument();
    expect(screen.getAllByRole("navigation", { name: "Menu giáo viên" })).toHaveLength(1); // desktop sidebar only
    expect(screen.getByRole("navigation", { name: "Menu giáo viên" }).parentElement).toHaveClass("hidden", "md:flex");
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });

  it("shows the app name on the overview", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } } });
    renderRoute("/teacher");
    const bar = (await screen.findByRole("button", { name: "Mở menu" })).closest("header")!;
    expect(within(bar).getByText("Toán Thực Chiến")).toBeInTheDocument();
  });

  it("opens the drawer, navigates and closes it; Escape and backdrop also close", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } }, "GET /exams": { json: { items: [] } } });
    const { router } = renderRoute("/teacher");
    const open = await screen.findByRole("button", { name: "Mở menu" });
    fireEvent.click(open);
    const drawer = screen.getByRole("dialog", { name: "Menu" });
    expect(within(drawer).getByRole("navigation", { name: "Menu giáo viên" })).toBeInTheDocument();
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(within(drawer).getByRole("link", { name: "Đề thi" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher/exams"));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Mở menu" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    expect(screen.getByRole("button", { name: "Mở menu" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Mở menu" }));
    fireEvent.click(screen.getByTestId("drawer-backdrop"));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });

  it("has a close button inside the dialog", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } } });
    renderRoute("/teacher");
    fireEvent.click(await screen.findByRole("button", { name: "Mở menu" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Menu" })).getByRole("button", { name: "Đóng menu" }));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });

  it("logs out from the drawer", async () => {
    const api = mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } }, "POST /auth/logout": { status: 204 } });
    const { router } = renderRoute("/teacher");
    fireEvent.click(await screen.findByRole("button", { name: "Mở menu" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Menu" })).getByRole("button", { name: "Đăng xuất" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(api.to("POST", "/auth/logout")).toHaveLength(1);
  });

  it("closes the drawer when the viewport reaches md", async () => {
    const vp = stubViewport(375);
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/overview": { status: 500, json: { error: "x" } } });
    renderRoute("/teacher");
    fireEvent.click(await screen.findByRole("button", { name: "Mở menu" }));
    act(() => vp.resize(800));
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
  });
});
