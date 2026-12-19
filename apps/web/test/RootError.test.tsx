import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../src/router";

function Boom({ message }: { message: string }): never {
  throw new Error(message);
}

function renderBoom(message: string) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const router = createMemoryRouter(
    [{ errorElement: routes[0]!.errorElement, children: [{ path: "/boom", element: <Boom message={message} /> }] }],
    { initialEntries: ["/boom"] },
  );
  render(<RouterProvider router={router} />);
  return reload;
}

beforeEach(() => sessionStorage.clear());

describe("root errorElement", () => {
  it.each([
    "Failed to fetch dynamically imported module: https://x/assets/Home-abc.js",
    "Importing a module script failed.",
    "error loading dynamically imported module",
  ])("chunk-load error %# reloads the page once", (msg) => {
    const reload = renderBoom(msg);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("ttc:chunk-reload")).toBe("1");
  });

  it("a second chunk error in the same session does not reload again and shows the screen", () => {
    sessionStorage.setItem("ttc:chunk-reload", "1");
    const reload = renderBoom("Failed to fetch dynamically imported module");
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Tải lại trang" })).toBeInTheDocument();
  });

  it("other errors show a Vietnamese screen with a reload button and a link home", () => {
    const reload = renderBoom("TypeError: x is undefined");
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText(/Đã có lỗi/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /trang chủ/i })).toHaveAttribute("href", "/");
    fireEvent.click(screen.getByRole("button", { name: "Tải lại trang" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
