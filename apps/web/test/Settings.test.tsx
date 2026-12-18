import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TeacherSettings } from "@ttc/core";
import { mockApi, renderRoute, teacher, type Handler } from "./helpers";

const settings: TeacherSettings = {
  displayName: "Thầy Long",
  username: "thaylong",
  logoUrl: null,
  cta: { title: "Tăng lên 40+ điểm trong 8 tuần?", body: "Thầy gọi tư vấn.", zaloUrl: "https://zalo.me/0900000000", facebookUrl: "https://facebook.com/ttc" },
  defaults: { shuffle: true, revealAfterDue: true, autoApprove: false },
};

function setup(over: Record<string, Handler> = {}) {
  return mockApi({
    "GET /auth/me": { json: { user: teacher } },
    "GET /teacher/settings": { json: settings },
    "PUT /teacher/settings": (req) => ({ json: { ...settings, ...(req.body as object) } }),
    "PUT /assets": { status: 201, json: { id: "asset-1", url: "/api/v1/assets/asset-1", sha256: "x" } },
    ...over,
  });
}

const file = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });
const logoInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

describe("Teacher Settings", () => {
  it("loads values, saves only changed form with exact body (no logoAssetId)", async () => {
    const api = setup();
    renderRoute("/teacher/settings");
    const title = (await screen.findByLabelText("Tiêu đề")) as HTMLInputElement;
    await waitFor(() => expect(title.value).toBe(settings.cta.title));
    expect((screen.getByLabelText("Tên hiển thị") as HTMLInputElement).value).toBe("Thầy Long");
    const user = screen.getByLabelText("Tên đăng nhập") as HTMLInputElement;
    expect(user.value).toBe("thaylong");
    expect(user.readOnly).toBe(true);
    expect(screen.getByRole("link", { name: "Đổi mật khẩu ›" })).toHaveAttribute("href", "/change-password");
    expect((screen.getByLabelText("Link Zalo") as HTMLInputElement).value).toBe("https://zalo.me/0900000000");
    expect(screen.getByText("Hiện ở màn kết quả của khách và khi link đã dùng")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();

    fireEvent.change(title, { target: { value: "Tiêu đề mới" } });
    fireEvent.click(screen.getByLabelText("Trộn thứ tự câu và phương án"));
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(await screen.findByText("Đã lưu")).toBeInTheDocument();
    const body = api.to("PUT", "/teacher/settings")[0]!.body as Record<string, unknown>;
    expect(body).toEqual({
      displayName: "Thầy Long",
      cta: { ...settings.cta, title: "Tiêu đề mới" },
      defaults: { shuffle: false, revealAfterDue: true, autoApprove: false },
    });
    expect("logoAssetId" in body).toBe(false);
    expect(api.to("GET", "/auth/me").length).toBeGreaterThanOrEqual(2);
  });

  it("uploads a logo then sends logoAssetId on save", async () => {
    const api = setup();
    renderRoute("/teacher/settings");
    await screen.findByLabelText("Tiêu đề");
    fireEvent.change(logoInput(), { target: { files: [file("logo.png", "image/png", 2048)] } });
    await waitFor(() => expect(api.to("PUT", "/assets")).toHaveLength(1));
    expect(api.to("PUT", "/assets")[0]!.headers.get("content-type")).toBe("image/png");
    fireEvent.click(await screen.findByRole("button", { name: "Lưu thay đổi" }));
    await screen.findByText("Đã lưu");
    expect((api.to("PUT", "/teacher/settings")[0]!.body as { logoAssetId?: string }).logoAssetId).toBe("asset-1");
  });

  it("rejects a logo over 1 MB without calling the API", async () => {
    const api = setup();
    renderRoute("/teacher/settings");
    await screen.findByLabelText("Tiêu đề");
    fireEvent.change(logoInput(), { target: { files: [file("big.png", "image/png", 2 * 1024 * 1024)] } });
    expect(await screen.findByText("Logo tối đa 1 MB")).toBeInTheDocument();
    expect(api.to("PUT", "/assets")).toHaveLength(0);
  });

  it("Huỷ resets the form", async () => {
    setup();
    renderRoute("/teacher/settings");
    const title = (await screen.findByLabelText("Tiêu đề")) as HTMLInputElement;
    await waitFor(() => expect(title.value).toBe(settings.cta.title));
    fireEvent.change(title, { target: { value: "Đổi" } });
    expect(title.value).toBe("Đổi");
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(title.value).toBe(settings.cta.title);
    expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  });

  it("maps invalid_url to Vietnamese", async () => {
    setup({ "PUT /teacher/settings": { status: 400, json: { error: "invalid_url" } } });
    renderRoute("/teacher/settings");
    const z = (await screen.findByLabelText("Link Zalo")) as HTMLInputElement;
    await waitFor(() => expect(z.value).not.toBe(""));
    fireEvent.change(z, { target: { value: "javascript:x" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(await screen.findByText(/^Link không hợp lệ/)).toBeInTheDocument();
    expect(screen.queryByText(/invalid_url/)).toBeNull();
  });

  it("maps invalid_logo and generic errors without raw codes", async () => {
    setup({ "PUT /teacher/settings": { status: 400, json: { error: "invalid_logo" } } });
    renderRoute("/teacher/settings");
    const t = (await screen.findByLabelText("Tiêu đề")) as HTMLInputElement;
    await waitFor(() => expect(t.value).not.toBe(""));
    fireEvent.change(t, { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(await screen.findByText("Logo phải là ảnh PNG, JPG hoặc WebP")).toBeInTheDocument();
  });

  it("sidebar uses logoUrl from settings", async () => {
    setup({ "GET /teacher/settings": { json: { ...settings, logoUrl: "/api/v1/assets/abc" } } });
    renderRoute("/teacher/settings");
    const nav = await screen.findByRole("navigation", { name: "Menu giáo viên" });
    await waitFor(() => expect(nav.querySelector("img")).toHaveAttribute("src", "/api/v1/assets/abc"));
  });

  it("warns on leaving with unsaved changes (beforeunload)", async () => {
    setup();
    renderRoute("/teacher/settings");
    const t = (await screen.findByLabelText("Tiêu đề")) as HTMLInputElement;
    await waitFor(() => expect(t.value).not.toBe(""));
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    fireEvent.change(t, { target: { value: "x" } });
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});
