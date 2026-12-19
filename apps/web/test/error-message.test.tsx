import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError, errorMessage } from "../src/lib/api";
import { mockApi, renderRoute } from "./helpers";

describe("errorMessage", () => {
  it.each([
    [new ApiError(400, "invalid_body"), "Thông tin chưa hợp lệ"],
    [new ApiError(500, "http_error"), "Máy chủ đang gặp sự cố"],
    [new ApiError(409, "something_new"), "Thử lại sau"],
    [new TypeError("Failed to fetch"), "Không kết nối được mạng"],
  ])("is Vietnamese and never leaks codes (%s)", (e, text) => {
    const m = errorMessage(e);
    expect(m).toContain(text);
    expect(m).not.toMatch(/invalid_body|http_error|something_new|Failed|Lỗi \d/);
  });
});

describe("Login empty form", () => {
  it("asks for both fields without calling the API", async () => {
    const api = mockApi();
    renderRoute("/login");
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nhập số điện thoại (hoặc mã học sinh) và mật khẩu");
    expect(api.to("POST", "/auth/login")).toHaveLength(0);
  });
});
