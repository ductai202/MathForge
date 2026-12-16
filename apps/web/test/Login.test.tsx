import { screen, waitFor } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

function fill(user: string, pw: string) {
  fireEvent.change(screen.getByLabelText("Số điện thoại hoặc mã học sinh"), { target: { value: user } });
  fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: pw } });
}

describe("Login page", () => {
  it("renders the design copy and the P2 links", () => {
    mockApi();
    renderRoute("/login");
    expect(screen.getByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
    expect(screen.getByText("Dành cho học sinh và giáo viên Toán Thực Chiến")).toBeInTheDocument();
    expect(screen.getByAltText("Toán Thực Chiến")).toHaveAttribute("src", "/logo-ttc.png");
    expect(screen.getByText("Ghi nhớ đăng nhập 30 ngày")).toBeInTheDocument();
    expect(screen.getByText(/không cần tài khoản/)).toBeInTheDocument();
    expect(screen.getByText("Quên mật khẩu?")).toBeInTheDocument();
    expect(screen.getByText("Đăng ký vào lớp")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đăng nhập" })).toBeInTheDocument();
  });

  it("logs in and redirects to /teacher", async () => {
    const api = mockApi({
      "POST /auth/login": { status: 200, json: { user: teacher } },
      "GET /auth/me": { json: { user: teacher } },
    });
    const { router } = renderRoute("/login");
    fill("thaylong", "matkhau123");
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/teacher"));
    const call = api.to("POST", "/auth/login")[0]!;
    expect(call.body).toEqual({ username: "thaylong", password: "matkhau123" });
    expect(await screen.findByText("Chào Thầy Long")).toBeInTheDocument();
    // me was cached from the login response, no 401 bounce
    expect(router.state.location.pathname).toBe("/teacher");
  });

  it("shows the invalid-credentials message on 401", async () => {
    mockApi({ "POST /auth/login": { status: 401, json: { error: "invalid_credentials" } } });
    const { router } = renderRoute("/login");
    fill("thaylong", "sai");
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sai tên đăng nhập hoặc mật khẩu");
    expect(router.state.location.pathname).toBe("/login");
  });

  it("shows a generic error on server failure", async () => {
    mockApi({ "POST /auth/login": { status: 500, text: "boom" } });
    renderRoute("/login");
    fill("a", "b");
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Không đăng nhập được");
  });

  it("toggles password visibility", () => {
    mockApi();
    renderRoute("/login");
    const pw = screen.getByLabelText("Mật khẩu");
    expect(pw).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Hiện mật khẩu" }));
    expect(pw).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Ẩn mật khẩu" }));
    expect(pw).toHaveAttribute("type", "password");
  });

  it("disables the button while submitting", async () => {
    let release!: () => void;
    mockApi({
      "POST /auth/login": () => new Promise((r) => (release = () => r({ status: 401, json: { error: "invalid_credentials" } }))),
    });
    renderRoute("/login");
    fill("a", "b");
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    const btn = await screen.findByRole("button", { name: "Đang đăng nhập…" });
    expect(btn).toBeDisabled();
    release();
    await screen.findByRole("alert");
  });

  it("trims the username", async () => {
    const api = mockApi({ "POST /auth/login": { status: 401, json: { error: "invalid_credentials" } } });
    renderRoute("/login");
    fill("  thaylong  ", "x");
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    await screen.findByRole("alert");
    expect((api.to("POST", "/auth/login")[0]!.body as { username: string }).username).toBe("thaylong");
  });
});
