import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, stubViewport, student, teacher } from "./helpers";

describe("StudentLayout", () => {
  it("renders the tab bar for a student with the four tabs in order", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } } });
    renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
    expect(nav).toHaveTextContent("Đề được giao");
    expect(within(nav).getByRole("link", { name: "Kết quả" })).toHaveAttribute("href", "/history");
    expect(within(nav).getByRole("link", { name: "Tài khoản" })).toHaveAttribute("href", "/me");
    expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Thư viện", "Đề được giao", "Kết quả", "Tài khoản"]);
    expect(within(nav).getByRole("link", { name: "Thư viện" })).toHaveAttribute("href", "/library");
    expect(within(nav).getByRole("link", { name: "Đề được giao" })).toHaveClass("font-bold");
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

describe("StudentLayout on desktop (>= lg)", () => {
  it("shows the horizontal header instead of the tab bar", async () => {
    stubViewport(1280);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [] } });
    const { container } = renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
    expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Thư viện", "Đề được giao", "Kết quả", "NA"]);
    expect(within(nav).getByRole("link", { name: "Đề được giao" })).toHaveClass("font-bold");
    expect(within(nav).getByRole("link", { name: "Tài khoản" })).toHaveAttribute("href", "/me");
    expect(screen.getAllByRole("navigation", { name: "Điều hướng chính" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Tài khoản" })).toHaveLength(1); // Home hides its phone header
    expect(container.querySelector('[data-testid="desktop-content"]')).toHaveClass("max-w-[1200px]");
    expect(await screen.findByText("Chưa có đề nào được giao.")).toBeInTheDocument();
  });

  it("keeps the header on assignment detail", async () => {
    stubViewport(1280);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments/a1": { status: 404, json: { error: "not_found" } } });
    renderRoute("/assignments/a1");
    await screen.findByRole("alert");
    expect(screen.getByRole("navigation", { name: "Điều hướng chính" })).toBeInTheDocument();
  });

  it("has no app header on the test-taking screen", async () => {
    stubViewport(1280);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /attempts/x1": { status: 404, json: { error: "not_found" } } });
    renderRoute("/attempts/x1");
    await screen.findByRole("alert");
    expect(screen.queryByRole("navigation", { name: "Điều hướng chính" })).toBeNull();
  });

  it("stays the phone frame with tab bar below lg", async () => {
    stubViewport(1023);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [] } });
    const { container } = renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "Điều hướng chính" });
    expect(within(nav).getByRole("link", { name: "Đề được giao" })).toBeInTheDocument();
    expect(container.querySelector('[data-layout="desktop"]')).toBeNull();
  });

  it("keeps page state when the viewport crosses lg (no remount)", async () => {
    const vp = stubViewport(1280);
    mockApi({ "GET /auth/me": { json: { user: student } }, "GET /me/assignments": { json: [] } });
    renderRoute("/");
    fireEvent.click(await screen.findByRole("button", { name: "Đã xong" }));
    act(() => vp.resize(800));
    expect(screen.getByRole("button", { name: "Đã xong" })).toHaveAttribute("aria-pressed", "true");
    act(() => vp.resize(1280));
    expect(screen.getByRole("button", { name: "Đã xong" })).toHaveAttribute("aria-pressed", "true");
  });
});
