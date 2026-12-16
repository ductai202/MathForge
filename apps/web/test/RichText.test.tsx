import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RichText } from "../src/components/RichText";

describe("RichText", () => {
  it("renders plain Vietnamese text", () => {
    render(<RichText text="Cho hình vuông ABCD. Tính diện tích." />);
    expect(screen.getByText("Cho hình vuông ABCD. Tính diện tích.")).toBeInTheDocument();
  });

  it("renders bold and italic", () => {
    const { container } = render(<RichText text="a **đậm** và *nghiêng*" />);
    expect(container.querySelector("strong")).toHaveTextContent("đậm");
    expect(container.querySelector("em")).toHaveTextContent("nghiêng");
  });

  it("renders inline math with KaTeX", () => {
    const { container } = render(<RichText text="Tính $\dfrac{1}{2}$ nhé" />);
    expect(container.querySelector(".katex")).not.toBeNull();
    expect(container.querySelector(".katex-display")).toBeNull();
  });

  it("renders display math", () => {
    const { container } = render(<RichText text="$$x^2+y^2=1$$" />);
    expect(container.querySelector(".katex-display")).not.toBeNull();
  });

  it("knows the \\degree macro", () => {
    const { container } = render(<RichText text="Góc $30\degree$" />);
    expect(container.querySelector(".katex")).not.toBeNull();
    expect(container.querySelector(".katex-error")).toBeNull();
  });

  it("does not crash on invalid LaTeX", () => {
    const { container } = render(<RichText text="Sai $\frac{1}{$ xong" />);
    expect(container.textContent).toContain("xong");
  });

  it("does not crash on unknown commands", () => {
    const { container } = render(<RichText text="$\foobarbaz{x}$" />);
    expect(container.textContent).toContain("\\foobarbaz");
  });

  it("splits paragraphs on blank lines", () => {
    const { container } = render(<RichText text={"Đoạn một\n\nĐoạn hai"} />);
    expect(container.querySelectorAll("p")).toHaveLength(2);
  });

  it("inline mode renders no block elements", () => {
    const { container } = render(<RichText inline text="A $x$" />);
    expect(container.querySelector("p")).toBeNull();
    expect(container.querySelector("span")).not.toBeNull();
  });

  it("renders nothing harmful for empty text", () => {
    const { container } = render(<RichText text="" />);
    expect(container.textContent).toBe("");
  });
});
