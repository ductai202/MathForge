import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectImageSrcs, validateBundle } from "@ttc/core";
import { describe, expect, it } from "vitest";
import { buildProgram } from "../src/cli";
import { buildPreamble, convertProject, listExamFiles, readBodeTitle } from "../src/dethi/project";

const mini = fileURLToPath(new URL("./fixtures/mini-project", import.meta.url));
const tmp = () => mkdtemp(join(tmpdir(), "ttc-proj-test-"));

describe("listExamFiles", () => {
  it("theo thứ tự \\input, bỏ dòng chú thích", () => {
    expect(listExamFiles(mini)).toEqual(["chapters/ch01-de01.tex"]);
  });
  it("đọc main.tex nếu có, nhiều chương, bỏ dapan", async () => {
    const d = await tmp();
    await mkdir(join(d, "chapters"));
    await writeFile(join(d, "main.tex"), "\\input{chapters/ch01}\n% \\input{chapters/ch02}\n\\input{chapters/ch03}\n\\input{chapters/dapan}\n");
    await writeFile(join(d, "chapters", "ch01.tex"), "\\input{chapters/ch01-b}\n\\input{chapters/ch01-a.tex} % \\input{x}\n");
    await writeFile(join(d, "chapters", "ch03.tex"), "\\input{chapters/ch03-a}\n");
    expect(listExamFiles(d)).toEqual(["chapters/ch01-b.tex", "chapters/ch01-a.tex", "chapters/ch03-a.tex"]);
  });
  it("không có chương nào: mảng rỗng", async () => {
    expect(listExamFiles(await tmp())).toEqual([]);
  });
});

describe("config và preamble", () => {
  it("readBodeTitle", () => {
    expect(readBodeTitle("% \\renewcommand{\\bodetitle}{X}\n\\renewcommand{\\bodetitle}{21 ĐỀ\n THỰC CHIẾN}")).toBe("21 ĐỀ THỰC CHIẾN");
    expect(readBodeTitle("nothing")).toBeNull();
  });
  it("buildPreamble lấy font và gói từ dethi.sty, đổi RequirePackage thành usepackage", () => {
    const p = buildPreamble(
      "\\RequirePackage{fontspec}\n\\setmainfont{X}[\n Extension=.otf\n]\n\\RequirePackage{amsmath}\n\\RequirePackage{xcolor}\n\\RequirePackage{hyperref}\n\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\foo}{x}\n",
    );
    expect(p).toContain("\\usepackage{fontspec}");
    expect(p).toContain("\\setmainfont{X}");
    expect(p).toContain("\\usepackage{xcolor}");
    expect(p).toContain("\\newcommand{\\R}");
    expect(p).not.toContain("hyperref");
    expect(p).not.toContain("\\foo");
    expect(p).not.toContain("RequirePackage");
    expect(buildPreamble(null)).toContain("\\usepackage{tikz}");
  });
});

describe("convertProject (mini-project, --skip-figures)", () => {
  it("tạo bundle hợp lệ, ảnh giữ chỗ, cảnh báo", async () => {
    const out = await tmp();
    const res = await convertProject(mini, out, { codePrefix: "test", skipFigures: true });
    expect(res.exams).toHaveLength(1);
    expect(res.exams[0].code).toBe("test-de01");
    expect(res.exams[0].questions).toBe(4);
    expect(res.failed).toEqual([]);

    const json = JSON.parse(await readFile(join(out, "test-de01", "exam.json"), "utf8"));
    const v = validateBundle(json);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.bundle.exam.title).toBe("BỘ ĐỀ THỬ — Đề số 01");
    expect(v.bundle.questions.map((q) => q.type)).toEqual(["short_answer", "mcq", "mcq", "true_false"]);
    expect(v.bundle.questions.map((q) => ("answer" in q ? q.answer : undefined))).toEqual(["25", "B", "D", [true, false, true, true]]);
    expect(v.bundle.questions.every((q) => !q.tags?.includes("can-kiem-tra"))).toBe(true);

    const srcs = collectImageSrcs(v.bundle);
    expect(srcs.length).toBe(2);
    const files = await readdir(join(out, "test-de01", "images"));
    for (const s of srcs) expect(files).toContain(s.replace(/^images\//, ""));

    expect(res.warnings.some((w) => w.includes("bỏ qua render hình"))).toBe(true);
    expect(res.warnings.every((w) => w.startsWith("[test-de01]") || w.startsWith("dapan.tex"))).toBe(true);
    // "bảng đáp án demh" không có đề tương ứng
    expect(res.warnings.some((w) => w.includes('"demh"') && w.includes("không có đề"))).toBe(true);
  });
  it("tiền tố không hợp lệ", async () => {
    await expect(convertProject(mini, await tmp(), { codePrefix: "Bad Prefix!", skipFigures: true })).rejects.toThrow();
  });
  it("thiếu book.pdf khi không skip: cảnh báo từng hình nhưng vẫn ra bundle (exec giả không bị gọi cho pdfcrop)", async () => {
    const out = await tmp();
    const res = await convertProject(mini, out, {
      codePrefix: "test",
      exec: async () => {
        throw Object.assign(new Error("x"), { code: "ENOENT" });
      },
    });
    expect(res.exams).toHaveLength(1);
    expect(res.warnings.some((w) => w.includes("de01-g1-1") && w.includes("PDF"))).toBe(true);
    expect(res.warnings.some((w) => w.includes("de01-c04-1") && w.includes("xelatex"))).toBe(true);
    expect(existsSync(join(out, "test-de01", "images", "de01-g1-1.webp"))).toBe(true);
    expect(existsSync(join(out, "test-de01", "images", "de01-c04-1.webp"))).toBe(true);
  });
  it("dự án không có dapan.tex: cảnh báo, câu gắn can-kiem-tra, vẫn hợp lệ", async () => {
    const d = await tmp();
    await mkdir(join(d, "chapters"));
    await writeFile(join(d, "chapters", "ch01.tex"), "\\input{chapters/ch01-de02}\n");
    await writeFile(join(d, "chapters", "ch01-de02.tex"), "\\de{2}{}\n\\cau{Hỏi}\\hsaO\n");
    const out = await tmp();
    const res = await convertProject(d, out, { codePrefix: "zz", skipFigures: true });
    expect(res.exams[0].code).toBe("zz-de02");
    expect(res.warnings.some((w) => w.includes("dapan.tex"))).toBe(true);
    const json = JSON.parse(await readFile(join(out, "zz-de02", "exam.json"), "utf8"));
    expect(json.questions[0].tags).toEqual(["can-kiem-tra"]);
    expect(validateBundle(json).ok).toBe(true);
  });
});

describe("cli", () => {
  it("buildProgram có lệnh convert với đủ tuỳ chọn", () => {
    const p = buildProgram();
    const c = p.commands.find((x) => x.name() === "convert");
    expect(c).toBeTruthy();
    const longs = c!.options.map((o) => o.long);
    expect(longs).toEqual(expect.arrayContaining(["--out", "--prefix", "--book", "--skip-figures"]));
  });
  it("chạy convert qua commander", async () => {
    const out = await tmp();
    const p = buildProgram();
    await p.parseAsync(["node", "ttc", "convert", mini, "-o", out, "--prefix", "cli", "--skip-figures"]);
    expect(existsSync(join(out, "cli-de01", "exam.json"))).toBe(true);
  });
});
