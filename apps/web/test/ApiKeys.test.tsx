import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

const items = [
  { id: "k1", name: "Laptop ở nhà", prefix: "ttc_9fK2mQ7x", createdAt: "2026-12-16T02:00:00Z", lastUsedAt: null, revokedAt: null },
  { id: "k2", name: "AI local", prefix: "ttc_Qa71abcd", createdAt: "2026-12-02T02:00:00Z", lastUsedAt: "2026-12-15T10:00:00Z", revokedAt: null },
  { id: "k3", name: "Máy cũ", prefix: "ttc_x3Lpzzzz", createdAt: "2026-10-10T02:00:00Z", lastUsedAt: null, revokedAt: "2026-11-01T02:00:00Z" },
];

function setup(list = items) {
  const api = mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /api-keys": () => ({ json: { items: list } }),
  });
  return api;
}

describe("ApiKeys page", () => {
  it("lists keys in a semantic table", async () => {
    setup();
    renderRoute("/teacher/api-keys");
    expect(await screen.findByRole("heading", { name: "Khoá API" })).toBeInTheDocument();
    const table = await screen.findByRole("table");
    for (const h of ["Tên", "Khoá", "Tạo lúc", "Dùng lần cuối", "Thao tác"]) {
      expect(within(table).getByRole("columnheader", { name: h })).toHaveAttribute("scope", "col");
    }
    expect(within(table).getByRole("rowheader", { name: "Laptop ở nhà" })).toBeInTheDocument();
    expect(within(table).getByText("ttc_9fK2mQ7x…")).toBeInTheDocument();
    expect(within(table).getByText("16/12/2026")).toBeInTheDocument();
    expect(within(table).getByText("Chưa dùng")).toBeInTheDocument();
    expect(within(table).getByText("15/12/2026")).toBeInTheDocument();
    expect(within(table).getByText("Đã thu hồi")).toBeInTheDocument();
    expect(within(table).getAllByRole("button", { name: /^Thu hồi/ })).toHaveLength(2);
  });

  it("creates a key and shows it once with a copy button", async () => {
    const api = setup();
    api.set("POST /api-keys", { status: 201, json: { id: "k9", name: "Máy mới", prefix: "ttc_NEWKEY12", key: "ttc_NEWKEY12abcdefghijklmnopqrstuvwxyz0123456789" } });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderRoute("/teacher/api-keys");
    await screen.findByRole("table");
    expect(screen.queryByText(/chỉ hiện một lần/)).toBeNull();

    fireEvent.change(screen.getByLabelText("Tên gợi nhớ"), { target: { value: "  Máy mới " } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo khoá" }));

    expect(await screen.findByText(/Khoá chỉ hiện một lần/)).toBeInTheDocument();
    expect(screen.getByText("ttc_NEWKEY12abcdefghijklmnopqrstuvwxyz0123456789")).toBeInTheDocument();
    expect(api.to("POST", "/api-keys")[0]!.body).toEqual({ name: "Máy mới" });
    expect(screen.getByLabelText("Tên gợi nhớ")).toHaveValue("");

    fireEvent.click(screen.getByRole("button", { name: "Sao chép" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("ttc_NEWKEY12abcdefghijklmnopqrstuvwxyz0123456789"));
    expect(await screen.findByRole("button", { name: "Đã sao chép" })).toBeInTheDocument();
    // list was refetched
    await waitFor(() => expect(api.to("GET", "/api-keys").length).toBeGreaterThanOrEqual(2));
  });

  it("does not create a key with an empty name", async () => {
    const api = setup();
    renderRoute("/teacher/api-keys");
    await screen.findByRole("table");
    expect(screen.getByRole("button", { name: "Tạo khoá" })).toBeDisabled();
    expect(api.to("POST", "/api-keys")).toHaveLength(0);
  });

  it("shows an error when creating fails", async () => {
    const api = setup();
    api.set("POST /api-keys", { status: 500, text: "x" });
    renderRoute("/teacher/api-keys");
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Tên gợi nhớ"), { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo khoá" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tạo được khoá");
  });

  it("revokes a key after confirmation", async () => {
    const api = setup();
    api.set("DELETE /api-keys/k1", { status: 204 });
    renderRoute("/teacher/api-keys");
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "Thu hồi Laptop ở nhà" }));
    expect(api.to("DELETE", "/api-keys/k1")).toHaveLength(0); // chưa gọi, đang chờ xác nhận
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận thu hồi Laptop ở nhà" }));
    await waitFor(() => expect(api.to("DELETE", "/api-keys/k1")).toHaveLength(1));
    await waitFor(() => expect(api.to("GET", "/api-keys").length).toBeGreaterThanOrEqual(2));
  });

  it("can cancel the revoke confirmation", async () => {
    const api = setup();
    renderRoute("/teacher/api-keys");
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: "Thu hồi AI local" }));
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(screen.getByRole("button", { name: "Thu hồi AI local" })).toBeInTheDocument();
    expect(api.to("DELETE", "/api-keys/k2")).toHaveLength(0);
  });

  it("shows an empty state", async () => {
    setup([]);
    renderRoute("/teacher/api-keys");
    expect(await screen.findByText("Chưa có khoá nào.")).toBeInTheDocument();
  });
});
