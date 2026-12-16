import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Block, QuestionInput } from "@ttc/core";
import { QuestionView } from "../src/components/QuestionView";

const t = (text: string): Block[] => [{ type: "text", text }];

const mcq: QuestionInput = {
  type: "mcq",
  number: 3,
  content: t("Tổng hoành độ là:"),
  choices: [t("0"), t("4"), t("5"), t("9")],
  answer: "C",
  tags: ["hinh-hoc-oxy"],
  level: "VD",
};
const tf: QuestionInput = {
  type: "true_false",
  number: 5,
  content: t("Cho hàm số $y=x^3-3x$."),
  statements: [t("Cực đại tại $x=-1$"), t("Qua (1; 2)"), t("Nghịch biến"), t("Cực tiểu −2")],
  answer: [true, false, true, true],
};
const sa: QuestionInput = { type: "short_answer", number: 4, content: t("Tính trung bình"), answer: "13/4", accept: ["3,25"] };

describe("QuestionView", () => {
  it("renders mcq choices labelled A-D", () => {
    render(<QuestionView q={mcq} showAnswer={false} />);
    expect(screen.getByText("Câu 3 · Trắc nghiệm")).toBeInTheDocument();
    for (const l of ["A.", "B.", "C.", "D."]) expect(screen.getByText(l)).toBeInTheDocument();
    expect(screen.getByText("hinh-hoc-oxy · VD")).toBeInTheDocument();
  });

  it("hides the answer when showAnswer is false", () => {
    const { container } = render(<QuestionView q={mcq} showAnswer={false} />);
    expect(container.querySelector("[data-correct]")).toBeNull();
  });

  it("marks the correct mcq choice when showAnswer", () => {
    const { container } = render(<QuestionView q={mcq} showAnswer />);
    const correct = container.querySelectorAll("[data-correct='true']");
    expect(correct).toHaveLength(1);
    expect(correct[0]).toHaveTextContent("C.");
    expect(container.querySelectorAll("[data-correct='false']")).toHaveLength(3);
  });

  it("renders true/false statements labelled a-d with Đúng/Sai", () => {
    render(<QuestionView q={tf} showAnswer />);
    expect(screen.getByText("Câu 5 · Đúng / Sai")).toBeInTheDocument();
    for (const l of ["a)", "b)", "c)", "d)"]) expect(screen.getByText(l)).toBeInTheDocument();
    expect(screen.getAllByText("Đúng")).toHaveLength(3);
    expect(screen.getAllByText("Sai")).toHaveLength(1);
  });

  it("hides true/false verdicts without showAnswer", () => {
    render(<QuestionView q={tf} showAnswer={false} />);
    expect(screen.queryByText("Đúng")).toBeNull();
    expect(screen.queryByText("Sai")).toBeNull();
  });

  it("renders short answer with answer and accepted alternatives", () => {
    render(<QuestionView q={sa} showAnswer />);
    expect(screen.getByText("Câu 4 · Trả lời ngắn")).toBeInTheDocument();
    expect(screen.getByText("13/4")).toBeInTheDocument();
    expect(screen.getByText(/3,25/)).toBeInTheDocument();
  });

  it("does not leak the short answer without showAnswer", () => {
    render(<QuestionView q={sa} showAnswer={false} />);
    expect(screen.queryByText("13/4")).toBeNull();
  });

  it("renders LaTeX answers through KaTeX", () => {
    const { container } = render(<QuestionView q={{ ...sa, answer: "-\\dfrac{1}{2}" }} showAnswer />);
    expect(container.querySelector(".katex")).not.toBeNull();
  });

  it("shows the Cần kiểm tra label for flagged questions", () => {
    render(<QuestionView q={{ ...sa, tags: ["can-kiem-tra", "ham-so"] }} showAnswer />);
    expect(screen.getByText("Cần kiểm tra")).toBeInTheDocument();
    expect(screen.queryByText(/can-kiem-tra/)).toBeNull();
    expect(screen.getByText("ham-so")).toBeInTheDocument();
  });

  it("does not show the flag label for normal questions", () => {
    render(<QuestionView q={mcq} showAnswer />);
    expect(screen.queryByText("Cần kiểm tra")).toBeNull();
  });

  it("renders the shared group passage once inside the card", () => {
    render(<QuestionView q={mcq} group={t("Đoạn dẫn chung")} showAnswer={false} />);
    expect(screen.getByText("Đoạn dẫn chung")).toBeInTheDocument();
  });

  it("renders solution only when showAnswer", () => {
    const q: QuestionInput = { ...mcq, solution: t("Lời giải chi tiết") };
    const { rerender } = render(<QuestionView q={q} showAnswer={false} />);
    expect(screen.queryByText("Lời giải chi tiết")).toBeNull();
    rerender(<QuestionView q={q} showAnswer />);
    expect(screen.getByText("Lời giải chi tiết")).toBeInTheDocument();
  });

  it("renders a footer slot and an anchor id", () => {
    const { container } = render(<QuestionView q={mcq} showAnswer footer={<button>Sửa</button>} />);
    expect(screen.getByRole("button", { name: "Sửa" })).toBeInTheDocument();
    expect(container.querySelector("#q-3")).not.toBeNull();
    expect(within(container.querySelector("#q-3") as HTMLElement).getByText("Câu 3 · Trắc nghiệm")).toBeInTheDocument();
  });

  it("renders images in choices", () => {
    const q: QuestionInput = { ...mcq, choices: [[{ type: "image", src: "asset:p" }], t("1"), t("2"), t("3")] };
    const { container } = render(<QuestionView q={q} showAnswer={false} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "/api/v1/assets/p");
  });
});
