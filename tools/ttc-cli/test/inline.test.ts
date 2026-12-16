import { describe, expect, it } from "vitest";
import { expandMath, latexToMarkup } from "../src/tex/inline";

function conv(s: string) {
  const w: string[] = [];
  const r = latexToMarkup(s, (m) => w.push(m));
  return { r, w };
}

describe("latexToMarkup", () => {
  it("ví dụ trong plan: textit, par, noindent", () => {
    expect(latexToMarkup("\\textit{(nhập đáp án)} và $\\dfrac{1}{2}$\\par\\noindent Tiếp", () => {})).toBe(
      "*(nhập đáp án)* và $\\dfrac{1}{2}$\n\nTiếp",
    );
  });
  it("công thức display và ldots", () => {
    expect(conv("\\[x^2\\]").r).toBe("$$x^2$$");
    expect(conv("a\\ldots b").r).toBe("a… b");
    expect(conv("a \\ldots\\ b").r).toBe("a … b");
    expect(conv("\\(x+1\\) và $$y$$").r).toBe("$x+1$ và $$y$$");
  });
  it("lệnh trong $...$ giữ nguyên", () => {
    const s = "$\\left\\{ \\dfrac{a}{b} \\right\\} \\ldots \\textbf{x}$";
    expect(conv(s).r).toBe(s);
  });
  it("lệnh lạ giữ nội dung và cảnh báo", () => {
    const { r, w } = conv("a \\foo{x} b");
    expect(r).toBe("a x b");
    expect(w.some((m) => m.includes("\\foo"))).toBe(true);
    const { w: w2 } = conv("a \\bar b");
    expect(w2.some((m) => m.includes("\\bar"))).toBe(true);
  });
  it("lệnh bố cục bị xoá, không cảnh báo", () => {
    const { r, w } = conv("A\\par\\vspace{6pt}\n\\needspace{14\\baselineskip}\nB \\hsaO \\small \\setlength{\\tabcolsep}{4pt}\\renewcommand{\\arraystretch}{1.3}C");
    expect(w).toEqual([]);
    expect(r).toBe("A\n\nB C");
  });
  it("textbf, textit, emph, underline", () => {
    expect(conv("\\textbf{đậm} \\textit{nghiêng} \\emph{nhấn} \\underline{gạch}").r).toBe("**đậm** *nghiêng* *nhấn* *gạch*");
  });
  it("emphasis lồng nhau không sinh dấu thừa; khoảng trắng chuyển ra ngoài dấu", () => {
    expect(conv("\\textit{a \\emph{b} c}").r).toBe("*a b c*");
    expect(conv("x\\textit{ a }y").r).toBe("x *a* y");
    expect(conv("\\textit{}\\textbf{ }z").r).toBe("z");
  });
  it("\\\\ là ngắt dòng cứng, \\\\[3pt] nuốt khoảng cách", () => {
    expect(conv("a\\\\ b").r).toBe("a\nb");
    expect(conv("a\\\\[3pt] b").r).toBe("a\nb");
    expect(conv("\\textit{Dựa vào hình.}\\\\\nCho hàm").r).toBe("*Dựa vào hình.*\nCho hàm");
  });
  it("ký tự đặc biệt: \\% \\{ \\} \\& và dấu * được escape", () => {
    expect(conv("100\\% \\{a\\} \\& 2*3").r).toBe("100% {a} & 2\\*3");
  });
  it("dấu * trong công thức giữ nguyên", () => {
    expect(conv("$a*b$ và c*d").r).toBe("$a*b$ và c\\*d");
  });
  it("công thức chứa } và \\{ không làm hỏng", () => {
    expect(conv("Tập $\\{x \\mid x^{2}>1\\}$ và $\\sqrt{\\dfrac{1}{2}}$.").r).toBe(
      "Tập $\\{x \\mid x^{2}>1\\}$ và $\\sqrt{\\dfrac{1}{2}}$.",
    );
  });
  it("dòng trống tách đoạn, xuống dòng đơn là khoảng trắng", () => {
    expect(conv("a\nb\n\n\nc").r).toBe("a b\n\nc");
  });
  it("nhóm {,} và ~, --, ---, dấu nháy", () => {
    expect(conv("2{,}5 a~b 1--2 x---y ``q''").r).toBe("2,5 a\u00a0b 1–2 x—y “q”");
  });
  it("center bị bỏ, văn bản trong đó giữ lại", () => {
    expect(conv("a\\begin{center}b\\end{center}c").r).toBe("a\n\nb\n\nc");
  });
  it("itemize / enumerate: cảnh báo và chuyển thành dòng", () => {
    const { r, w } = conv("Chọn:\\begin{enumerate}\\item Một \\item Hai\\end{enumerate}");
    expect(w.some((m) => m.includes("enumerate"))).toBe(true);
    expect(r).toBe("Chọn:\n\n1. Một\n\n2. Hai");
    const b = conv("\\begin{itemize}\\item x\\end{itemize}");
    expect(b.r).toBe("- x");
  });
  it("môi trường lạ cảnh báo", () => {
    const { w } = conv("\\begin{foo}x\\end{foo}");
    expect(w.some((m) => m.includes("foo"))).toBe(true);
  });
  it("$ không đóng cảnh báo", () => {
    const { w } = conv("a $ b");
    expect(w.length).toBe(1);
  });
  it("\\degree ngoài công thức; nhóm không cân bằng không throw", () => {
    expect(conv("90\\degree").r).toBe("90°");
    expect(() => latexToMarkup("\\textit{abc", () => {})).not.toThrow();
  });
});

describe("expandMath (macro dethi.sty)", () => {
  it("mở rộng macro KaTeX không có", () => {
    expect(expandMath("x \\in \\R \\imp \\heva{a&=1\\\\b&=2}")).toBe(
      "x \\in \\mathbb{R} \\Rightarrow \\left\\{\\begin{aligned}a&=1\\\\b&=2\\end{aligned}\\right.",
    );
    expect(expandMath("\\vect{AB}+\\abs{x}+\\oNhoe")).toBe("\\overrightarrow{AB}+\\left\\lvert x\\right\\rvert+\\text{???}");
  });
  it("không đụng \\Rightarrow, \\Real, \\\\R", () => {
    expect(expandMath("\\Rightarrow \\Rho \\\\R")).toBe("\\Rightarrow \\Rho \\\\R");
  });
  it("giữ \\degree cho KaTeX macro của core", () => {
    expect(expandMath("30\\degree")).toBe("30\\degree");
  });
  it("latexToMarkup áp dụng macro trong $..$", () => {
    expect(conv("$x\\in\\N$").r).toBe("$x\\in\\mathbb{N}$");
  });
});
