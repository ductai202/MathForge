import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ClassSummary } from "@ttc/core";
import { mockApi, renderRoute, teacher } from "./helpers";

const cls = (o: Partial<ClassSummary> = {}): ClassSummary => ({
  id: "c1", name: "Luyện thi HSA K25", code: "HSA-K25", selfRegister: true, archivedAt: null,
  studentCount: 38, pendingCount: 3, openAssignments: 2, avg10: 7.1, grade: null, ...o,
});

function setup() {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /classes": {
      json: [cls(), cls({ id: "c3", name: "HSA K24 (đã kết thúc)", code: "HSA-K24", archivedAt: "2026-06-01T00:00:00Z", pendingCount: 0, studentCount: 41, openAssignments: 0, avg10: 7.5, grade: null })],
    },
  });
}

describe("Teacher Classes", () => {
  it("renders class cards with code, stats, pending badge and archive label", async () => {
    setup();
    renderRoute("/teacher/classes");
    const card = (await screen.findByText("Luyện thi HSA K25")).closest("a")!;
    expect(card).toHaveAttribute("href", "/teacher/classes/c1");
    expect(within(card).getByText("HSA-K25")).toBeInTheDocument();
    expect(within(card).getByText("3 chờ duyệt")).toBeInTheDocument();
    expect(within(card).getByText("38")).toBeInTheDocument();
    expect(within(card).getByText("7,1")).toBeInTheDocument();
    expect(screen.getByText("Lưu trữ")).toBeInTheDocument();
    expect(screen.getByText("1 lớp đang mở · 38 học sinh đang học")).toBeInTheDocument();
  });

  it("sends the chosen grade when creating a class", async () => {
    const api = setup();
    api.set("POST /classes", { status: 201, json: cls({ id: "c9" }) });
    renderRoute("/teacher/classes");
    await screen.findByText("Luyện thi HSA K25");
    fireEvent.change(screen.getByLabelText("Tên lớp"), { target: { value: "10A1" } });
    fireEvent.change(screen.getByLabelText("Mã lớp"), { target: { value: "ten01" } });
    fireEvent.change(screen.getByLabelText("Khối"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo lớp" }));
    await waitFor(() => expect(api.to("POST", "/classes")).toHaveLength(1));
    expect(api.to("POST", "/classes")[0]!.body).toMatchObject({ code: "TEN01", grade: "10" });
  });

  it("creates a class with selfRegister true and uppercases the code", async () => {
    const api = setup();
    api.set("POST /classes", { status: 201, json: cls({ id: "c9" }) });
    renderRoute("/teacher/classes");
    await screen.findByText("Luyện thi HSA K25");
    fireEvent.change(screen.getByLabelText("Tên lớp"), { target: { value: "Luyện thi THPT 2027" } });
    fireEvent.change(screen.getByLabelText("Mã lớp"), { target: { value: "thpt-27" } });
    expect(screen.getByLabelText("Cho học sinh tự đăng ký bằng mã lớp (thầy duyệt)")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Tạo lớp" }));
    await waitFor(() => expect(api.to("POST", "/classes")).toHaveLength(1));
    expect(api.to("POST", "/classes")[0]!.body).toEqual({ name: "Luyện thi THPT 2027", code: "THPT-27", selfRegister: true, grade: null });
  });

  it("shows 'Mã lớp đã tồn tại' on 409", async () => {
    const api = setup();
    api.set("POST /classes", { status: 409, json: { error: "class_code_exists" } });
    renderRoute("/teacher/classes");
    await screen.findByText("Luyện thi HSA K25");
    fireEvent.change(screen.getByLabelText("Tên lớp"), { target: { value: "Lớp" } });
    fireEvent.change(screen.getByLabelText("Mã lớp"), { target: { value: "HSA-K25" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo lớp" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Mã lớp đã tồn tại");
  });

  it("maps invalid_body to Vietnamese without leaking the code", async () => {
    const api = setup();
    api.set("POST /classes", { status: 400, json: { error: "invalid_body" } });
    renderRoute("/teacher/classes");
    await screen.findByText("Luyện thi HSA K25");
    fireEvent.change(screen.getByLabelText("Tên lớp"), { target: { value: "Lớp" } });
    fireEvent.change(screen.getByLabelText("Mã lớp"), { target: { value: "ab" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo lớp" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(/invalid_body/);
    expect(alert).toHaveTextContent("chưa hợp lệ");
  });
});
