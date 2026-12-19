// File cho giáo viên tải từ web (/tai-ve/...), sinh ra khi build. Giáo viên không có quyền vào repo,
// nên công cụ, đề mẫu và hướng dẫn phải đi cùng trang web.
import { build } from "esbuild";
import { zipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

/** Liệt kê từng file (không quét thư mục) để không bao giờ lỡ đóng gói đề thật hay file riêng. */
const SAMPLE_FILES = [
  "chapters/ch01-de01.tex",
  "chapters/ch01-de02.tex",
  "chapters/ch01.tex",
  "chapters/dapan.tex",
  "config.tex",
  "dethi.sty",
  "images/tam-giac.png",
  "main.tex",
];

/** CLI đóng thành một file, chạy chỉ cần Node. `sharp` là thư viện native nên để ngoài; CLI tự chạy được khi thiếu. */
async function bundleCli(): Promise<Uint8Array> {
  const r = await build({
    entryPoints: [at("../../tools/ttc-cli/src/cli.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "esm",
    external: ["sharp"],
    write: false,
    logLevel: "silent",
    // commander là CommonJS: trong file ESM cần có `require` để nạp module có sẵn của Node.
    banner: { js: 'import { createRequire as __ttcRequire } from "node:module";\nconst require = __ttcRequire(import.meta.url);' },
  });
  return r.outputFiles[0]!.contents;
}

async function sampleZip(): Promise<Uint8Array> {
  const entries: Record<string, Uint8Array> = {};
  for (const f of SAMPLE_FILES) entries[`de-mau/${f}`] = new Uint8Array(await readFile(at(`../../docs/examples/dethi-mau/${f}`)));
  return zipSync(entries);
}

async function guide(): Promise<Uint8Array> {
  const md = await readFile(at("./src/content/huong-dan-nhap-de.md"), "utf8");
  return new TextEncoder().encode(
    `# Hướng dẫn nhập đề\n\nThay <ĐỊA_CHỈ_WEB> bằng địa chỉ trang web Toán Thực Chiến.\n\n${md.replaceAll("{{SERVER}}", "<ĐỊA_CHỈ_WEB>")}`,
  );
}

export async function buildDownloads(): Promise<Map<string, Uint8Array>> {
  const [cli, zip, md] = await Promise.all([bundleCli(), sampleZip(), guide()]);
  return new Map([
    ["ttc.mjs", cli],
    ["de-mau.zip", zip],
    ["huong-dan-nhap-de.md", md],
  ]);
}

const TYPES: Record<string, string> = { mjs: "text/javascript", zip: "application/zip", md: "text/markdown; charset=utf-8" };

export function downloads(): Plugin {
  return {
    name: "ttc-downloads",
    async generateBundle() {
      for (const [name, source] of await buildDownloads()) this.emitFile({ type: "asset", fileName: `tai-ve/${name}`, source });
    },
    // `vite dev`: sinh tại chỗ.
    configureServer(server) {
      server.middlewares.use("/tai-ve", (req, res, next) => {
        const name = (req.url ?? "").split("?")[0]!.slice(1);
        buildDownloads().then((files) => {
          const body = files.get(name);
          if (!body) return next();
          res.setHeader("content-type", TYPES[name.split(".").pop()!]!);
          res.setHeader("content-disposition", "attachment");
          res.end(body);
        }, next);
      });
    },
  };
}
