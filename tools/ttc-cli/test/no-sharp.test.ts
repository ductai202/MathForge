import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectImageSrcs, validateBundle } from "@ttc/core";
import { describe, expect, it } from "vitest";
import { convertProject } from "../src/dethi/project";

const sample = fileURLToPath(new URL("../../../docs/examples/dethi-mau", import.meta.url));
const tmp = () => mkdtemp(join(tmpdir(), "ttc-nosharp-"));
const noTools = async () => {
  throw Object.assign(new Error("x"), { code: "ENOENT" });
};

describe("convert khi không có sharp (file ttc.mjs tải từ web, máy chỉ có Node)", () => {
  it("giữ ảnh PNG gốc, ảnh giữ chỗ là PNG, exam.json trỏ đúng file", async () => {
    const out = await tmp();
    const res = await convertProject(sample, out, { codePrefix: "vidu", exec: noTools, loadSharp: async () => null });
    expect(res.failed).toEqual([]);
    expect(res.exams.map((e) => e.code)).toEqual(["vidu-de01", "vidu-de02"]);
    let images = 0;
    for (const e of res.exams) {
      const v = validateBundle(JSON.parse(await readFile(join(e.dir, "exam.json"), "utf8")));
      expect(v.ok).toBe(true);
      if (!v.ok) return;
      const files = await readdir(join(e.dir, "images"));
      for (const src of collectImageSrcs(v.bundle)) {
        images++;
        expect(src).toMatch(/\.png$/);
        expect(files).toContain(src.slice("images/".length));
        expect(existsSync(join(e.dir, src))).toBe(true);
        expect((await readFile(join(e.dir, src))).subarray(1, 4).toString()).toBe("PNG");
      }
    }
    expect(images).toBeGreaterThan(0);
  });
});
