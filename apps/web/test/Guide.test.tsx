import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

const origin = window.location.origin;

function setup() {
  mockApi({ "GET /auth/me": { json: { user: teacher } } });
  const writeText = vi.fn(async (_: string) => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}

const open = async () => {
  renderRoute("/teacher/huong-dan");
  await screen.findByRole("heading", { level: 1, name: "Hướng dẫn nhập đề" });
};

describe("Trang Hướng dẫn nhập đề", () => {
  it("có mục lục trỏ đúng tới các mục, mục đầu là Bắt đầu nhanh", async () => {
    setup();
    await open();
    const toc = screen.getByRole("navigation", { name: "Mục lục" });
    const links = within(toc).getAllByRole("link");
    expect(links[0]).toHaveTextContent("Bắt đầu nhanh");
    for (const a of links) {
      const id = a.getAttribute("href")!.slice(1);
      expect(document.getElementById(id)?.textContent).toBe(a.textContent);
    }
    expect(screen.getByRole("link", { name: "Hướng dẫn nhập đề" })).toHaveAttribute("aria-current", "page");
  });

  it("điền địa chỉ web vào lệnh, không còn chỗ giữ chỗ", async () => {
    setup();
    await open();
    expect(screen.getByRole("main").textContent).toContain(`node ttc.mjs push bundle-out --api ${origin}`);
    expect(screen.getByRole("main").textContent).not.toContain("{{");
  });

  it("mỗi khối lệnh PowerShell có nút sao chép chép đúng lệnh", async () => {
    const writeText = setup();
    await open();
    const buttons = screen.getAllByRole("button", { name: "Sao chép lệnh" });
    expect(buttons.length).toBeGreaterThan(8);
    const block = screen.getByText((_, el) => el?.tagName === "CODE" && el.textContent!.includes("New-Item"));
    fireEvent.click(within(block.closest("[data-code]") as HTMLElement).getByRole("button", { name: "Sao chép lệnh" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]![0]).toContain(`curl.exe -f -O ${origin}/tai-ve/ttc.mjs\n`);
    expect(await screen.findByText("Đã sao chép")).toBeInTheDocument();
  });

  it("nút Sao chép lời nhắc cho AI chép lời nhắc đầy đủ", async () => {
    const writeText = setup();
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Sao chép lời nhắc cho AI" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const prompt = writeText.mock.calls[0]![0];
    for (const s of [`Địa chỉ web: ${origin}`, `${origin}/tai-ve/ttc.mjs`, "\"format\":\"ttc-exam/v1\"", "can-kiem-tra", "dapan.tex"]) {
      expect(prompt).toContain(s);
    }
    expect(prompt).not.toContain("{{");
    expect(prompt).not.toMatch(/docs\/|tools\/ttc-cli|github/i);
  });

  it("link tải file có thuộc tính download", async () => {
    setup();
    await open();
    for (const [name, path] of [["ttc.mjs", "ttc.mjs"], ["de-mau.zip", "de-mau.zip"], ["bản đầy đủ của hướng dẫn này", "huong-dan-nhap-de.md"]] as const) {
      const a = screen.getByRole("link", { name });
      expect(a).toHaveAttribute("href", `${origin}/tai-ve/${path}`);
      expect(a).toHaveAttribute("download");
    }
  });

  it("trang Nhập đề có link sang hướng dẫn", async () => {
    setup();
    renderRoute("/teacher/import");
    expect(await screen.findByRole("link", { name: "Xem hướng dẫn nhập đề ›" })).toHaveAttribute("href", "/teacher/huong-dan");
  });
});
