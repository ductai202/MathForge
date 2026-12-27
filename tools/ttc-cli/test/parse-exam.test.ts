import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDethiExam, type ParsedExam } from "../src/dethi/parse-exam";
import { tabularToTable } from "../src/tex/tabular";

const fixture = readFileSync(new URL("./fixtures/mini-project/chapters/ch01-de01.tex", import.meta.url), "utf8");
const textOf = (blocks: { type: string; text?: string }[]) => blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");

function parse(src: string): ParsedExam {
  return parseDethiExam(`\\de{1}{}\n${src}`, "t.tex");
}

describe("parseDethiExam: mini-project", () => {
  const exam = parseDethiExam(fixture, "ch01-de01.tex");
  it("meta", () => {
    expect(exam.kind).toBe("de");
    expect(exam.number).toBe(1);
    expect(exam.code).toBe("de01");
  });
  it("types", () => {
    expect(exam.questions.map((q) => q.type)).toEqual(["short_answer", "mcq", "mcq", "true_false"]);
    expect(exam.questions.map((q) => q.number)).toEqual([1, 2, 3, 4]);
  });
  it("table in stem", () => {
    const t = exam.questions[0].content.find((b) => b.type === "table");
    expect(t && t.type === "table" && t.rows.length).toBe(2);
    expect(t && t.type === "table" && t.rows[0].length).toBe(3);
  });
  it("group range", () => {
    const [, q2, q3, q4] = exam.questions;
    expect(q2.groupId).toBeTruthy();
    expect(q3.groupId).toBe(q2.groupId);
    expect(q4.groupId == null).toBe(true);
    expect(exam.questions[0].groupId == null).toBe(true);
    expect(exam.groups).toHaveLength(1);
    const img = exam.groups[0].content.find((b) => b.type === "image");
    expect(img && img.type === "image" && img.src).toBe("images/de01-g1-1.webp");
    expect(exam.figures).toContainEqual({ id: "de01-g1-1", kind: "pdfcrop", page: 5, trim: "1bp 2bp 3bp 4bp" });
    expect(textOf(exam.groups[0].content)).toContain("Dựa vào");
  });
  it("tikz figure", () => {
    const img = exam.questions[3].content.find((b) => b.type === "image");
    expect(img && img.type === "image" && img.src).toBe("images/de01-c04-1.webp");
    const f = exam.figures.find((x) => x.kind === "tikz");
    expect(f && f.kind === "tikz" && f.source).toContain("\\draw (0,0)--(1,1);");
  });
  it("choices", () => {
    const q2 = exam.questions[1];
    expect(q2.choices).toHaveLength(4);
    expect(textOf(q2.choices![1] as never)).toContain("$\\dfrac{1}{2}$");
    expect(exam.questions[3].statements).toHaveLength(4);
  });
  it("percent và chú thích", () => {
    const txt = textOf(exam.questions[0].content as never);
    expect(txt).toContain("10%");
    expect(txt).not.toContain("chú thích");
    expect(txt).not.toContain("\\%");
  });
  it("không cảnh báo thừa trên fixture sạch", () => {
    expect(exam.warnings).toEqual([]);
  });
  it("câu có chon[2] và 4 task không cảnh báo", () => {
    expect(exam.warnings.some((w) => w.includes("câu 3"))).toBe(false);
  });
});

describe("tabularToTable", () => {
  it("multicolumn -> colSpan", () => {
    const t = tabularToTable("\\begin{tabular}{|c|c|c|}\\hline A & \\multicolumn{2}{c|}{X} \\\\ \\hline 1 & 2 & 3 \\\\ \\hline \\end{tabular}");
    expect(t?.rows[0][1]).toEqual({ text: "X", colSpan: 2 });
    expect(t?.rows).toHaveLength(2);
    expect(t?.rows[1].map((c) => c.text)).toEqual(["1", "2", "3"]);
  });
  it("chấp nhận chỉ phần thân", () => {
    const t = tabularToTable("a & b \\\\ c & d");
    expect(t?.rows.map((r) => r.map((c) => c.text))).toEqual([["a", "b"], ["c", "d"]]);
  });
  it("bảng lồng nhau -> null", () => {
    expect(tabularToTable("\\begin{tabular}{c}\\begin{tabular}{c}x\\end{tabular}\\end{tabular}")).toBeNull();
    expect(tabularToTable("a & \\begin{tabular}{c}x\\end{tabular} \\\\ b & c")).toBeNull();
  });
  it("multirow -> rowSpan và bỏ ô giữ chỗ", () => {
    const t = tabularToTable("\\begin{tabular}{|c|c|}\\hline \\multirow{2}{*}{A} & x \\\\ \\cline{2-2} & y \\\\ \\hline\\end{tabular}");
    expect(t?.rows[0][0]).toEqual({ text: "A", rowSpan: 2 });
    expect(t?.rows[1].map((c) => c.text)).toEqual(["y"]);
  });
  it("\\hline, \\cline, toprule bị bỏ; \\\\[2pt] ok; công thức chứa & và \\\\ không bị tách", () => {
    const t = tabularToTable("\\toprule $\\begin{array}{c}a&b\\\\c&d\\end{array}$ & \\textbf{B} \\\\[2pt] \\midrule 1 & 2 \\\\ \\bottomrule");
    expect(t?.rows).toHaveLength(2);
    expect(t?.rows[0]).toHaveLength(2);
    expect(t?.rows[0][0].text).toBe("$\\begin{array}{c}a&b\\\\c&d\\end{array}$");
    expect(t?.rows[0][1].text).toBe("**B**");
  });
  it("shortstack và ô rỗng", () => {
    const t = tabularToTable("\\shortstack{A\\\\B} &  & C");
    expect(t?.rows[0].map((c) => c.text)).toEqual(["A\nB", "", "C"]);
  });
  it("rỗng -> null", () => {
    expect(tabularToTable("\\begin{tabular}{c}\\hline\\end{tabular}")).toBeNull();
  });
});

describe("parseDethiExam: nội dung", () => {
  it("\\demh", () => {
    const e = parseDethiExam("\\demh{Đề minh họa}\n\\cau{a}\\hsaO", "x");
    expect(e.kind).toBe("demh");
    expect(e.number).toBeNull();
    expect(e.code).toBe("demh");
  });
  it("cau lồng ngoặc và $..$ chứa }", () => {
    const e = parse("\\cau{Cho $\\{x\\mid f(x)=\\sqrt{x^{2}}\\}$ và {nhóm $a$} thêm.}\\hsaO\n\\cau{Hai}\\hsaO");
    expect(e.questions).toHaveLength(2);
    expect(textOf(e.questions[0].content as never)).toBe("Cho $\\{x\\mid f(x)=\\sqrt{x^{2}}\\}$ và nhóm $a$ thêm.");
    expect(e.warnings).toEqual([]);
  });
  it("\\{ \\} \\% và % chú thích trong \\cau", () => {
    const e = parse("\\cau{Tập \\{1;2\\} chiếm 50\\% % bỏ }}\n tiếp.}\\hsaO");
    expect(textOf(e.questions[0].content as never)).toBe("Tập {1;2} chiếm 50% tiếp.");
  });
  it("định dạng chữ: textbf/textit/emph/underline và \\\\", () => {
    const e = parse("\\cau{\\textbf{A} \\textit{B} \\emph{C} \\underline{D}\\\\ E}\\hsaO");
    expect(textOf(e.questions[0].content as never)).toBe("**A** *B* *C* *D*\nE");
  });
  it("itemize cảnh báo", () => {
    const e = parse("\\cau{Chọn:\\begin{itemize}\\item a\\item b\\end{itemize}}\\hsaO");
    expect(e.warnings.some((w) => w.includes("câu 1") && w.includes("itemize"))).toBe(true);
  });
  it("dfrac trong task, chon[k] với k tuỳ ý", () => {
    const e = parse("\\cau{Q}\\begin{chon}[1]\\task $\\dfrac{a}{b}$\\task B\\task C\\task D\\end{chon}");
    expect(e.questions[0].type).toBe("mcq");
    expect((e.questions[0].choices![0][0] as { text: string }).text).toBe("$\\dfrac{a}{b}$");
    expect(e.warnings).toEqual([]);
  });
  it("chon với số task != 4 cảnh báo và vẫn đủ 4 phương án", () => {
    const e = parse("\\cau{Q}\\begin{chon}[4]\\task A\\task B\\task C\\end{chon}\n\\cau{R}\\begin{chon}\\task A\\task B\\task C\\task D\\task E\\end{chon}");
    expect(e.warnings.filter((w) => w.includes("câu 1") && w.includes("3"))).toHaveLength(1);
    expect(e.warnings.filter((w) => w.includes("câu 2") && w.includes("5"))).toHaveLength(1);
    expect(e.questions[0].choices).toHaveLength(4);
    expect(e.questions[1].choices).toHaveLength(4);
  });
  it("ds với số ý != 4 cảnh báo", () => {
    const e = parse("\\cau{Q}\\begin{ds}\\task a\\task b\\end{ds}");
    expect(e.questions[0].type).toBe("true_false");
    expect(e.questions[0].statements).toHaveLength(4);
    expect(e.warnings.some((w) => w.includes("câu 1") && w.includes("ds"))).toBe(true);
  });
  it("câu không có dấu hiệu đáp án -> short_answer + cảnh báo", () => {
    const e = parse("\\cau{Q 1}\n\\cau{Q 2}\\hsaO");
    expect(e.questions[0].type).toBe("short_answer");
    expect(e.warnings).toContain("câu 1: không xác định loại (không có \\begin{chon}, \\begin{ds}, \\hsaO hay \\KQ)");
    expect(e.warnings.filter((w) => w.includes("không xác định loại"))).toHaveLength(1);
  });
  it("\\KQ và \\KQ[6] là short_answer", () => {
    const e = parse("\\cau{A}\\KQ\n\\cau{B}\\KQ[6]\n\\cau{C}\\hsaO");
    expect(e.questions.map((q) => q.type)).toEqual(["short_answer", "short_answer", "short_answer"]);
    expect(e.warnings).toEqual([]);
    expect(textOf(e.questions[1].content as never)).toBe("B");
  });
  it("chữ không có khoảng câu thì không phải đoạn dẫn", () => {
    const e = parse("\\cau{A}\\hsaO\n\\textit{Cho đoạn văn sau.}\n\\cau{B}\\hsaO\n\\cau{C}\\hsaO");
    expect(e.groups).toEqual([]);
    expect(e.questions.map((q) => q.tags ?? [])).toEqual([["can-kiem-tra"], ["can-kiem-tra"], []]);
  });
  it("khoảng dùng dạng 'từ 2 đến 3' và các câu ngoài khoảng không bị gắn", () => {
    const e = parse("\\cau{A}\\hsaO\n\\noindent\\emph{Dựa vào thông tin dưới đây trả lời các câu từ 2 đến 3.}\n\\cau{B}\\hsaO\n\\cau{C}\\hsaO\n\\cau{D}\\hsaO");
    expect(e.questions.map((q) => q.groupId ?? null)).toEqual([null, "g1", "g1", null]);
    expect(e.warnings).toEqual([]);
  });
  it("khoảng bắt đầu không đúng câu kế tiếp cảnh báo", () => {
    const e = parse("\\cau{A}\\hsaO\n\\emph{trả lời các câu từ 3 đến 4.}\n\\cau{B}\\hsaO\n\\cau{C}\\hsaO\n\\cau{D}\\hsaO");
    expect(e.warnings.some((w) => w.includes("câu 2"))).toBe(true);
  });
  it("đoạn dẫn nằm trước câu đầu tiên", () => {
    const e = parse("\\emph{Dựa vào dữ kiện, trả lời các câu hỏi từ 1 đến 2.} Nội dung.\n\\cau{A}\\hsaO\n\\cau{B}\\hsaO");
    expect(e.questions.map((q) => q.groupId)).toEqual(["g1", "g1"]);
  });
  it("đoạn dẫn nhúng trong \\cau{\\emph{Dựa vào ... từ 2 đến 4}}", () => {
    const src = [
      "\\cau{A}\\hsaO",
      "\\cau{\\emph{Dựa vào thông tin dưới đây để trả lời các câu từ 2 đến 4.}",
      "Dữ kiện chung của nhóm.",
      "Câu hỏi riêng của câu hai?}",
      "\\begin{chon}[4]\\task a\\task b\\task c\\task d\\end{chon}",
      "\\cau{B}\\hsaO",
      "\\cau{C}\\hsaO",
      "\\cau{D}\\hsaO",
    ].join("\n");
    const e = parse(src);
    expect(e.questions.map((q) => q.groupId ?? null)).toEqual([null, "g1", "g1", "g1", null]);
    expect(textOf(e.groups[0].content as never)).toContain("Dữ kiện chung");
    expect(textOf(e.questions[1].content as never)).toBe("Câu hỏi riêng của câu hai?");
    expect(e.warnings).toEqual([]);
  });
  it("hình: hinhpng, includegraphics, hinhto, hinhopt, tikz, id theo câu", () => {
    const src = [
      "\\cau{A \\includegraphics[width=0.5\\linewidth]{images/a.png} B}",
      "\\begin{chon}[2]\\task \\hinhopt{7}{0bp 0bp 0bp 0bp}\\task x\\task y\\task z\\end{chon}",
      "\\hinhpng[0.9\\linewidth]{images/de01-c01.png}",
      "\\cau{C}\\hinhto{9}{1bp 2bp 3bp 4bp}{0.8\\linewidth}\\hsaO",
    ].join("\n");
    const e = parse(src);
    expect(e.figures.map((f) => f.id)).toEqual(["de01-c01-1", "de01-c01-2", "de01-c01-3", "de01-c02-1"]);
    expect(e.figures[0]).toEqual({ id: "de01-c01-1", kind: "file", path: "images/a.png" });
    expect(e.figures[1]).toMatchObject({ kind: "pdfcrop", page: 7 });
    expect(e.figures[2]).toMatchObject({ kind: "file", path: "images/de01-c01.png" });
    expect(e.figures[3]).toMatchObject({ kind: "pdfcrop", page: 9, trim: "1bp 2bp 3bp 4bp" });
    // hình sau \end{chon} thuộc về câu 1
    const q1 = e.questions[0];
    expect(q1.content.map((b) => b.type)).toEqual(["text", "image", "text", "image"]);
    expect(q1.content[3]).toMatchObject({ type: "image", src: "images/de01-c01-3.webp", widthPct: 90 });
    expect(q1.choices![0][0]).toMatchObject({ type: "image", src: "images/de01-c01-2.webp" });
    expect(e.questions[1].content[1]).toMatchObject({ type: "image", widthPct: 80 });
    expect(e.questions[1].groupId ?? null).toBeNull();
  });
  it("bảng lồng nhau -> tex-render + cảnh báo", () => {
    const src = "\\cau{A}\\begin{tabular}{c}\\begin{tabular}{c}x\\end{tabular}\\end{tabular}\\hsaO";
    const e = parse(src);
    expect(e.figures).toHaveLength(1);
    expect(e.figures[0].kind).toBe("tex-render");
    expect(e.questions[0].content[1]).toMatchObject({ type: "image" });
    expect(e.warnings.some((w) => w.includes("câu 1") && w.includes("bảng"))).toBe(true);
  });
  it("lệnh lạ trong thân câu cảnh báo kèm số câu", () => {
    const e = parse("\\cau{A \\foo{x}}\\hsaO");
    expect(e.warnings.some((w) => w.includes("câu 1") && w.includes("\\foo"))).toBe(true);
  });
  it("ngoặc \\cau không cân bằng cảnh báo, không throw", () => {
    const e = parse("\\cau{A \\hsaO\n\\cau{B}\\hsaO");
    expect(e.warnings.some((w) => w.includes("không cân bằng") || w.includes("trùm qua"))).toBe(true);
    expect(e.questions.length).toBeGreaterThanOrEqual(1);
  });
  it("đoạn dẫn không gắn với câu nào cảnh báo", () => {
    const e = parse("\\cau{A}\\hsaO\n\\emph{trả lời các câu từ 5 đến 6.}");
    expect(e.warnings.some((w) => w.includes("không gắn"))).toBe(true);
  });
  it("hai dấu hiệu đáp án trong một câu cảnh báo", () => {
    const e = parse("\\cau{A}\\hsaO\\hsaO");
    expect(e.warnings.some((w) => w.includes("nhiều hơn một"))).toBe(true);
  });
  it("NFC", () => {
    const e = parse("\\cau{Tie\u0302\u0301ng}\\hsaO");
    expect(textOf(e.questions[0].content as never)).toBe("Tiếng");
  });
});

describe("hồi quy từ dữ liệu thật (nguồn tự soạn)", () => {
  it("khoảng viết dạng 'từ Câu 46 đến Câu 48'", () => {
    const e = parse("\\cau{A}\\hsaO\n\\par\\noindent\\emph{Sử dụng thông tin sau để trả lời các câu hỏi từ Câu 2 đến Câu 3.}\n\\cau{B}\\hsaO\n\\cau{C}\\hsaO\n\\cau{D}\\hsaO");
    expect(e.questions.map((q) => q.groupId ?? null)).toEqual([null, "g1", "g1", null]);
    expect(e.warnings).toEqual([]);
  });
  it("hình \\hinh đứng sau \\hsaO thuộc câu đó, không thuộc đoạn dẫn", () => {
    const e = parse("\\cau{A}\\hsaO\n\\hinh{3}{0bp 0bp 0bp 0bp}\n\\emph{Dựa vào hình, trả lời các câu từ 2 đến 2.} Văn bản.\n\\cau{B}\\hsaO");
    expect(e.questions[0].content.map((b) => b.type)).toEqual(["text", "image"]);
    expect(e.groups).toHaveLength(1);
    expect(e.groups[0].content.every((b) => b.type === "text")).toBe(true);
  });
  it("\\oNhoe ngoài và trong công thức không cảnh báo", () => {
    const e = parse("\\cau{Ô \\oNhoe và $[\\oNhoe;5)$}\\hsaO");
    expect(textOf(e.questions[0].content as never)).toBe("Ô ??? và $[\\text{???};5)$");
    expect(e.warnings).toEqual([]);
  });
});

describe("bảng biến thiên trong parseDethiExam", () => {
  const tkzSrc = String.raw`\begin{tikzpicture}
\tkzTabInit[lgt=1.5,espcl=2]{$x$/1,$y'$/1,$y$/2}{$-\infty$,$0$,$2$,$+\infty$}
\tkzTabLine{,+,0,-,0,+,}
\tkzTabVar{-/$-\infty$,+/$0$,-/$-4$,+/$+\infty$}
\end{tikzpicture}`;

  it("tikzpicture có tkz-tab -> khối variation, figures rỗng", () => {
    const e = parse(`\\cau{Cho bảng biến thiên: ${tkzSrc}}\\hsaO`);
    const v = e.questions[0].content.find((b) => b.type === "variation");
    expect(v).toBeDefined();
    expect(v && v.type === "variation" && v.signs).toEqual(["+", "-", "+"]);
    expect(e.figures).toEqual([]);
    expect(e.warnings).toEqual([]);
  });

  it("tabular có mũi tên hợp lệ -> khối variation + cảnh báo đối chiếu", () => {
    const tab = String.raw`\begin{tabular}{|c|ccccccc|}
$x$ & $-\infty$ & & $0$ & & $2$ & & $+\infty$ \\
$y'$ & & $+$ & $0$ & $-$ & $0$ & $+$ & \\
$y$ & $-\infty$ & $\nearrow$ & $0$ & $\searrow$ & $-4$ & $\nearrow$ & $+\infty$
\end{tabular}`;
    const e = parse(`\\cau{Cho bảng biến thiên: ${tab}}\\hsaO`);
    const v = e.questions[0].content.find((b) => b.type === "variation");
    expect(v).toBeDefined();
    expect(v && v.type === "variation" && v.signs).toEqual(["+", "-", "+"]);
    expect(e.figures).toEqual([]);
    expect(e.warnings.some((w) => w.includes("đã dựng lại bảng biến thiên từ tabular, hãy đối chiếu"))).toBe(true);
  });

  it("tabular có mũi tên nhưng dấu mâu thuẫn -> ảnh tex-render + can-kiem-tra + cảnh báo", () => {
    const tab = String.raw`\begin{tabular}{|c|ccccccc|}
$x$ & $-\infty$ & & $0$ & & $2$ & & $+\infty$ \\
$y'$ & & $-$ & $0$ & $-$ & $0$ & $+$ & \\
$y$ & $-\infty$ & $\nearrow$ & $0$ & $\searrow$ & $-4$ & $\nearrow$ & $+\infty$
\end{tabular}`;
    const e = parse(`\\cau{Cho bảng biến thiên: ${tab}}\\hsaO`);
    expect(e.questions[0].content.some((b) => b.type === "image")).toBe(true);
    expect(e.questions[0].content.some((b) => b.type === "variation")).toBe(false);
    expect(e.figures).toHaveLength(1);
    expect(e.figures[0].kind).toBe("tex-render");
    expect(e.questions[0].tags).toContain("can-kiem-tra");
    expect(e.warnings.some((w) => w.includes("bảng biến thiên"))).toBe(true);
  });
});
