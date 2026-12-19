import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { validateBundle, type ExamBundle } from "@ttc/core";
import { renderFigure, writePlaceholder, type ExecFn, type SharpLoader } from "../figures/render";
import { readGroup, skipSpaces, stripComments, TexError } from "../tex/reader";
import { attachAnswers } from "./merge";
import { parseDapan } from "./parse-dapan";
import { parseDethiExam } from "./parse-exam";

const pad2 = (n: number) => String(n).padStart(2, "0");

function inputsOf(tex: string): string[] {
  const out: string[] = [];
  const s = stripComments(tex);
  const re = /\\input\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1].trim());
  return out;
}

const withTex = (p: string) => (/\.tex$/i.test(p) ? p : `${p}.tex`);

/** Các file đề theo đúng thứ tự `\input` trong `chapters/ch01.tex` (hoặc các chương `\input` trong main.tex). Dòng bị chú thích thì bỏ qua. */
export function listExamFiles(projectDir: string): string[] {
  let indexFiles = ["chapters/ch01.tex"];
  const mainPath = join(projectDir, "main.tex");
  if (existsSync(mainPath)) {
    const fromMain = inputsOf(readFileSyncSafe(mainPath)).filter((p) => /^chapters\/ch\d+$/i.test(p.replace(/\.tex$/i, ""))).map(withTex);
    if (fromMain.length > 0) indexFiles = fromMain;
  }
  const out: string[] = [];
  for (const idx of indexFiles) {
    const p = join(projectDir, idx);
    if (!existsSync(p)) continue;
    for (const inc of inputsOf(readFileSyncSafe(p))) {
      const f = withTex(inc);
      if (/(^|\/)dapan\.tex$/i.test(f)) continue;
      out.push(f);
    }
  }
  return out;
}

function readFileSyncSafe(p: string): string {
  return readFileSync(p, "utf8").replace(/^\uFEFF/, "");
}

/** Lấy nội dung của `\renewcommand{\bodetitle}{...}` trong config.tex. */
export function readBodeTitle(config: string): string | null {
  const s = stripComments(config);
  const m = /\\(?:re)?newcommand\s*\{\\bodetitle\}\s*(?=\{)/.exec(s);
  if (!m) return null;
  try {
    return readGroup(s, skipSpaces(s, m.index + m[0].length)).content.replace(/\s+/g, " ").trim();
  } catch (e) {
    if (e instanceof TexError) return null;
    throw e;
  }
}

/** Dựng preamble cho `standalone` từ `dethi.sty`: font, gói toán, tikz và macro toán. */
export function buildPreamble(sty: string | null): string {
  const base = [
    "\\usepackage{fontspec}",
    "\\usepackage[vietnamese]{babel}",
    "\\usepackage{unicode-math}",
    "\\usepackage{amsmath}",
    "\\usepackage{xcolor}",
    "\\usepackage{tikz}",
    "\\usepackage{array}",
  ];
  if (!sty) return base.join("\n");
  const s = stripComments(sty);
  const lines: string[] = [];
  const fontsStart = s.indexOf("\\RequirePackage{fontspec}");
  const fontsEnd = s.indexOf("\\RequirePackage{amsmath}");
  if (fontsStart >= 0 && fontsEnd > fontsStart) {
    lines.push(s.slice(fontsStart, fontsEnd + "\\RequirePackage{amsmath}".length));
  } else lines.push(...base.slice(0, 4));
  for (const pkg of ["xcolor", "colortbl", "graphicx", "tikz", "array", "booktabs", "adjustbox"]) {
    if (new RegExp(`\\\\RequirePackage\\{${pkg}\\}`).test(s)) lines.push(`\\RequirePackage{${pkg}}`);
  }
  for (const m of s.matchAll(/^\\(?:newcommand|definecolor)\{\\?[A-Za-z]+\}.*$/gm)) {
    if (/^\\newcommand\{\\(R|N|Z|Q|imp|sqq|st|abs|vect|degree|sd|heva|hoac)\}/.test(m[0]) || m[0].startsWith("\\definecolor")) lines.push(m[0]);
  }
  return lines.join("\n").replace(/\\RequirePackage/g, "\\usepackage");
}

export type ConvertOptions = {
  codePrefix: string;
  book?: string;
  skipFigures?: boolean;
  /** Dùng cho test. */
  exec?: ExecFn;
  loadSharp?: SharpLoader;
};

export type ConvertResult = {
  exams: { code: string; dir: string; questions: number }[];
  warnings: string[];
  /** Mã các đề không ghi được vì bundle không hợp lệ. */
  failed: string[];
};

export async function convertProject(projectDir: string, outDir: string, o: ConvertOptions): Promise<ConvertResult> {
  const root = resolve(projectDir);
  const out = resolve(outDir);
  const prefix = o.codePrefix.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(prefix)) throw new Error(`tiền tố mã đề không hợp lệ: "${o.codePrefix}" (chỉ dùng a-z, 0-9, dấu gạch ngang)`);
  const warnings: string[] = [];
  const failed: string[] = [];
  const exams: ConvertResult["exams"] = [];

  const configPath = join(root, "config.tex");
  const bodeTitle = existsSync(configPath) ? readBodeTitle(readFileSyncSafe(configPath)) : null;
  if (!bodeTitle) warnings.push("không đọc được \\bodetitle trong config.tex, dùng tiền tố làm tên bộ đề");
  const stylePath = join(root, "dethi.sty");
  const preamble = buildPreamble(existsSync(stylePath) ? readFileSyncSafe(stylePath) : null);

  const dapanPath = join(root, "chapters", "dapan.tex");
  let dapan: ReturnType<typeof parseDapan> | null = null;
  if (existsSync(dapanPath)) dapan = parseDapan(readFileSyncSafe(dapanPath), (m) => warnings.push(`dapan.tex: ${m}`));
  else warnings.push("không có chapters/dapan.tex: mọi câu dùng đáp án giữ chỗ");

  let bookPdf: string | null = null;
  if (o.book) bookPdf = resolve(o.book);
  else if (existsSync(join(root, "src", "book.pdf"))) bookPdf = join(root, "src", "book.pdf");

  const files = listExamFiles(root);
  if (files.length === 0) warnings.push("không tìm thấy \\input{chapters/...} nào trong chapters/ch01.tex");
  const usedKeys = new Set<string>();
  const seenCodes = new Set<string>();

  for (const rel of files) {
    const full = join(root, rel);
    if (!existsSync(full)) {
      warnings.push(`${rel}: file không tồn tại`);
      continue;
    }
    const parsed = parseDethiExam(readFileSyncSafe(full), basename(rel));
    const code = `${prefix}-${parsed.code}`;
    const tag = `[${code}]`;
    const w = (m: string) => warnings.push(`${tag} ${m}`);
    if (seenCodes.has(code)) {
      w(`${rel}: trùng mã đề, bỏ qua file này`);
      continue;
    }
    seenCodes.add(code);
    parsed.warnings.forEach(w);

    const key = parsed.kind === "demh" ? "demh" : parsed.number != null ? pad2(parsed.number) : null;
    let answers: Map<number, string> | undefined;
    if (dapan && key) {
      answers = dapan.get(key);
      if (answers) usedKeys.add(key);
    }
    const questions = attachAnswers(parsed.questions, answers, w);

    const title = `${bodeTitle ?? prefix} — ${parsed.kind === "demh" ? "Đề minh họa" : `Đề số ${pad2(parsed.number ?? 0)}`}`;
    const bundle = {
      format: "ttc-exam/v1" as const,
      exam: { title, code, tags: [prefix] },
      groups: parsed.groups,
      questions,
    };
    const v = validateBundle(bundle);
    if (!v.ok) {
      failed.push(code);
      for (const i of v.issues) w(`LỖI bundle không hợp lệ: ${i.path}: ${i.message}`);
      continue;
    }

    const dir = join(out, code);
    const imgDir = join(dir, "images");
    await mkdir(imgDir, { recursive: true });
    if (o.skipFigures) {
      for (const f of parsed.figures) await writePlaceholder(join(imgDir, `${f.id}.webp`), o.loadSharp);
      if (parsed.figures.length) w(`bỏ qua render hình (--skip-figures): ${parsed.figures.length} hình dùng ảnh giữ chỗ`);
    } else {
      for (const f of parsed.figures) {
        const msg = await renderFigure(f, { projectDir: root, bookPdf, outFile: join(imgDir, `${f.id}.webp`), preamble, exec: o.exec, loadSharp: o.loadSharp });
        if (msg) w(msg);
      }
    }
    // Không có sharp thì ảnh giữ đuôi gốc (png, jpg): sửa `src` trỏ đúng file đã ghi.
    let json = JSON.stringify(v.bundle satisfies ExamBundle, null, 2);
    for (const f of parsed.figures) {
      if (existsSync(join(imgDir, `${f.id}.webp`))) continue;
      const ext = [".png", ".jpg", ".jpeg"].find((e) => existsSync(join(imgDir, f.id + e)));
      if (ext) json = json.replaceAll(`"images/${f.id}.webp"`, `"images/${f.id}${ext}"`);
    }
    await writeFile(join(dir, "exam.json"), json + "\n", "utf8");
    exams.push({ code, dir, questions: parsed.questions.length });
  }

  if (dapan) {
    for (const k of dapan.keys()) if (!usedKeys.has(k)) warnings.push(`dapan.tex: có bảng đáp án "${k}" nhưng không có đề tương ứng`);
  }
  return { exams, warnings, failed };
}
