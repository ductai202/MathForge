import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import type { FigureRef } from "../dethi/parse-exam";

export type ExecResult = { code: number; stdout: string; stderr: string };
/** Chạy một lệnh ngoài. Phải reject với `error.code === "ENOENT"` khi không có công cụ. */
export type ExecFn = (cmd: string, args: string[], opts?: { cwd?: string }) => Promise<ExecResult>;

export const defaultExec: ExecFn = (cmd, args, opts) =>
  new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { cwd: opts?.cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => resolvePromise({ code: code ?? -1, stdout, stderr }));
  });

/** Thư viện ảnh `sharp` là tuỳ chọn: file `ttc.mjs` tải từ web chạy chỉ với Node, khi đó ảnh giữ nguyên định dạng gốc. */
export type SharpLoader = () => Promise<typeof import("sharp") | null>;
export const loadSharp: SharpLoader = () => import("sharp").then((m) => m.default as unknown as typeof import("sharp"), () => null);

const withExt = (file: string, ext: string) => file.slice(0, file.length - extname(file).length) + ext;

export type RenderOptions = {
  loadSharp?: SharpLoader;
  projectDir: string;
  bookPdf: string | null;
  outFile: string;
  preamble: string;
  dpi?: number;
  exec?: ExecFn;
};

/** PNG 1x1 trong suốt, dùng làm ảnh giữ chỗ. */
export const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Ghi ảnh giữ chỗ 1x1 (webp nếu `outFile` kết thúc bằng .webp, ngược lại PNG). */
export async function writePlaceholder(outFile: string, load: SharpLoader = loadSharp): Promise<void> {
  await mkdir(dirname(outFile), { recursive: true });
  const sharp = outFile.toLowerCase().endsWith(".webp") ? await load() : null;
  if (sharp) await sharp(PLACEHOLDER_PNG).webp({ quality: 85 }).toFile(outFile);
  else await writeFile(withExt(outFile, ".png"), PLACEHOLDER_PNG);
}

/** Đọc `trim` của LaTeX (`l b r t`, đơn vị bp/pt, mặc định bp) thành số bp. */
export function parseTrim(trim: string): { l: number; b: number; r: number; t: number } | null {
  const parts = trim.trim().split(/\s+/);
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => {
    const m = /^(-?[\d.]+)\s*(bp|pt)?$/.exec(p);
    if (!m) return NaN;
    const v = parseFloat(m[1]);
    return m[2] === "pt" ? (v * 72) / 72.27 : v;
  });
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [l, b, r, t] = nums;
  return { l, b, r, t };
}

/** Tham số `pdftocairo` để cắt hình theo trim. `size` là kích thước trang (pt). */
export function pdftocairoCropArgs(
  page: number,
  trim: { l: number; b: number; r: number; t: number },
  size: { w: number; h: number },
  dpi: number,
  pdf: string,
  outBase: string,
): string[] {
  const s = dpi / 72;
  const x = Math.floor(trim.l * s);
  const y = Math.floor(trim.t * s);
  const W = Math.floor((size.w - trim.l - trim.r) * s);
  const H = Math.floor((size.h - trim.t - trim.b) * s);
  return [
    "-png", "-r", String(dpi), "-f", String(page), "-l", String(page),
    "-x", String(x), "-y", String(y), "-W", String(W), "-H", String(H),
    "-singlefile", pdf, outBase,
  ];
}

export function parsePdfinfoPageSize(stdout: string): { w: number; h: number } | null {
  const m = /Page\s+\d+\s+size:\s*([\d.]+)\s*x\s*([\d.]+)\s*pts/i.exec(stdout) ?? /Page size:\s*([\d.]+)\s*x\s*([\d.]+)\s*pts/i.exec(stdout);
  return m ? { w: parseFloat(m[1]), h: parseFloat(m[2]) } : null;
}

class RenderFail extends Error {}

/** Ghi ảnh thành webp; không có sharp thì chép nguyên bản với đuôi theo định dạng gốc (`ext`). */
async function toWebp(input: string | Buffer, outFile: string, load: SharpLoader, ext = ".png"): Promise<void> {
  await mkdir(dirname(outFile), { recursive: true });
  const sharp = await load();
  if (sharp) await sharp(input).webp({ quality: 85 }).toFile(outFile);
  else await writeFile(withExt(outFile, ext), typeof input === "string" ? await readFile(input) : input);
}

async function run(exec: ExecFn, cmd: string, args: string[], cwd?: string): Promise<ExecResult> {
  try {
    const r = await exec(cmd, args, { cwd });
    if (r.code !== 0) throw new RenderFail(`${cmd} lỗi (mã ${r.code}): ${(r.stderr || r.stdout).trim().split("\n").slice(-3).join(" | ")}`);
    return r;
  } catch (e) {
    if (e instanceof RenderFail) throw e;
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") throw new RenderFail(`không tìm thấy công cụ "${cmd}" (cần cài XeLaTeX và poppler)`);
    throw new RenderFail(`${cmd}: ${(e as Error).message}`);
  }
}

/**
 * Render một hình ra `outFile` (webp). Trả về `null` nếu thành công; nếu thất bại hoặc thiếu công cụ thì ghi
 * ảnh giữ chỗ 1x1 và trả về chuỗi cảnh báo.
 */
export async function renderFigure(fig: FigureRef, o: RenderOptions): Promise<string | null> {
  const exec = o.exec ?? defaultExec;
  const load = o.loadSharp ?? loadSharp;
  const dpi = o.dpi ?? 200;
  let tmp: string | null = null;
  try {
    await mkdir(dirname(o.outFile), { recursive: true });
    tmp = await mkdtemp(join(tmpdir(), "ttc-fig-"));
    if (fig.kind === "pdfcrop") {
      if (!o.bookPdf) throw new RenderFail("thiếu file PDF gốc (src/book.pdf hoặc --book)");
      if (!existsSync(o.bookPdf)) throw new RenderFail(`không thấy file PDF gốc: ${o.bookPdf}`);
      const trim = parseTrim(fig.trim);
      if (!trim) throw new RenderFail(`trim không hợp lệ: "${fig.trim}"`);
      const info = await run(exec, "pdfinfo", ["-f", String(fig.page), "-l", String(fig.page), o.bookPdf]);
      const size = parsePdfinfoPageSize(info.stdout);
      if (!size) throw new RenderFail(`không đọc được kích thước trang ${fig.page} từ pdfinfo`);
      const outBase = join(tmp, "crop");
      await run(exec, "pdftocairo", pdftocairoCropArgs(fig.page, trim, size, dpi, o.bookPdf, outBase));
      await toWebp(`${outBase}.png`, o.outFile, load);
    } else if (fig.kind === "file") {
      const base = resolve(o.projectDir, fig.path);
      const candidates = extname(base) ? [base] : [".png", ".jpg", ".jpeg", ".webp", ".pdf"].map((e) => base + e);
      const found = candidates.find((c) => existsSync(c));
      if (!found) throw new RenderFail(`không thấy file hình: ${fig.path}`);
      if (extname(found).toLowerCase() === ".pdf") {
        const outBase = join(tmp, "pdfimg");
        await run(exec, "pdftocairo", ["-png", "-r", String(dpi), "-f", "1", "-l", "1", "-singlefile", found, outBase]);
        await toWebp(`${outBase}.png`, o.outFile, load);
      } else {
        await toWebp(await readFile(found), o.outFile, load, extname(found).toLowerCase());
      }
    } else {
      const needsTkzTab = fig.kind === "tikz" && /\\tkzTab/.test(fig.source) && !/\\usepackage(?:\[[^\]]*\])?\{tkz-tab\}/.test(o.preamble);
      const src = [
        "\\documentclass[border=2pt]{standalone}",
        o.preamble,
        ...(needsTkzTab ? ["\\usepackage{tkz-tab}"] : []),
        "\\begin{document}",
        fig.source,
        "\\end{document}",
        "",
      ].join("\n");
      await writeFile(join(tmp, "fig.tex"), src, "utf8");
      await run(exec, "xelatex", ["-interaction=nonstopmode", "-halt-on-error", "fig.tex"], tmp);
      await run(exec, "pdftocairo", ["-png", "-r", String(dpi), "-singlefile", "fig.pdf", "fig"], tmp);
      await toWebp(join(tmp, "fig.png"), o.outFile, load);
    }
    return null;
  } catch (e) {
    const msg = e instanceof RenderFail ? e.message : `lỗi không rõ: ${(e as Error).message}`;
    await writePlaceholder(o.outFile, load);
    return `hình ${fig.id}: ${msg}; dùng ảnh giữ chỗ`;
  } finally {
    if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
