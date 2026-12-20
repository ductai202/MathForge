import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClassDetail, ClassMember } from "@ttc/core";
import { mockApi, renderRoute, teacher } from "./helpers";

const mem = (o: Partial<ClassMember> = {}): ClassMember => ({
  userId: "u-anh", name: "Nguyễn Minh Anh", username: "TTC-0001", phone: "0912345678", school: null, grade: null,
  status: "active", lastLoginAt: new Date().toISOString(), requestedAt: "2026-12-01T00:00:00Z",
  submittedCount: 14, avg10: 7.6, resetRequested: false, ...o,
});

const detail = (): ClassDetail => ({
  class: { id: "c1", name: "Luyện thi HSA K25", code: "HSA-K25", selfRegister: true, archivedAt: null, studentCount: 3, pendingCount: 2, openAssignments: 1, avg10: 7.1, grade: null },
  members: [
    mem(),
    mem({ userId: "u-huy", name: "Trần Quốc Huy", username: "TTC-0118", phone: null, resetRequested: true, submittedCount: 12, avg10: 8.2 }),
    mem({ userId: "u-thang", name: "Vũ Đức Thắng", username: "TTC-0131", phone: null, lastLoginAt: null, submittedCount: 0, avg10: null }),
  ],
  pending: [
    mem({ userId: "u-nam", name: "Lê Hoàng Nam", phone: "0903123118", school: "THPT Chu Văn An", grade: "12", status: "pending" }),
    mem({ userId: "u-ha", name: "Phạm Thu Hà", phone: "0985123402", school: "THPT Việt Đức", grade: "12", status: "pending" }),
  ],
});

function setup() {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /classes/c1": { json: detail() },
    "GET /classes/c1/assignments": { json: [] },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Teacher ClassDetail", () => {
  it("has an Xuất danh sách link to the roster export", async () => {
    setup();
    renderRoute("/teacher/classes/c1");
    expect(await screen.findByRole("link", { name: "Xuất danh sách" })).toHaveAttribute("href", "/api/v1/classes/c1/export?format=xlsx");
  });

  it("links each student name to the student statistics page", async () => {
    setup();
    renderRoute("/teacher/classes/c1");
    expect(await screen.findByRole("link", { name: "Nguyễn Minh Anh" })).toHaveAttribute("href", "/teacher/students/u-anh");
  });

  it("shows the header, pending block and student table", async () => {
    setup();
    renderRoute("/teacher/classes/c1");
    expect(await screen.findByRole("heading", { name: "Luyện thi HSA K25" })).toBeInTheDocument();
    expect(screen.getByText(/HSA-K25/)).toBeInTheDocument();
    expect(screen.getByText(/3 học sinh · tự đăng ký: bật/)).toBeInTheDocument();
    expect(screen.getByText("2 học sinh xin vào lớp")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Duyệt tất cả 2 ›" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nhập danh sách từ Excel" })).toBeInTheDocument();
    const table = screen.getByRole("table");
    for (const h of ["Học sinh", "Đăng nhập", "Bài đã nộp", "Điểm TB", "Hoạt động", "Thao tác"]) {
      expect(within(table).getByRole("columnheader", { name: h })).toBeInTheDocument();
    }
    expect(within(table).getByText("7,6")).toBeInTheDocument();
    expect(within(table).getAllByText("Hôm nay").length).toBeGreaterThan(0);
    expect(within(table).getByText("Chưa đăng nhập")).toBeInTheDocument();
    expect(within(table).getByText("0912 345 678")).toBeInTheDocument();
  });

  it("approve calls the endpoint with the right userId", async () => {
    const api = setup();
    api.set("POST /classes/c1/members/u-ha/approve", { status: 204 });
    renderRoute("/teacher/classes/c1");
    const row = (await screen.findByText("Phạm Thu Hà")).closest("div")!;
    fireEvent.click(within(row).getByRole("button", { name: "Duyệt" }));
    await waitFor(() => expect(api.to("POST", "/classes/c1/members/u-ha/approve")).toHaveLength(1));
    expect(api.to("POST", "/classes/c1/members/u-nam/approve")).toHaveLength(0);
  });

  it("reject and approve-all hit their endpoints", async () => {
    const api = setup();
    api.set("POST /classes/c1/members/u-nam/reject", { status: 204 });
    api.set("POST /classes/c1/approve-all", { json: { approved: 2 } });
    renderRoute("/teacher/classes/c1");
    const row = (await screen.findByText("Lê Hoàng Nam")).closest("div")!;
    fireEvent.click(within(row).getByRole("button", { name: "Từ chối" }));
    await waitFor(() => expect(api.to("POST", "/classes/c1/members/u-nam/reject")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Duyệt tất cả 2 ›" }));
    await waitFor(() => expect(api.to("POST", "/classes/c1/approve-all")).toHaveLength(1));
  });

  it("reset password shows the temporary password once, with copy and no crash if clipboard fails", async () => {
    const api = setup();
    api.set("POST /students/u-anh/reset-password", { json: { tempPassword: "k7m2pq9x" } });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) }, configurable: true });
    renderRoute("/teacher/classes/c1");
    const row = (await screen.findByText("Nguyễn Minh Anh")).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Đặt lại mật khẩu" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Đặt lại" }));
    const dlg = await screen.findByRole("dialog", { name: "Mật khẩu tạm" });
    expect(within(dlg).getByText("k7m2pq9x")).toBeInTheDocument();
    expect(within(dlg).getByText(/Mật khẩu tạm:/)).toBeInTheDocument();
    expect(within(dlg).getByText(/Chỉ hiện một lần/)).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("button", { name: "Sao chép" }));
    expect(await within(dlg).findByText(/Không sao chép tự động được/)).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("k7m2pq9x")).toBeNull();
  });

  it("asks for confirmation naming the student before resetting; Huỷ does nothing", async () => {
    const api = setup();
    api.set("POST /students/u-anh/reset-password", { json: { tempPassword: "k7m2pq9x" } });
    const { queryClient } = renderRoute("/teacher/classes/c1");
    const row = (await screen.findByText("Nguyễn Minh Anh")).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Đặt lại mật khẩu" }));
    let dlg = await screen.findByRole("dialog");
    expect(dlg).toHaveTextContent("Đặt lại mật khẩu cho Nguyễn Minh Anh? Mật khẩu cũ sẽ không dùng được và em sẽ bị đăng xuất khỏi mọi thiết bị.");
    expect(api.to("POST", "/students/u-anh/reset-password")).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.to("POST", "/students/u-anh/reset-password")).toHaveLength(0);
    fireEvent.click(within(row).getByRole("button", { name: "Đặt lại mật khẩu" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Đặt lại" }));
    dlg = await screen.findByRole("dialog", { name: "Mật khẩu tạm" });
    expect(api.to("POST", "/students/u-anh/reset-password")).toHaveLength(1);
    fireEvent.click(within(dlg).getByRole("button", { name: "Đóng" }));
    // mật khẩu tạm không còn nằm trong cache mutation
    await waitFor(() => expect(JSON.stringify(queryClient.getMutationCache().getAll().map((m) => m.state.data))).not.toContain("k7m2pq9x"));
  });

  it("masks pending phone numbers like the design", async () => {
    setup();
    renderRoute("/teacher/classes/c1");
    expect(await screen.findByText(/0903 xxx 118/)).toBeInTheDocument();
    expect(screen.queryByText(/0903 123 118/)).toBeNull();
  });

  it("labels reset actions by state", async () => {
    setup();
    renderRoute("/teacher/classes/c1");
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("button", { name: "Xin đặt lại MK" })).toBeInTheDocument();
    expect(within(table).getByRole("button", { name: "Cấp lại mật khẩu tạm" })).toBeInTheDocument();
    expect(within(table).getByRole("button", { name: "Đặt lại mật khẩu" })).toBeInTheDocument();
  });

  it("issues an account and shows the student code and temp password", async () => {
    const api = setup();
    api.set("POST /classes/c1/students", { status: 201, json: { userId: "u-new", username: "TTC-0003", tempPassword: "abcd2345" } });
    renderRoute("/teacher/classes/c1");
    fireEvent.click(await screen.findByRole("button", { name: "+ Cấp tài khoản" }));
    fireEvent.change(screen.getByLabelText("Họ tên"), { target: { value: "Bùi Văn C" } });
    fireEvent.change(screen.getByLabelText("SĐT"), { target: { value: "0912 345 999" } });
    fireEvent.change(screen.getByLabelText("Trường"), { target: { value: "THPT A" } });
    fireEvent.change(screen.getByLabelText("Lớp"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Cấp tài khoản" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("TTC-0003")).toBeInTheDocument();
    expect(within(dlg).getByText("abcd2345")).toBeInTheDocument();
    expect(api.to("POST", "/classes/c1/students")[0]!.body).toEqual({ name: "Bùi Văn C", phone: "0912 345 999", school: "THPT A", grade: "12" });
  });

  it("maps phone_exists to Vietnamese", async () => {
    const api = setup();
    api.set("POST /classes/c1/students", { status: 409, json: { error: "phone_exists" } });
    renderRoute("/teacher/classes/c1");
    fireEvent.click(await screen.findByRole("button", { name: "+ Cấp tài khoản" }));
    fireEvent.change(screen.getByLabelText("Họ tên"), { target: { value: "Bùi Văn C" } });
    fireEvent.click(screen.getByRole("button", { name: "Cấp tài khoản" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Số điện thoại đã được dùng");
    expect(alert.textContent).not.toMatch(/phone_exists/);
  });

  it("shows not-found in Vietnamese", async () => {
    mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /classes/zz": { status: 404, json: { error: "not_found" } } });
    renderRoute("/teacher/classes/zz");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Không tìm thấy");
    expect(alert.textContent).not.toMatch(/not_found/);
  });
});
