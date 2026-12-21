import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, stubViewport, student } from "./helpers";

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

function login(user = "TTC-0001", pw = "matkhau123") {
  type("Số điện thoại hoặc mã học sinh", user);
  type("Mật khẩu", pw);
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
}

describe("Login routing", () => {
  it("shows the register and forgot links", () => {
    mockApi();
    renderRoute("/login");
    expect(screen.getByText("Quên mật khẩu?")).toHaveAttribute("href", "/forgot");
    expect(screen.getByText("Đăng ký vào lớp")).toHaveAttribute("href", "/register");
  });

  it("student goes to /", async () => {
    mockApi({ "POST /auth/login": { json: { user: student } }, "GET /auth/me": { json: { user: student } } });
    const { router } = renderRoute("/login");
    login();
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(await screen.findByRole("navigation", { name: "Điều hướng chính" })).toBeInTheDocument();
  });

  it("mustChangePassword goes to /change-password", async () => {
    const u = { ...student, mustChangePassword: true };
    mockApi({ "POST /auth/login": { json: { user: u } }, "GET /auth/me": { json: { user: u } } });
    const { router } = renderRoute("/login");
    login();
    await waitFor(() => expect(router.state.location.pathname).toBe("/change-password"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Đặt mật khẩu của bạn" })).toBeInTheDocument());
  });

  it("403 pending_approval shows the Pending screen", async () => {
    mockApi({ "POST /auth/login": { status: 403, json: { error: "pending_approval" } } });
    const { router } = renderRoute("/login");
    login();
    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Đã gửi yêu cầu" })).toBeInTheDocument());
  });
});

it("keeps the centred phone frame on desktop for login", async () => {
  stubViewport(1280);
  mockApi();
  const { container } = renderRoute("/login");
  expect(await screen.findByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
  expect(container.querySelector(".sm\\:max-w-\\[390px\\]")).not.toBeNull();
  expect(container.querySelector('[data-layout="desktop"]')).toBeNull();
});

describe("Register", () => {
  it("goes to login with a notice when auto-approved", async () => {
    mockApi({
      "GET /public/classes/HSA-K25": { json: { name: "Luyện thi HSA K25", teacherName: "Thầy Long" } },
      "POST /auth/register": { status: 201, json: { status: "active" } },
    });
    const { router } = renderRoute("/register");
    type("Mã lớp", "hsa-k25");
    type("Họ và tên", "Nguyễn Minh Anh");
    type("Số điện thoại (dùng để đăng nhập)", "0912 345 678");
    type("Mật khẩu", "abcdefgh");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu vào lớp" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(await screen.findByText("Đã vào lớp. Đăng nhập để bắt đầu.")).toBeInTheDocument();
    // Thông báo vẫn hiện nhưng đã bị xoá khỏi history state.
    await waitFor(() => expect(router.state.location.state).toBeNull());
    expect(screen.getByText("Đã vào lớp. Đăng nhập để bắt đầu.")).toBeInTheDocument();
  });

  it("looks up the class on blur and submits to Pending", async () => {
    const api = mockApi({
      "GET /public/classes/HSA-K25": { json: { name: "Luyện thi HSA K25", teacherName: "Thầy Long" } },
      "POST /auth/register": { status: 201, json: { status: "pending" } },
    });
    const { router } = renderRoute("/register");
    type("Mã lớp", "hsa-k25");
    fireEvent.blur(screen.getByLabelText("Mã lớp"));
    expect(await screen.findByText("✓ Luyện thi HSA K25 · Thầy Long")).toBeInTheDocument();
    expect(api.to("GET", "/public/classes/HSA-K25")).toHaveLength(1);

    type("Họ và tên", "Nguyễn Minh Anh");
    type("Số điện thoại (dùng để đăng nhập)", "0912 345 678");
    type("Trường", "THPT Kim Liên");
    type("Mật khẩu", "abcdefgh");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu vào lớp" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/pending"));
    expect(api.to("POST", "/auth/register")[0]!.body).toEqual({
      classCode: "HSA-K25",
      name: "Nguyễn Minh Anh",
      phone: "0912 345 678",
      grade: "12",
      school: "THPT Kim Liên",
      password: "abcdefgh",
    });
    expect(await screen.findByText("Luyện thi HSA K25")).toBeInTheDocument();
  });

  it("shows the phone_exists message", async () => {
    mockApi({ "POST /auth/register": { status: 409, json: { error: "phone_exists" } } });
    renderRoute("/register");
    type("Mã lớp", "HSA-K25");
    type("Họ và tên", "A");
    type("Số điện thoại (dùng để đăng nhập)", "0912345678");
    type("Mật khẩu", "abcdefgh");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu vào lớp" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Số điện thoại đã có tài khoản. Hãy đăng nhập rồi tham gia lớp bằng mã trong mục Tài khoản.",
    );
  });
});

describe("ChangePassword", () => {
  const forced = { ...student, mustChangePassword: true };

  it("does not call the API when the two fields differ", async () => {
    const api = mockApi({ "GET /auth/me": { json: { user: forced } } });
    renderRoute("/change-password");
    await screen.findByLabelText("Mật khẩu mới");
    type("Mật khẩu mới", "minhanh2008");
    type("Nhập lại mật khẩu mới", "khac12345");
    fireEvent.click(screen.getByRole("button", { name: "Lưu và tiếp tục" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Hai mật khẩu không khớp");
    expect(api.to("POST", "/auth/change-password")).toHaveLength(0);
  });

  it("rejects short passwords locally", async () => {
    const api = mockApi({ "GET /auth/me": { json: { user: forced } } });
    renderRoute("/change-password");
    await screen.findByLabelText("Mật khẩu mới");
    type("Mật khẩu mới", "abc");
    type("Nhập lại mật khẩu mới", "abc");
    fireEvent.click(screen.getByRole("button", { name: "Lưu và tiếp tục" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("tối thiểu 8 ký tự");
    expect(api.to("POST", "/auth/change-password")).toHaveLength(0);
  });

  it("saves then goes to /", async () => {
    let me = forced;
    const api = mockApi({
      "GET /auth/me": () => ({ json: { user: me } }),
      "POST /auth/change-password": () => {
        me = { ...me, mustChangePassword: false };
        return { status: 204 };
      },
    });
    const { router } = renderRoute("/change-password");
    await screen.findByLabelText("Mật khẩu mới");
    expect(screen.queryByLabelText("Mật khẩu hiện tại")).toBeNull();
    type("Mật khẩu mới", "minhanh2008");
    type("Nhập lại mật khẩu mới", "minhanh2008");
    fireEvent.click(screen.getByRole("button", { name: "Lưu và tiếp tục" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(api.to("POST", "/auth/change-password")[0]!.body).toEqual({ newPassword: "minhanh2008" });
  });

  it("asks for the current password when not forced", async () => {
    const api = mockApi({ "GET /auth/me": { json: { user: student } }, "POST /auth/change-password": { status: 204 } });
    renderRoute("/change-password");
    await screen.findByLabelText("Mật khẩu hiện tại");
    type("Mật khẩu hiện tại", "cu12345678");
    type("Mật khẩu mới", "minhanh2008");
    type("Nhập lại mật khẩu mới", "minhanh2008");
    fireEvent.click(screen.getByRole("button", { name: "Lưu và tiếp tục" }));
    await waitFor(() => expect(api.to("POST", "/auth/change-password")).toHaveLength(1));
    expect(api.to("POST", "/auth/change-password")[0]!.body).toEqual({ currentPassword: "cu12345678", newPassword: "minhanh2008" });
  });
});

describe("Forgot and Pending", () => {
  it("submits phone and shows Đã gửi.", async () => {
    const api = mockApi({ "POST /auth/forgot": { status: 204 } });
    renderRoute("/forgot");
    type("Số điện thoại đã đăng ký", "0912 345 678");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu cho thầy" }));
    expect(await screen.findByText("Đã gửi.")).toBeInTheDocument();
    expect(api.to("POST", "/auth/forgot")[0]!.body).toEqual({ phone: "0912 345 678" });
  });

  it("hides the Zalo button without zaloUrl", async () => {
    const api = mockApi({ "GET /public/config": { json: { zaloUrl: null } } });
    renderRoute("/pending");
    await waitFor(() => expect(api.to("GET", "/public/config")).toHaveLength(1));
    expect(screen.queryByText("Nhắn thầy qua Zalo")).toBeNull();
  });

  it("shows the Zalo button with zaloUrl on Pending and Forgot", async () => {
    mockApi({ "GET /public/config": { json: { zaloUrl: "https://zalo.me/x" } } });
    const a = renderRoute("/pending");
    expect(await screen.findByText("Nhắn thầy qua Zalo")).toHaveAttribute("href", "https://zalo.me/x");
    a.unmount();
    renderRoute("/forgot");
    expect(await screen.findByText("Nhắn thầy qua Zalo")).toBeInTheDocument();
  });
});


describe("error mapping", () => {
  const fillRegister = () => {
    type("Mã lớp", "HSA-K25");
    type("Họ và tên", "A");
    type("Số điện thoại (dùng để đăng nhập)", "0912345678");
    type("Mật khẩu", "abcdefgh");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu vào lớp" }));
  };

  it("blur: 404 not found, 403 closed, other error", async () => {
    const api = mockApi({ "GET /public/classes/X1": { status: 404, json: { error: "class_not_found" } } });
    renderRoute("/register");
    type("Mã lớp", "x1");
    fireEvent.blur(screen.getByLabelText("Mã lớp"));
    expect(await screen.findByText("Không tìm thấy lớp với mã này")).toBeInTheDocument();
    api.set("GET /public/classes/X1", { status: 403, json: { error: "registration_closed" } });
    fireEvent.blur(screen.getByLabelText("Mã lớp"));
    expect(await screen.findByText(/đang đóng đăng ký/)).toBeInTheDocument();
    api.set("GET /public/classes/X1", { status: 500, text: "boom" });
    fireEvent.blur(screen.getByLabelText("Mã lớp"));
    expect(await screen.findByText("Không kiểm tra được mã lớp. Thử lại sau.")).toBeInTheDocument();
  });

  it.each([
    [404, "class_not_found", "Không tìm thấy lớp với mã này"],
    [403, "registration_closed", "Lớp này đang đóng đăng ký. Hãy nhắn thầy để được thêm vào lớp."],
    [400, "weak_password", "Mật khẩu cần từ 8 đến 128 ký tự."],
    [400, "invalid_body", "Thông tin chưa hợp lệ. Hãy kiểm tra lại số điện thoại và các ô đã nhập."],
  ])("register submit %i %s", async (status, error, msg) => {
    mockApi({ "POST /auth/register": { status, json: { error } } });
    renderRoute("/register");
    fillRegister();
    expect(await screen.findByRole("alert")).toHaveTextContent(msg);
  });

  it("change-password maps weak_password and invalid_credentials", async () => {
    const api = mockApi({
      "GET /auth/me": { json: { user: student } },
      "POST /auth/change-password": { status: 400, json: { error: "weak_password" } },
    });
    renderRoute("/change-password");
    await screen.findByLabelText("Mật khẩu hiện tại");
    type("Mật khẩu hiện tại", "cu12345678");
    type("Mật khẩu mới", "minhanh2008");
    type("Nhập lại mật khẩu mới", "minhanh2008");
    fireEvent.click(screen.getByRole("button", { name: "Lưu và tiếp tục" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Mật khẩu cần từ 8 đến 128 ký tự.");
    api.set("POST /auth/change-password", { status: 401, json: { error: "invalid_credentials" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu và tiếp tục" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Mật khẩu hiện tại không đúng"));
  });

  it("change-password shows retry when /auth/me fails (non-401)", async () => {
    mockApi({ "GET /auth/me": { status: 500, text: "boom" } });
    renderRoute("/change-password");
    expect(await screen.findByRole("button", { name: "Thử lại" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Mật khẩu mới")).toBeNull();
  });

  it("forgot with empty phone shows a message and does not call the API", async () => {
    const api = mockApi();
    renderRoute("/forgot");
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu cho thầy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nhập số điện thoại đã đăng ký.");
    expect(api.to("POST", "/auth/forgot")).toHaveLength(0);
  });

  it("login shows invalid credentials message", async () => {
    mockApi({ "POST /auth/login": { status: 401, json: { error: "invalid_credentials" } } });
    renderRoute("/login");
    login();
    expect(await screen.findByRole("alert")).toHaveTextContent("Sai tên đăng nhập hoặc mật khẩu");
  });
});
