import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api";
import { studentError } from "../src/lib/student-errors";
import { teacherError } from "../src/lib/teacher-errors";
import { mockApi, renderRoute, student } from "./helpers";

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tooMany = (sec: number) => ({
  status: 429,
  json: { error: "too_many_attempts", retryAfterSec: sec },
});
const msg = (n: number) => `Bạn thử quá nhiều lần. Vui lòng đợi ${n} phút rồi thử lại.`;

describe("too_many_attempts mapping", () => {
  it.each([
    [1, 1],
    [61, 2],
    [600, 10],
    [899, 15],
    [3600, 60],
  ])("rounds %i s up to %i minutes", (sec, min) => {
    const e = new ApiError(429, "too_many_attempts", { error: "too_many_attempts", retryAfterSec: sec });
    expect(studentError(e)).toBe(msg(min));
    expect(teacherError(e)).toBe(msg(min));
  });
  it("min 1 minute and tolerates a missing body", () => {
    expect(studentError(new ApiError(429, "too_many_attempts", { retryAfterSec: 0 }))).toBe(msg(1));
    expect(teacherError(new ApiError(429, "too_many_attempts"))).toBe(msg(1));
  });
});

describe("pages show the Vietnamese rate-limit message, never the raw code", () => {
  it("Login", async () => {
    mockApi({ "POST /auth/login": tooMany(840) });
    renderRoute("/login");
    type("Số điện thoại hoặc mã học sinh", "TTC-0001");
    type("Mật khẩu", "matkhau123");
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    const a = await screen.findByRole("alert");
    expect(a).toHaveTextContent(msg(14));
    expect(a).not.toHaveTextContent("too_many_attempts");
  });

  it("Register", async () => {
    mockApi({ "POST /auth/register": tooMany(3000) });
    renderRoute("/register");
    type("Mã lớp", "HSA-K25");
    type("Họ và tên", "A");
    type("Số điện thoại (dùng để đăng nhập)", "0912345678");
    type("Mật khẩu", "abcdefgh");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu vào lớp" }));
    const a = await screen.findByRole("alert");
    expect(a).toHaveTextContent(msg(50));
    expect(a).not.toHaveTextContent("too_many_attempts");
  });

  it("Forgot", async () => {
    mockApi({ "POST /auth/forgot": tooMany(10) });
    renderRoute("/forgot");
    type("Số điện thoại đã đăng ký", "0912 345 678");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu cho thầy" }));
    const a = await screen.findByRole("alert");
    expect(a).toHaveTextContent(msg(1));
    expect(a).not.toHaveTextContent("too_many_attempts");
  });

  it("ChangePassword", async () => {
    mockApi({ "GET /auth/me": { json: { user: student } }, "POST /auth/change-password": tooMany(300) });
    renderRoute("/change-password");
    await screen.findByLabelText("Mật khẩu hiện tại");
    type("Mật khẩu hiện tại", "cu12345678");
    type("Mật khẩu mới", "minhanh2008");
    type("Nhập lại mật khẩu mới", "minhanh2008");
    fireEvent.click(screen.getByRole("button", { name: "Lưu và tiếp tục" }));
    const a = await screen.findByRole("alert");
    expect(a).toHaveTextContent(msg(5));
    expect(a).not.toHaveTextContent("too_many_attempts");
  });
});
