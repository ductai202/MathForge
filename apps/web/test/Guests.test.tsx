import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuestListView, GuestRow } from "@ttc/core";
import { mockApi, renderRoute, teacher } from "./helpers";

const row = (o: Partial<GuestRow>): GuestRow => ({
  id: "g1", name: "Trần Gia Bảo", phone: "0987654321", school: "THPT Kim Liên", grade: "12", linkId: "l1", linkName: "Test HSA tháng 12",
  src: null, attemptId: "at1", score: 31, maxScore: 50, startedAt: "2026-12-14T13:50:00Z", submittedAt: "2026-12-14T14:05:00Z",
  status: "wants_callback", callbackRequestedAt: "2026-12-14T14:06:00Z", ...o,
});

const rows: GuestRow[] = [
  row({}),
  row({ id: "g2", name: "Ngô Thảo Vy", phone: "0936112470", school: "THPT Yên Hoà", grade: "11", attemptId: "at2", score: 27.5, status: "new", submittedAt: "2026-12-14T12:22:00Z" }),
  row({ id: "g3", name: "Lý Minh Khôi", phone: "0915803226", school: null, grade: null, attemptId: "at3", score: 40, status: "called_enrolled" }),
  row({ id: "g4", name: "Hoàng Anh Thư", phone: "0978240915", attemptId: null, score: null, submittedAt: null, status: "called_pending" }),
];

const view = (o: Partial<GuestListView> = {}): GuestListView => ({
  total: 189, counts: { all: 189, wants_callback: 12, new: 9 }, page: 1, pageSize: 20, rows, ...o,
});

function setup(v: GuestListView = view()) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /teacher/guests": () => ({ json: v }),
    "GET /guest-links": { json: [{ id: "l1", name: "Test HSA tháng 12" }, { id: "l2", name: "Link B" }] },
    "PATCH /teacher/guests/g1": { json: { ok: true } },
  });
}

afterEach(() => vi.useRealTimers());

describe("Guests page", () => {
  it("renders rows as in the design", async () => {
    setup();
    renderRoute("/teacher/guests");
    expect(await screen.findByRole("heading", { name: "Danh sách khách" })).toBeInTheDocument();
    expect(await screen.findByText("Người đã làm đề qua link khách · 189 người")).toBeInTheDocument();
    expect(await screen.findByText("0987 654 321")).toBeInTheDocument();
    expect(screen.getAllByText("THPT Kim Liên · 12").length).toBeGreaterThan(0);
    expect(screen.getByText("27,5")).toBeInTheDocument();
    expect(screen.getByText("Đang làm")).toBeInTheDocument();
    expect(screen.getAllByText("14/12 21:05").length).toBeGreaterThan(0);
    expect(screen.getByText("14/12 19:22")).toBeInTheDocument();
    expect(screen.getByText("Đã gọi · đăng ký lớp")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Muốn tư vấn (12)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Chưa liên hệ (9)" })).toBeInTheDocument();
    expect(screen.getByText("Trần Gia Bảo").closest("a")).toHaveAttribute("href", "/teacher/attempts/at1");
    expect(screen.getByText("Hoàng Anh Thư").closest("a")).toBeNull();
    expect(screen.getByText("Số điện thoại chỉ thầy xem được. Khách đồng ý cho liên hệ khi bắt đầu làm bài.")).toBeInTheDocument();
    expect(screen.queryByText("‹ Trang trước")).toBeNull();
  });

  it("status chip filters through the API", async () => {
    const api = setup();
    renderRoute("/teacher/guests");
    fireEvent.click(await screen.findByRole("button", { name: "Muốn tư vấn (12)" }));
    await waitFor(() => expect(api.calls.some((c) => c.path === "/teacher/guests" && c.search.includes("status=wants_callback"))).toBe(true));
  });

  it("debounces search by 300 ms", async () => {
    const api = setup();
    renderRoute("/teacher/guests");
    const input = await screen.findByLabelText("Tìm theo tên hoặc số điện thoại");
    expect(input).toHaveAttribute("placeholder", "Tên hoặc số điện thoại");
    await screen.findByText("0987 654 321");
    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: "0987" } });
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(api.calls.some((c) => c.search.includes("q=0987"))).toBe(false);
    await act(async () => { vi.advanceTimersByTime(150); });
    vi.useRealTimers();
    await waitFor(() => expect(api.calls.some((c) => c.path === "/teacher/guests" && c.search.includes("q=0987"))).toBe(true));
  });

  it("opens with the link filter from the query string", async () => {
    const api = setup();
    renderRoute("/teacher/guests?link=l1");
    const select = await screen.findByLabelText("Lọc theo link");
    await waitFor(() => expect(select).toHaveValue("l1"));
    const first = api.calls.find((c) => c.path === "/teacher/guests")!;
    expect(first.search).toContain("link=l1");
    expect(within(select).getByRole("option", { name: "Tất cả link" })).toBeInTheDocument();
  });

  it("marks a guest as called with enrolled", async () => {
    const api = setup();
    renderRoute("/teacher/guests");
    await screen.findByText("Trần Gia Bảo");
    expect(screen.getAllByText("Đánh dấu đã gọi")).toHaveLength(2);
    fireEvent.click(screen.getAllByText("Đánh dấu đã gọi")[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Đăng ký lớp" }));
    await waitFor(() => expect(api.to("PATCH", "/teacher/guests/g1")).toHaveLength(1));
    expect(api.to("PATCH", "/teacher/guests/g1")[0]!.body).toEqual({ status: "called_enrolled" });
    await waitFor(() => expect(api.to("GET", "/teacher/guests").length).toBeGreaterThan(1));
  });

  it("shows pagination when total exceeds page size", async () => {
    const api = setup(view({ total: 45 }));
    renderRoute("/teacher/guests");
    fireEvent.click(await screen.findByText("Trang sau ›"));
    await waitFor(() => expect(api.calls.some((c) => c.search.includes("page=2"))).toBe(true));
  });

  it("resets to page 1 when a filter changes", async () => {
    const api = setup(view({ total: 45, page: 2 }));
    renderRoute("/teacher/guests?page=2");
    fireEvent.click(await screen.findByRole("button", { name: "Chưa liên hệ (9)" }));
    await waitFor(() => expect(api.calls.some((c) => c.search.includes("status=new"))).toBe(true));
    const last = api.to("GET", "/teacher/guests").at(-1)!;
    expect(last.search).toContain("status=new");
    expect(last.search).not.toContain("page=");
  });

  it("marks a guest as called with Chưa chốt", async () => {
    const api = setup();
    renderRoute("/teacher/guests");
    await screen.findByText("Trần Gia Bảo");
    fireEvent.click(screen.getAllByText("Đánh dấu đã gọi")[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Chưa chốt" }));
    await waitFor(() => expect(api.to("PATCH", "/teacher/guests/g1")).toHaveLength(1));
    expect(api.to("PATCH", "/teacher/guests/g1")[0]!.body).toEqual({ status: "called_pending" });
  });

  it("shows a Vietnamese message when the mark-called request fails", async () => {
    const api = setup();
    api.set("PATCH /teacher/guests/g1", { status: 500, json: { error: "internal" } });
    renderRoute("/teacher/guests");
    await screen.findByText("Trần Gia Bảo");
    fireEvent.click(screen.getAllByText("Đánh dấu đã gọi")[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Đăng ký lớp" }));
    expect(await screen.findByText(/Không cập nhật được trạng thái\. Máy chủ đang gặp sự cố/)).toBeInTheDocument();
    expect(screen.queryByText(/internal/)).toBeNull();
  });

  it("shows an error (not raw codes) for an unknown ?link= id", async () => {
    const api = setup();
    api.set("GET /teacher/guests", { status: 404, json: { error: "not_found" } });
    renderRoute("/teacher/guests?link=zzz");
    expect(await screen.findByText(/Không tải được danh sách khách\. Không tìm thấy dữ liệu này/)).toBeInTheDocument();
    expect(screen.queryByText(/not_found/)).toBeNull();
  });

  it("a status chip clicked during the search debounce is kept when the search fires", async () => {
    const api = setup();
    renderRoute("/teacher/guests");
    const input = await screen.findByLabelText("Tìm theo tên hoặc số điện thoại");
    await screen.findByText("0987 654 321");
    fireEvent.change(input, { target: { value: "Bảo" } });
    fireEvent.click(screen.getByRole("button", { name: "Muốn tư vấn (12)" }));
    await waitFor(() => {
      const last = api.to("GET", "/teacher/guests").at(-1)!;
      expect(last.search).toContain("q=B");
    });
    const last = api.to("GET", "/teacher/guests").at(-1)!;
    expect(last.search).toContain("status=wants_callback");
  });

  it("renders HTML in a guest name as plain text", async () => {
    setup(view({ rows: [row({ name: "<img src=x onerror=alert(1)>" })] }));
    renderRoute("/teacher/guests");
    expect(await screen.findByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(document.querySelector("table img")).toBeNull();
  });
});

describe("Guests page: Xuất Excel", () => {
  let blobs: Blob[];
  let revoked: string[];
  beforeEach(() => {
    blobs = [];
    revoked = [];
    Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), "blob:g"), revokeObjectURL: (u: string) => void revoked.push(u) });
  });

  it("is a real link carrying the current filters (not the page)", async () => {
    setup();
    renderRoute("/teacher/guests?link=l1&status=wants_callback&q=nam&page=2");
    const a = await screen.findByRole("link", { name: "Xuất Excel" });
    const href = a.getAttribute("href")!;
    expect(href).toContain("/teacher/guests/export?");
    const qs = new URLSearchParams(href.split("?")[1]);
    expect(qs.get("format")).toBe("xlsx");
    expect(qs.get("link")).toBe("l1");
    expect(qs.get("status")).toBe("wants_callback");
    expect(qs.get("q")).toBe("nam");
    expect(qs.has("page")).toBe(false);
  });

  it("without filters the href is just format=xlsx", async () => {
    setup();
    renderRoute("/teacher/guests");
    const a = await screen.findByRole("link", { name: "Xuất Excel" });
    expect(a.getAttribute("href")).toMatch(/\/teacher\/guests\/export\?format=xlsx$/);
  });

  it("downloads with the server filename and revokes the URL after 10 s", async () => {
    const api = setup();
    api.set("GET /teacher/guests/export", () =>
      new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="khach-20261218.xlsx"; filename*=UTF-8''khach-20261218.xlsx`,
        },
      }),
    );
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      if (this.download) names.push(this.download);
    });
    renderRoute("/teacher/guests?status=new");
    await screen.findByText("Trần Gia Bảo");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByRole("link", { name: "Xuất Excel" }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(api.to("GET", "/teacher/guests/export")[0]!.search).toBe("?status=new&format=xlsx");
    expect(names).toContain("khach-20261218.xlsx");
    expect(revoked).toHaveLength(0);
    vi.advanceTimersByTime(10_000);
    expect(revoked).toEqual(["blob:g"]);
    click.mockRestore();
  });

  it.each([
    [404, "not_found", /Không tìm thấy/],
    [429, "too_many", /quá nhanh/],
    [500, "server_error", /Máy chủ đang gặp sự cố/],
  ])("shows a Vietnamese message and saves nothing on %i", async (status, error, msg) => {
    const api = setup();
    api.set("GET /teacher/guests/export", { status, json: { error } });
    renderRoute("/teacher/guests");
    await screen.findByText("Trần Gia Bảo");
    fireEvent.click(screen.getByRole("link", { name: "Xuất Excel" }));
    expect(await screen.findByText(msg)).toBeInTheDocument();
    expect(blobs).toHaveLength(0);
  });

  it("never saves a 200 JSON body as a file", async () => {
    const api = setup();
    api.set("GET /teacher/guests/export", () => new Response(JSON.stringify({ error: "oops" }), { status: 200, headers: { "Content-Type": "application/json" } }));
    renderRoute("/teacher/guests");
    await screen.findByText("Trần Gia Bảo");
    fireEvent.click(screen.getByRole("link", { name: "Xuất Excel" }));
    expect(await screen.findByText(/Không tải được file/)).toBeInTheDocument();
    expect(blobs).toHaveLength(0);
  });
});
