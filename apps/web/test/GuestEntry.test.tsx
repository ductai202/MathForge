import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatHmDayMonth } from "../src/lib/format";
import { routes } from "../src/router";
import { guestState, mockApi } from "./helpers";

const BASE = "/public/k/hsa-thang12";

function renderGuest(path = "/k/hsa-thang12?src=fb") {
  const extra: RouteObject[] = [{ path: "/k/:code/result", element: <p>TRANG KẾT QUẢ KHÁCH</p> }];
  const router = createMemoryRouter([...extra, ...routes], { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router };
}

/** Trang làm bài không cần tải xong trong các test này. */
const pendingAttempt = () => new Promise<never>(() => {});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

function fillForm() {
  type("Họ và tên", "Trần Gia Bảo");
  type("Số điện thoại", "0987654321");
  type("Lớp", "12");
  type("Trường", "THPT Mẫu");
}

describe("formatHmDayMonth", () => {
  it("formats in Vietnam time", () => {
    expect(formatHmDayMonth("2026-12-14T14:05:00Z")).toBe("21:05, 14/12");
  });
});

describe("Guest entry /k/:code", () => {
  it("shows the exam info, consent line, and starts with src from the URL", async () => {
    const api = mockApi({
      [`GET ${BASE}`]: { json: guestState() },
      [`POST ${BASE}/start`]: { status: 201, json: { attemptId: "at9", resumed: false } },
      [`GET ${BASE}/attempt`]: pendingAttempt,
    });
    const { router } = renderGuest();
    expect(await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" })).toBeInTheDocument();
    expect(screen.getByText("TOÁN THỰC CHIẾN")).toBeInTheDocument();
    expect(screen.getByText("50 câu")).toBeInTheDocument();
    expect(screen.getByText("75 phút")).toBeInTheDocument();
    expect(screen.getByText("Có điểm ngay")).toBeInTheDocument();
    expect(screen.getByText("Điền thông tin để lưu kết quả và nhận nhận xét từ thầy.")).toBeInTheDocument();
    expect(screen.getByText("Thông tin chỉ dùng để thầy Long liên hệ tư vấn.")).toBeInTheDocument();
    expect(screen.getByText("Mỗi số điện thoại làm được 1 lần với đề này.")).toBeInTheDocument();
    expect(screen.getByLabelText("Số điện thoại")).toHaveAttribute("type", "tel");
    expect(screen.getByLabelText("Số điện thoại")).toHaveAttribute("placeholder", "09xx xxx xxx");
    expect(screen.getByLabelText("Trường")).toHaveAttribute("placeholder", "THPT…");
    expect(screen.getByText(/Đồng hồ chạy ngay khi bấm bắt đầu và/)).toHaveTextContent(
      "Đồng hồ chạy ngay khi bấm bắt đầu và không dừng khi thoát. Bài được tự lưu, mở lại link là làm tiếp.",
    );
    expect(document.querySelector("img")).toHaveAttribute("src", "/logo-ttc.png");

    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12/test"));
    expect(api.to("POST", `${BASE}/start`)).toHaveLength(1);
    expect(api.to("POST", `${BASE}/start`)[0]!.body).toEqual({
      name: "Trần Gia Bảo",
      phone: "0987654321",
      grade: "12",
      school: "THPT Mẫu",
      src: "fb",
    });
    // Không bao giờ đặt SĐT hay tên vào URL.
    const url = router.state.location.pathname + router.state.location.search + router.state.location.hash;
    expect(url).not.toContain("0987654321");
    expect(url).not.toContain("Bảo");
    for (const c of api.calls) {
      expect(c.path + c.search).not.toContain("0987654321");
    }
  });

  it("uses the teacher logo when set", async () => {
    mockApi({ [`GET ${BASE}`]: { json: guestState({ link: { logoUrl: "/api/v1/assets/logo1" } }) } });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    expect(document.querySelector("img")).toHaveAttribute("src", "/api/v1/assets/logo1");
  });

  it("409 already_submitted shows the used page with masked phone and time; callback sends the typed phone", async () => {
    const api = mockApi({
      [`GET ${BASE}`]: { json: guestState() },
      [`POST ${BASE}/start`]: {
        status: 409,
        json: { error: "already_submitted", maskedPhone: "0987 xxx 321", submittedAt: "2026-12-14T14:05:00Z" },
      },
      [`POST ${BASE}/callback`]: { status: 204 },
    });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    expect(await screen.findByRole("heading", { name: "Bạn đã làm đề này rồi" })).toBeInTheDocument();
    expect(screen.getByText(/đã nộp bài lúc 21:05, 14\/12/)).toHaveTextContent(
      "Số 0987 xxx 321 đã nộp bài lúc 21:05, 14/12. Mỗi số điện thoại chỉ làm được 1 lần.",
    );
    expect(screen.queryByText("Xem lại kết quả của tôi")).toBeNull();
    expect(screen.getByText("Muốn học cùng Toán Thực Chiến?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nhận tư vấn lộ trình" }));
    await waitFor(() => expect(api.to("POST", `${BASE}/callback`)).toHaveLength(1));
    expect(api.to("POST", `${BASE}/callback`)[0]!.body).toEqual({ phone: "0987654321" });
    const done = await screen.findByRole("button", { name: "Đã gửi · thầy sẽ gọi lại sớm" });
    expect(done).toBeDisabled();
  });

  it("410 on start shows the expired page", async () => {
    mockApi({
      [`GET ${BASE}`]: { json: guestState() },
      [`POST ${BASE}/start`]: { status: 410, json: { error: "link_used" } },
    });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    expect(await screen.findByRole("heading", { name: "Link này không còn hiệu lực" })).toBeInTheDocument();
    expect(screen.queryByText(/link_used/)).toBeNull();
  });

  it("400 shows an inline message; 429 shows the slow-down message with minutes", async () => {
    const api = mockApi({
      [`GET ${BASE}`]: { json: guestState() },
      [`POST ${BASE}/start`]: { status: 400, json: { error: "invalid_body" } },
    });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Kiểm tra lại họ tên và số điện thoại.");
    expect(screen.queryByText(/invalid_body/)).toBeNull();

    api.set(`POST ${BASE}/start`, { status: 429, json: { error: "too_many_attempts", retryAfterSec: 600 } });
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Bạn thao tác quá nhanh, thử lại sau 10 phút."));
    expect(screen.queryByText(/too_many/)).toBeNull();
  });

  it("blocks an obviously invalid phone or short name without calling start", async () => {
    const api = mockApi({ [`GET ${BASE}`]: { json: guestState() } });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    type("Họ và tên", "B");
    type("Số điện thoại", "123");
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Kiểm tra lại họ tên và số điện thoại.");
    expect(api.to("POST", `${BASE}/start`)).toHaveLength(0);
  });

  it("mine.state = submitted shows the used page with a link to my result; callback needs no phone", async () => {
    const api = mockApi({
      [`GET ${BASE}`]: {
        json: guestState({ mine: { state: "submitted", attemptId: "at9", maskedPhone: "0987 xxx 321", submittedAt: "2026-12-14T14:05:00Z" } }),
      },
      [`POST ${BASE}/callback`]: { status: 204 },
    });
    renderGuest();
    expect(await screen.findByRole("heading", { name: "Bạn đã làm đề này rồi" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Xem lại kết quả của tôi" })).toHaveAttribute("href", "/k/hsa-thang12/result");
    fireEvent.click(screen.getByRole("button", { name: "Nhận tư vấn lộ trình" }));
    await waitFor(() => expect(api.to("POST", `${BASE}/callback`)).toHaveLength(1));
    expect(api.to("POST", `${BASE}/callback`)[0]!.body).toEqual({});
  });

  it("mine.state = in_progress goes straight to the test page", async () => {
    mockApi({
      [`GET ${BASE}`]: { json: guestState({ mine: { state: "in_progress", attemptId: "at9", deadlineAt: "2026-12-14T15:20:00Z" } }) },
      [`GET ${BASE}/attempt`]: pendingAttempt,
    });
    const { router } = renderGuest();
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12/test"));
  });

  it("expired link without mine shows the expired page without the callback button", async () => {
    mockApi({ [`GET ${BASE}`]: { json: guestState({ link: { status: "expired" } }) } });
    renderGuest();
    expect(await screen.findByRole("heading", { name: "Link này không còn hiệu lực" })).toBeInTheDocument();
    expect(
      screen.getByText("Link mời đã được dùng hoặc đã quá hạn. Nếu bạn chưa làm bài, hãy nhắn thầy để nhận link mới."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nhận tư vấn lộ trình" })).toBeNull();
    const zalo = screen.getByRole("link", { name: "Nhắn Zalo thầy Long" });
    expect(zalo).toHaveAttribute("href", "https://zalo.me/0900000000");
    expect(zalo).toHaveAttribute("target", "_blank");
    expect(zalo).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("hides the Zalo button when zaloUrl is null", async () => {
    mockApi({
      [`GET ${BASE}`]: {
        json: guestState({ link: { status: "locked", cta: { title: "t", body: "b", zaloUrl: null, facebookUrl: null } } }),
      },
    });
    renderGuest();
    await screen.findByRole("heading", { name: "Link này không còn hiệu lực" });
    expect(screen.queryByText("Nhắn Zalo thầy Long")).toBeNull();
  });

  it("invite link has no one-per-phone note", async () => {
    mockApi({ [`GET ${BASE}`]: { json: guestState({ link: { kind: "invite" } }) } });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    expect(screen.queryByText("Mỗi số điện thoại làm được 1 lần với đề này.")).toBeNull();
  });

  it("unknown link shows a not-found message without a retry button", async () => {
    mockApi({ [`GET ${BASE}`]: { status: 404, json: { error: "link_not_found" } } });
    renderGuest();
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy link này. Kiểm tra lại đường link thầy gửi.");
    expect(screen.queryByText(/link_not_found/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
  });

  it("410 on the state request renders the expired page, not the retry screen", async () => {
    mockApi({ [`GET ${BASE}`]: { status: 410, json: { error: "link_expired" } } });
    renderGuest();
    expect(await screen.findByRole("heading", { name: "Link này không còn hiệu lực" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
    expect(screen.queryByText(/link_expired/)).toBeNull();
  });

  it("rate limit on load shows minutes and a retry button", async () => {
    const api = mockApi({ [`GET ${BASE}`]: { status: 429, json: { error: "too_many_attempts", retryAfterSec: 61 } } });
    renderGuest();
    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn thao tác quá nhanh, thử lại sau 2 phút.");
    api.set(`GET ${BASE}`, { json: guestState() });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" })).toBeInTheDocument();
  });

  it("ties the inputs to the error text with aria-invalid / aria-describedby", async () => {
    mockApi({ [`GET ${BASE}`]: { json: guestState() } });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    expect(screen.getByLabelText("Họ và tên")).not.toHaveAttribute("aria-invalid");
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    const alert = await screen.findByRole("alert");
    for (const label of ["Họ và tên", "Số điện thoại"]) {
      const input = screen.getByLabelText(label);
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(alert.id);
    }
    expect(screen.getByLabelText("Số điện thoại")).toHaveAccessibleDescription(
      "Mỗi số điện thoại làm được 1 lần với đề này. Kiểm tra lại họ tên và số điện thoại.",
    );
  });
});

describe("Guest entry: this browser already started the link", () => {
  const WARN = "Trình duyệt này đã bắt đầu đề này rồi. Mỗi số điện thoại chỉ làm được 1 lần — nếu bạn đã làm, hãy nhập đúng số điện thoại cũ để làm tiếp hoặc xem lại.";
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it("a successful start stores only the start time (no name or phone)", async () => {
    mockApi({
      [`GET ${BASE}`]: { json: guestState() },
      [`POST ${BASE}/start`]: { status: 201, json: { attemptId: "at9", resumed: false } },
      [`GET ${BASE}/attempt`]: pendingAttempt,
    });
    const { router } = renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    expect(screen.queryByText(WARN)).toBeNull();
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12/test"));
    const raw = localStorage.getItem("ttc:guest-started:hsa-thang12");
    expect(raw).not.toBeNull();
    expect(Object.keys(JSON.parse(raw!))).toEqual(["startedAt"]);
    const all = Object.keys(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`).join("|");
    expect(all).not.toContain("0987654321");
    expect(all).not.toContain("Bảo");
  });

  it("public link with the marker and no mine shows the warning but still allows starting", async () => {
    localStorage.setItem("ttc:guest-started:hsa-thang12", JSON.stringify({ startedAt: "2026-12-14T14:00:00Z" }));
    const api = mockApi({
      [`GET ${BASE}`]: { json: guestState() },
      [`POST ${BASE}/start`]: { status: 200, json: { attemptId: "at9", resumed: true } },
      [`GET ${BASE}/attempt`]: pendingAttempt,
    });
    const { router } = renderGuest();
    expect(await screen.findByText(WARN)).toBeInTheDocument();
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Bắt đầu làm bài" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/k/hsa-thang12/test"));
    expect(api.to("POST", `${BASE}/start`)).toHaveLength(1);
  });

  it("invite link shows no warning even with the marker", async () => {
    localStorage.setItem("ttc:guest-started:hsa-thang12", JSON.stringify({ startedAt: "2026-12-14T14:00:00Z" }));
    mockApi({ [`GET ${BASE}`]: { json: guestState({ link: { kind: "invite" } }) } });
    renderGuest();
    await screen.findByRole("heading", { name: "Đề thử năng lực mẫu" });
    expect(screen.queryByText(WARN)).toBeNull();
  });
});
