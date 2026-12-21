import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useIsDesktop, useMediaQuery } from "../src/lib/useMediaQuery";
import { stubViewport } from "./helpers";

function Probe() {
  return <span>{useIsDesktop() ? "desktop" : "phone"}</span>;
}
function MdProbe() {
  return <span>{useMediaQuery("(min-width: 48rem)") ? "md" : "small"}</span>;
}

describe("useMediaQuery", () => {
  it("is false when matchMedia is missing (plain jsdom)", () => {
    render(<Probe />);
    expect(screen.getByText("phone")).toBeInTheDocument();
  });

  it("uses the Tailwind lg breakpoint (1024px)", () => {
    stubViewport(1023);
    const { unmount } = render(<Probe />);
    expect(screen.getByText("phone")).toBeInTheDocument();
    unmount();
    stubViewport(1024);
    render(<Probe />);
    expect(screen.getByText("desktop")).toBeInTheDocument();
  });

  it("re-renders when the viewport crosses the breakpoint", () => {
    const vp = stubViewport(1280);
    render(<><Probe /><MdProbe /></>);
    expect(screen.getByText("desktop")).toBeInTheDocument();
    act(() => vp.resize(800));
    expect(screen.getByText("phone")).toBeInTheDocument();
    expect(screen.getByText("md")).toBeInTheDocument();
    act(() => vp.resize(375));
    expect(screen.getByText("small")).toBeInTheDocument();
  });
});
