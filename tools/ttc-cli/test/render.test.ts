import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  PLACEHOLDER_PNG, parsePdfinfoPageSize, parseTrim, pdftocairoCropArgs, renderFigure, writePlaceholder, type ExecFn,
} from "../src/figures/render";

async function tmpDir() {
  return mkdtemp(join(tmpdir(), "ttc-render-test-"));
}
const opts = (dir: string, extra: object = {}) => ({ projectDir: dir, bookPdf: null, outFile: join(dir, "out", "x.webp"), preamble: "\\usepackage{tikz}", ...extra });

async function pngBuf(w = 4, h = 3) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer();
}

describe("pdftocairoCropArgs", () => {
  it("-r 200, -x/-y/-W/-H và -singlefile", () => {
    const s = 200 / 72;
    const trim = parseTrim("1bp 2bp 3bp 4bp")!; // l b r t
    expect(trim).toEqual({ l: 1, b: 2, r: 3, t: 4 });
    const args = pdftocairoCropArgs(5, trim, { w: 595.276, h: 841.89 }, 200, "book.pdf", "/tmp/crop");
    expect(args).toEqual([
      "-png", "-r", "200", "-f", "5", "-l", "5",
      "-x", String(Math.floor(1 * s)),
      "-y", String(Math.floor(4 * s)),
      "-W", String(Math.floor((595.276 - 1 - 3) * s)),
      "-H", String(Math.floor((841.89 - 4 - 2) * s)),
      "-singlefile", "book.pdf", "/tmp/crop",
    ]);
    expect(args).toContain("-singlefile");
  });
  it("trim hợp lệ/không hợp lệ", () => {
    expect(parseTrim("0 0 0 0")).toEqual({ l: 0, b: 0, r: 0, t: 0 });
    expect(parseTrim("1bp 2bp 3bp")).toBeNull();
    expect(parseTrim("1bp x 3bp 4bp")).toBeNull();
    expect(parseTrim("72.27pt 0bp 0bp 0bp")!.l).toBeCloseTo(72, 5);
  });
  it("đọc kích thước trang từ pdfinfo", () => {
    expect(parsePdfinfoPageSize("Pages:  242\nPage    5 size: 595.276 x 841.89 pts (A4)\n")).toEqual({ w: 595.276, h: 841.89 });
    expect(parsePdfinfoPageSize("nothing")).toBeNull();
  });
});

describe("renderFigure", () => {
  it("pdfcrop: gọi pdfinfo rồi pdftocairo đúng tham số, ra webp thật", async () => {
    const dir = await tmpDir();
    const pdf = join(dir, "book.pdf");
    await writeFile(pdf, "%PDF-fake");
    const calls: { cmd: string; args: string[] }[] = [];
    const exec: ExecFn = async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === "pdfinfo") return { code: 0, stdout: "Page    5 size: 600 x 800 pts (A4)\n", stderr: "" };
      if (cmd === "pdftocairo") {
        await writeFile(args[args.length - 1] + ".png", await pngBuf());
        return { code: 0, stdout: "", stderr: "" };
      }
      throw new Error("không mong đợi " + cmd);
    };
    const o = opts(dir, { bookPdf: pdf, exec });
    const w = await renderFigure({ id: "de01-c01-1", kind: "pdfcrop", page: 5, trim: "10bp 20bp 30bp 40bp" }, o);
    expect(w).toBeNull();
    expect(calls[0]).toEqual({ cmd: "pdfinfo", args: ["-f", "5", "-l", "5", pdf] });
    const s = 200 / 72;
    expect(calls[1].cmd).toBe("pdftocairo");
    expect(calls[1].args.slice(0, 16)).toEqual([
      "-png", "-r", "200", "-f", "5", "-l", "5",
      "-x", String(Math.floor(10 * s)), "-y", String(Math.floor(40 * s)),
      "-W", String(Math.floor((600 - 10 - 30) * s)), "-H", String(Math.floor((800 - 40 - 20) * s)),
      "-singlefile",
    ]);
    expect(calls[1].args[16]).toBe(pdf);
    const meta = await sharp(o.outFile).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(4);
  });
  it("pdfcrop thiếu book.pdf: cảnh báo + placeholder hợp lệ", async () => {
    const dir = await tmpDir();
    const o = opts(dir);
    const w = await renderFigure({ id: "de01-c01-1", kind: "pdfcrop", page: 5, trim: "1bp 2bp 3bp 4bp" }, o);
    expect(w).toContain("de01-c01-1");
    expect(w).toContain("PDF");
    const meta = await sharp(o.outFile).metadata();
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([1, 1]);
  });
  it("thiếu công cụ (ENOENT): cảnh báo + placeholder", async () => {
    const dir = await tmpDir();
    const pdf = join(dir, "book.pdf");
    await writeFile(pdf, "x");
    const exec: ExecFn = async () => {
      throw Object.assign(new Error("spawn pdfinfo ENOENT"), { code: "ENOENT" });
    };
    const o = opts(dir, { bookPdf: pdf, exec });
    const w = await renderFigure({ id: "a", kind: "pdfcrop", page: 1, trim: "0 0 0 0" }, o);
    expect(w).toContain("pdfinfo");
    expect(existsSync(o.outFile)).toBe(true);
    const x = await renderFigure({ id: "b", kind: "tikz", source: "\\begin{tikzpicture}\\end{tikzpicture}" }, { ...o, outFile: join(dir, "t.webp") });
    expect(x).toContain("xelatex");
    expect(existsSync(join(dir, "t.webp"))).toBe(true);
  });
  it("công cụ trả mã lỗi: cảnh báo kèm stderr", async () => {
    const dir = await tmpDir();
    const exec: ExecFn = async () => ({ code: 1, stdout: "", stderr: "! Undefined control sequence." });
    const o = opts(dir, { exec });
    const w = await renderFigure({ id: "t", kind: "tex-render", source: "x" }, o);
    expect(w).toContain("Undefined control sequence");
    expect(existsSync(o.outFile)).toBe(true);
  });
  it("tikz: viết fig.tex standalone với preamble, chạy xelatex rồi pdftocairo", async () => {
    const dir = await tmpDir();
    const calls: { cmd: string; args: string[]; cwd?: string }[] = [];
    let texSrc = "";
    const exec: ExecFn = async (cmd, args, ex) => {
      calls.push({ cmd, args, cwd: ex?.cwd });
      if (cmd === "xelatex") texSrc = await readFile(join(ex!.cwd!, "fig.tex"), "utf8");
      if (cmd === "pdftocairo") await writeFile(join(ex!.cwd!, "fig.png"), await pngBuf());
      return { code: 0, stdout: "", stderr: "" };
    };
    const o = opts(dir, { exec, preamble: "\\usepackage{tikz}\n\\usepackage{xcolor}" });
    const w = await renderFigure({ id: "de01-c04-1", kind: "tikz", source: "\\begin{tikzpicture}\\draw (0,0)--(1,1);\\end{tikzpicture}" }, o);
    expect(w).toBeNull();
    expect(calls.map((c) => c.cmd)).toEqual(["xelatex", "pdftocairo"]);
    expect(calls[0].args).toEqual(["-interaction=nonstopmode", "-halt-on-error", "fig.tex"]);
    expect(calls[1].args).toEqual(["-png", "-r", "200", "-singlefile", "fig.pdf", "fig"]);
    expect(texSrc.startsWith("\\documentclass[border=2pt]{standalone}")).toBe(true);
    expect(texSrc).toContain("\\usepackage{xcolor}");
    expect(texSrc).toContain("\\draw (0,0)--(1,1);");
    expect(texSrc).toContain("\\begin{document}");
    expect(texSrc).not.toContain("\\usepackage{tkz-tab}");
    expect((await sharp(o.outFile).metadata()).format).toBe("webp");
  });
  it("tikz có \\tkzTab thì tự thêm \\usepackage{tkz-tab} vào fig.tex", async () => {
    const dir = await tmpDir();
    let texSrc = "";
    const exec: ExecFn = async (cmd, _args, ex) => {
      if (cmd === "xelatex") texSrc = await readFile(join(ex!.cwd!, "fig.tex"), "utf8");
      if (cmd === "pdftocairo") await writeFile(join(ex!.cwd!, "fig.png"), await pngBuf());
      return { code: 0, stdout: "", stderr: "" };
    };
    const o = opts(dir, { exec, preamble: "\\usepackage{tikz}" });
    const w = await renderFigure(
      { id: "de01-c05-1", kind: "tikz", source: "\\begin{tikzpicture}\\tkzTabInit{$x$/1,$y'$/1,$y$/2}{$0$,$1$}\\end{tikzpicture}" },
      o,
    );
    expect(w).toBeNull();
    expect(texSrc).toContain("\\usepackage{tkz-tab}");
  });
  it("file png -> webp bằng sharp (không cần công cụ ngoài); thiếu phần mở rộng thì dò", async () => {
    const dir = await tmpDir();
    await writeFile(join(dir, "pic.png"), await pngBuf(6, 2));
    const o = opts(dir);
    expect(await renderFigure({ id: "f", kind: "file", path: "pic.png" }, o)).toBeNull();
    expect((await sharp(o.outFile).metadata()).width).toBe(6);
    const o2 = { ...o, outFile: join(dir, "o2.webp") };
    expect(await renderFigure({ id: "f2", kind: "file", path: "pic" }, o2)).toBeNull();
    expect((await sharp(o2.outFile).metadata()).format).toBe("webp");
  });
  it("file không tồn tại: cảnh báo + placeholder", async () => {
    const dir = await tmpDir();
    const o = opts(dir);
    const w = await renderFigure({ id: "m", kind: "file", path: "nope.png" }, o);
    expect(w).toContain("nope.png");
    expect((await sharp(o.outFile).metadata()).width).toBe(1);
  });
  it("placeholder là PNG hợp lệ và ghi được ra .png", async () => {
    const dir = await tmpDir();
    expect((await sharp(PLACEHOLDER_PNG).metadata()).format).toBe("png");
    await writePlaceholder(join(dir, "p.png"));
    expect((await sharp(join(dir, "p.png")).metadata()).format).toBe("png");
  });
});
