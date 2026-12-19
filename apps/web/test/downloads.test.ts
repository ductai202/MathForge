// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildDownloads } from "../downloads";

const text = (b: Uint8Array) => Buffer.from(b).toString("utf8");

describe("file tải về (/tai-ve)", () => {
  it("đề mẫu chỉ gồm các file mẫu đã liệt kê; hướng dẫn .md không còn chỗ giữ chỗ", async () => {
    const files = await buildDownloads();
    expect([...files.keys()].sort()).toEqual(["de-mau.zip", "huong-dan-nhap-de.md", "ttc.mjs"]);
    expect(Object.keys(unzipSync(files.get("de-mau.zip")!)).sort()).toEqual([
      "de-mau/chapters/ch01-de01.tex",
      "de-mau/chapters/ch01-de02.tex",
      "de-mau/chapters/ch01.tex",
      "de-mau/chapters/dapan.tex",
      "de-mau/config.tex",
      "de-mau/dethi.sty",
      "de-mau/images/tam-giac.png",
      "de-mau/main.tex",
    ]);
    const md = text(files.get("huong-dan-nhap-de.md")!);
    expect(md).not.toContain("{{");
    expect(md).toContain("<ĐỊA_CHỈ_WEB>/tai-ve/ttc.mjs");
  });

  it("ttc.mjs chạy được trong thư mục trống, không có node_modules, và chuyển được đề mẫu", async () => {
    const files = await buildDownloads();
    const dir = mkdtempSync(join(tmpdir(), "ttc-dl-"));
    try {
      writeFileSync(join(dir, "ttc.mjs"), files.get("ttc.mjs")!);
      for (const [name, data] of Object.entries(unzipSync(files.get("de-mau.zip")!))) {
        const { mkdirSync } = await import("node:fs");
        mkdirSync(join(dir, name, ".."), { recursive: true });
        writeFileSync(join(dir, name), data);
      }
      const run = (...args: string[]) => execFileSync(process.execPath, ["ttc.mjs", ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" });
      expect(run("--help")).toContain("convert");
      expect(run("convert", "de-mau", "-o", "bundle-out", "--prefix", "vidu")).toContain("Đã chuyển 2 đề, 6 câu");
      const exam = readFileSync(join(dir, "bundle-out", "vidu-de01", "exam.json"), "utf8");
      expect(exam).toContain(".png");
      expect(exam).not.toContain(".webp");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
