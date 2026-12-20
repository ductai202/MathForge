import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guestState, mockApi, renderRoute } from "./helpers";

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const CONFIG = { "GET /public/config": { json: { zaloUrl: null, turnstileSiteKey: "site-key" } } };
const GUEST = "/public/k/hsa-thang12";
const WAIT = "Hãy chờ ô xác minh “không phải robot” chạy xong rồi bấm lại.";

type Options = { sitekey: string; callback: (t: string) => void; "expired-callback": () => void };

/** Giả script của Cloudflare: giữ lại các tuỳ chọn để test tự "giải" thử thách. */
function fakeWidget() {
  const w = { options: null as Options | null, reset: vi.fn(), remove: vi.fn() };
  window.turnstile = { render: (_el, o) => ((w.options = o as Options), "w1"), reset: w.reset, remove: w.remove };
  return w;
}
afterEach(() => {
  delete window.turnstile;
});

function fillRegister() {
  type("Mã lớp", "HSA-K25");
  type("Họ và tên", "Nguyễn Minh Anh");
  type("Số điện thoại (dùng để đăng nhập)", "0912345678");
  type("Mật khẩu", "abcdefgh");
}
const send = () => fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu vào lớp" }));

describe("Turnstile on public forms", () => {
  it("register: waits for the challenge, then sends the token", async () => {
    const w = fakeWidget();
    const api = mockApi({ ...CONFIG, "POST /auth/register": { status: 201, json: { status: "pending" } } });
    renderRoute("/register");
    await waitFor(() => expect(w.options?.sitekey).toBe("site-key"));
    fillRegister();
    send();
    expect(await screen.findByText(WAIT)).toBeInTheDocument();
    expect(api.to("POST", "/auth/register")).toHaveLength(0);

    act(() => w.options!.callback("tok-1"));
    send();
    await waitFor(() => expect(api.to("POST", "/auth/register")).toHaveLength(1));
    expect(api.to("POST", "/auth/register")[0]!.body).toMatchObject({ turnstileToken: "tok-1" });
  });

  it("register: a token is single use, so the widget resets after a server error", async () => {
    const w = fakeWidget();
    const api = mockApi({ ...CONFIG, "POST /auth/register": { status: 409, json: { error: "phone_exists" } } });
    renderRoute("/register");
    await waitFor(() => expect(w.options).not.toBeNull());
    act(() => w.options!.callback("tok-1"));
    fillRegister();
    send();
    await waitFor(() => expect(w.reset).toHaveBeenCalledWith("w1"));
    send();
    expect(await screen.findByText(WAIT)).toBeInTheDocument();
    expect(api.to("POST", "/auth/register")).toHaveLength(1);
  });

  it("register: explains a rejected challenge", async () => {
    const w = fakeWidget();
    mockApi({ ...CONFIG, "POST /auth/register": { status: 403, json: { error: "captcha_failed" } } });
    renderRoute("/register");
    await waitFor(() => expect(w.options).not.toBeNull());
    act(() => w.options!.callback("tok-1"));
    fillRegister();
    send();
    expect(await screen.findByText("Chưa xác minh được bạn không phải robot. Hãy thử lại.")).toBeInTheDocument();
  });

  it("guest entry: shows the widget and sends the token with start", async () => {
    const w = fakeWidget();
    const api = mockApi({
      ...CONFIG,
      [`GET ${GUEST}`]: { json: guestState() },
      [`POST ${GUEST}/start`]: { status: 201, json: { attemptId: "a1", resumed: false } },
      [`GET ${GUEST}/attempt`]: () => new Promise<never>(() => {}),
    });
    renderRoute("/k/hsa-thang12");
    await waitFor(() => expect(w.options).not.toBeNull());
    type("Họ và tên", "Trần Gia Bảo");
    type("Số điện thoại", "0987654321");
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    expect(await screen.findByText(WAIT)).toBeInTheDocument();
    act(() => w.options!.callback("tok-9"));
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    await waitFor(() => expect(api.to("POST", `${GUEST}/start`)).toHaveLength(1));
    expect(api.to("POST", `${GUEST}/start`)[0]!.body).toMatchObject({ turnstileToken: "tok-9" });
  });
});
