import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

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

  it("renders the sidebar with only the P1 items", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } } });
    renderRoute("/teacher");
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    const links = within(nav).getAllByRole("link").map((l) => l.textContent);
    expect(links).toEqual(expect.arrayContaining(["Đề thi", "Nhập đề", "Khoá API"]));
    expect(within(nav).getByRole("button", { name: "Đăng xuất" })).toBeInTheDocument();
    for (const hidden of ["Tổng quan", "Ngân hàng câu hỏi", "Lớp & học sinh", "Cài đặt", "Bảng điểm"]) {
      expect(within(nav).queryByText(hidden)).toBeNull();
    }
    expect(within(nav).getByText("Thầy Long · Giáo viên")).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Chào Thầy Long")).toBeInTheDocument();
  });
});
