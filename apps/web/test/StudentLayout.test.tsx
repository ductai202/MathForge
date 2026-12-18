import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, student, teacher } from "./helpers";

describe("StudentLayout", () => {
  it("renders the tab bar for a student with the four tabs in order", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } } });
    renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
    expect(nav).toHaveTextContent("Trang chủ");
    expect(within(nav).getByRole("link", { name: "Kết quả" })).toHaveAttribute("href", "/history");
    expect(within(nav).getByRole("link", { name: "Tài khoản" })).toHaveAttribute("href", "/me");
    expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Trang chủ", "Kết quả", "Tài liệu", "Tài khoản"]);
    expect(within(nav).getByRole("link", { name: "Tài liệu" })).toHaveAttribute("href", "/docs");
    expect(within(nav).getByRole("link", { name: "Trang chủ" })).toHaveClass("font-bold");
  });

  it("redirects 401 to /login", async () => {
    mockApi({ "GET /auth/me": { status: 401, json: { error: "unauthorized" } } });
    const { router } = renderRoute("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });

  it("redirects a teacher to /teacher", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } } });
    const { router } = renderRoute("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher"));
  });

  it("redirects mustChangePassword to /change-password", async () => {
    mockApi({ "GET /auth/me": { json: { user: { ...student, mustChangePassword: true } } } });
    const { router } = renderRoute("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/change-password"));
  });

  it("hides the tab bar on full-screen student pages", async () => {
    mockApi({
      "GET /auth/me": { json: { user: student } },
      "GET /me/assignments/a1": { status: 404, json: { error: "not_found" } },
    });
    renderRoute("/assignments/a1");
    await screen.findByRole("alert");
    expect(screen.queryByRole("navigation", { name: "Điều hướng chính" })).toBeNull();
  });
});
