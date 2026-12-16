import { Command } from "commander";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { convertProject } from "./dethi/project";

/** Mỗi lệnh đăng ký vào chương trình bằng một hàm `registerXxx(program)`. Thêm lệnh mới: viết hàm rồi thêm vào `REGISTRARS`. */
export function registerConvert(program: Command): void {
  program
    .command("convert")
    .description("Chuyển project LaTeX `dethi` thành các bundle ttc-exam/v1 (exam.json + images/)")
    .argument("<projectDir>", "thư mục project (có chapters/, config.tex, dethi.sty)")
    .requiredOption("-o, --out <dir>", "thư mục xuất bundle")
    .requiredOption("--prefix <prefix>", "tiền tố mã đề, ví dụ hsa21 -> hsa21-de01")
    .option("--book <pdf>", "file PDF gốc để cắt hình \\hinh (mặc định <projectDir>/src/book.pdf)")
    .option("--skip-figures", "không render hình, dùng ảnh giữ chỗ")
    .action(async (projectDir: string, opts: { out: string; prefix: string; book?: string; skipFigures?: boolean }) => {
      const res = await convertProject(projectDir, opts.out, { codePrefix: opts.prefix, book: opts.book, skipFigures: opts.skipFigures });
      for (const w of res.warnings) console.error(`cảnh báo: ${w}`);
      const total = res.exams.reduce((n, e) => n + e.questions, 0);
      console.log(`Đã chuyển ${res.exams.length} đề, ${total} câu, ${res.warnings.length} cảnh báo.`);
      console.log(`Kết quả nằm trong: ${resolve(opts.out)}`);
      if (res.failed.length > 0) {
        console.error(`Có ${res.failed.length} đề không hợp lệ và chưa được ghi: ${res.failed.join(", ")}`);
        process.exitCode = 1;
      }
    });
}

export const REGISTRARS: Array<(program: Command) => void> = [registerConvert];

export function buildProgram(): Command {
  const program = new Command();
  program.name("ttc").description("Công cụ dòng lệnh của Toán Thực Chiến").exitOverride();
  for (const register of REGISTRARS) register(program);
  return program;
}

export async function main(argv: string[] = process.argv): Promise<void> {
  const program = buildProgram();
  try {
    await program.parseAsync(argv);
  } catch (e) {
    const err = e as { code?: string; exitCode?: number; message?: string };
    if (err.code === "commander.helpDisplayed" || err.code === "commander.version") return;
    if (err.code?.startsWith("commander.")) {
      process.exitCode = err.exitCode ?? 1;
      return;
    }
    console.error(`Lỗi: ${err.message ?? String(e)}`);
    process.exitCode = 1;
  }
}

function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) void main();
