import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiSettingsView } from "@ttc/core";
import { mockApi, renderRoute, stubViewport, teacher } from "./helpers";

const settings = (o: Partial<AiSettingsView> = {}): AiSettingsView => ({
  configured: true,
  enabled: true,
  provider: "claude",
  providers: [
    { provider: "claude", hasKey: true, last4: "7Q2F", model: "claude-opus-5-5" },
    { provider: "openai", hasKey: false, last4: null, model: null },
    { provider: "gemini", hasKey: false, last4: null, model: null },
  ],
  ...o,
});

const FAKE_KEY = "sk-FAKE-0123456789abcdefghij";
const card = (name: string) => screen.getByRole("region", { name });

function setup(extra: Parameters<typeof mockApi>[0] = {}, s = settings()) {
  return mockApi({ "GET /auth/me": { json: { user: teacher } }, "GET /teacher/ai": { json: s }, ...extra });
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("AI settings", () => {
  it("shows only the last 4 characters of a saved key and never fills the key field", async () => {
    setup();
    renderRoute("/teacher/settings/ai");
    expect(await screen.findByRole("heading", { name: "AI chấm bài" })).toBeInTheDocument();
    expect(screen.getByText("Chọn nhà cung cấp và thêm API key")).toBeInTheDocument();
    await screen.findByRole("region", { name: "Claude (Anthropic)" });
    const claude = within(card("Claude (Anthropic)"));
    const key = claude.getByLabelText("API key");
    expect(key).toHaveAttribute("type", "password");
    expect(key).toHaveAttribute("placeholder", "Đã lưu · •••• 7Q2F");
    expect(key).toHaveValue("");
    expect(key).toHaveAttribute("autocomplete", "off");
    expect(claude.getByLabelText("Model")).toHaveValue("claude-opus-5-5");
    const openai = within(card("OpenAI"));
    expect(openai.getByLabelText("API key")).toHaveAttribute("placeholder", "Chưa có key");
    expect(openai.getByLabelText("API key")).toHaveAttribute("type", "password");
    expect(within(card("Gemini (Google)")).getByLabelText("API key")).toHaveAttribute("type", "password");
    expect(claude.getByRole("radio")).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Cho phép AI hỗ trợ chấm/ })).toBeChecked();
    expect(screen.getByText(/Key được mã hoá khi lưu và không hiện lại/)).toBeInTheDocument();
  });

  it("saves a typed key and model, then clears the field; the key stays out of the page, cache, storage and console", async () => {
    const after = settings({ providers: settings().providers.map((p) => (p.provider === "openai" ? { ...p, hasKey: true, last4: FAKE_KEY.slice(-4), model: "gpt-test" } : p)) });
    const api = setup({ "PUT /teacher/ai/providers/openai": { json: after } });
    const log = vi.spyOn(console, "log");
    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");
    const { queryClient } = renderRoute("/teacher/settings/ai");
    const openai = within(await screen.findByRole("region", { name: "OpenAI" }));
    fireEvent.change(openai.getByLabelText("API key"), { target: { value: FAKE_KEY } });
    fireEvent.change(openai.getByLabelText("Model"), { target: { value: "gpt-test" } });
    fireEvent.click(openai.getByRole("button", { name: "Lưu key" }));
    await waitFor(() => expect(api.to("PUT", "/teacher/ai/providers/openai")).toHaveLength(1));
    expect(api.to("PUT", "/teacher/ai/providers/openai")[0]!.body).toEqual({ apiKey: FAKE_KEY, model: "gpt-test" });
    await waitFor(() => expect(openai.getByLabelText("API key")).toHaveAttribute("placeholder", `Đã lưu · •••• ${FAKE_KEY.slice(-4)}`));
    expect(openai.getByLabelText("API key")).toHaveValue("");
    expect(document.body.innerHTML).not.toContain(FAKE_KEY);
    expect(JSON.stringify(queryClient.getQueryCache().getAll().map((q) => q.state.data))).not.toContain(FAKE_KEY);
    expect(JSON.stringify(Object.entries(localStorage))).not.toContain(FAKE_KEY);
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toContain(FAKE_KEY);
    for (const spy of [log, warn, error]) expect(JSON.stringify(spy.mock.calls)).not.toContain(FAKE_KEY);
  });

  it("sends only the model when no key was typed", async () => {
    const api = setup({ "PUT /teacher/ai/providers/claude": { json: settings() } });
    renderRoute("/teacher/settings/ai");
    const claude = within(await screen.findByRole("region", { name: "Claude (Anthropic)" }));
    expect(claude.getByRole("button", { name: "Lưu key" })).toBeDisabled();
    fireEvent.change(claude.getByLabelText("Model"), { target: { value: "claude-sonnet-5-5" } });
    fireEvent.click(claude.getByRole("button", { name: "Lưu key" }));
    await waitFor(() => expect(api.to("PUT", "/teacher/ai/providers/claude")).toHaveLength(1));
    expect(api.to("PUT", "/teacher/ai/providers/claude")[0]!.body).toEqual({ model: "claude-sonnet-5-5" });
  });

  it("refuses to enable AI without a saved key", async () => {
    const api = setup(
      { "PUT /teacher/ai": { status: 409, json: { error: "no_key" } } },
      settings({ enabled: false, provider: "openai" }),
    );
    renderRoute("/teacher/settings/ai");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Cho phép AI hỗ trợ chấm/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Thầy cần lưu key của nhà cung cấp này trước.");
    expect(api.to("PUT", "/teacher/ai")[0]!.body).toEqual({ enabled: true, provider: "openai" });
  });

  it("switches provider with the radio buttons", async () => {
    const api = setup({ "PUT /teacher/ai": { json: settings({ provider: "openai" }) } });
    renderRoute("/teacher/settings/ai");
    fireEvent.click(within(await screen.findByRole("region", { name: "OpenAI" })).getByRole("radio"));
    await waitFor(() => expect(api.to("PUT", "/teacher/ai")).toHaveLength(1));
    expect(api.to("PUT", "/teacher/ai")[0]!.body).toEqual({ enabled: true, provider: "openai" });
  });

  it("tests the connection and shows success or the provider's message", async () => {
    let ok = false;
    setup({
      "POST /teacher/ai/providers/claude/test": () => ({
        json: ok ? { ok: true } : { ok: false, error: { code: "auth_failed", message: "Key không hợp lệ hoặc hết quyền. Kiểm tra lại key ở Cài đặt AI." } },
      }),
    });
    renderRoute("/teacher/settings/ai");
    const claude = within(await screen.findByRole("region", { name: "Claude (Anthropic)" }));
    fireEvent.click(claude.getByRole("button", { name: "Thử kết nối" }));
    expect(await claude.findByRole("alert")).toHaveTextContent("Key không hợp lệ");
    ok = true;
    fireEvent.click(claude.getByRole("button", { name: "Thử kết nối" }));
    expect(await claude.findByRole("status")).toHaveTextContent("Kết nối được.");
    expect(claude.queryByRole("alert")).toBeNull();
  });

  it("removes a key", async () => {
    const after = settings({ enabled: false, providers: settings().providers.map((p) => (p.provider === "claude" ? { ...p, hasKey: false, last4: null } : p)) });
    const api = setup({ "DELETE /teacher/ai/providers/claude/key": { json: after } });
    renderRoute("/teacher/settings/ai");
    fireEvent.click(within(await screen.findByRole("region", { name: "Claude (Anthropic)" })).getByRole("button", { name: "Xoá key" }));
    await waitFor(() => expect(api.to("DELETE", "/teacher/ai/providers/claude/key")).toHaveLength(1));
    await waitFor(() => expect(within(card("Claude (Anthropic)")).getByLabelText("API key")).toHaveAttribute("placeholder", "Chưa có key"));
    expect(screen.getByRole("checkbox", { name: /Cho phép AI hỗ trợ chấm/ })).not.toBeChecked();
  });

  it("explains a server without AI_KEYS_SECRET and locks every field", async () => {
    setup({}, settings({ configured: false, enabled: false, provider: null, providers: settings().providers.map((p) => ({ ...p, hasKey: false, last4: null })) }));
    renderRoute("/teacher/settings/ai");
    expect(await screen.findByRole("alert")).toHaveTextContent("Máy chủ chưa cài AI_KEYS_SECRET nên chưa lưu được key. Thầy vẫn chấm tay được.");
    expect(screen.getByRole("checkbox", { name: /Cho phép AI hỗ trợ chấm/ })).toBeDisabled();
    for (const el of [...screen.getAllByLabelText("API key"), ...screen.getAllByLabelText("Model"), ...screen.getAllByRole("radio")]) expect(el).toBeDisabled();
    for (const b of screen.getAllByRole("button", { name: "Lưu key" })) expect(b).toBeDisabled();
  });

  it("is linked from the settings page", async () => {
    mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /teacher/settings": { json: { displayName: "Thầy Long", username: "thaylong", logoUrl: null, cta: { title: "", body: "", zaloUrl: null, facebookUrl: null }, defaults: { shuffle: true, revealAfterDue: false, autoApprove: false } } },
    });
    renderRoute("/teacher/settings");
    expect(await screen.findByRole("link", { name: "AI chấm bài" })).toHaveAttribute("href", "/teacher/settings/ai");
  });

  it("keeps the provider cards inside a phone screen", async () => {
    stubViewport(375);
    setup();
    renderRoute("/teacher/settings/ai");
    await screen.findByRole("region", { name: "OpenAI" });
    const grid = screen.getByRole("region", { name: "OpenAI" }).parentElement!;
    expect(grid.className).toContain("min(100%,260px)");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  });
});
