import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { readBundleZip } from "../src/lib/zip-bundle";

const t = (text: string) => [{ type: "text", text }];
const exam = (code: string, extra: Record<string, unknown> = {}) => ({
  format: "ttc-exam/v1",
  exam: { title: "Đề " + code, code },
  groups: [],
  questions: [
    { type: "mcq", number: 1, content: t("Câu 1"), choices: [t("a"), t("b"), t("c"), t("d")], answer: "A" },
  ],
  ...extra,
});
const zipFile = (files: Record<string, Uint8Array | string>, name = "bundle.zip") => {
  const input: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) input[k] = typeof v === "string" ? strToU8(v) : v;
  return new File([zipSync(input) as BlobPart], name, { type: "application/zip" });
};
const json = (o: unknown) => JSON.stringify(o);

describe("readBundleZip", () => {
  it("reads valid bundles and reports invalid ones (plan case)", async () => {
    const withImg = exam("de01", {
      questions: [{ type: "short_answer", number: 1, content: [{ type: "image", src: "images/a.webp" }], answer: "1" }],
    });
    const bad = { ...exam("de02"), exam: { code: "de02" } };
    const file = zipFile({
      "de01/exam.json": json(withImg),
      "de01/images/a.webp": new Uint8Array([1, 2, 3]),
      "de02/exam.json": json(bad),
    });
    const r = await readBundleZip(file);
    expect(r.bundles).toHaveLength(1);
    expect(r.bundles[0]!.name).toBe("de01");
    expect(r.bundles[0]!.files.has("images/a.webp")).toBe(true);
    expect(r.bundles[0]!.files.get("images/a.webp")!.type).toBe("image/webp");
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]!.name).toBe("de02");
    expect(r.errors[0]!.issues.some((i) => i.path === "exam.title")).toBe(true);
  });

  it("accepts Windows backslash entry names (PowerShell Compress-Archive)", async () => {
    const withImg = exam("win", {
      questions: [{ type: "short_answer", number: 1, content: [{ type: "image", src: "images/a.png" }], answer: "1" }],
    });
    const r = await readBundleZip(zipFile({ "de\\exam.json": json(withImg), "de\\images\\a.png": new Uint8Array([1]) }));
    expect(r.errors).toEqual([]);
    expect(r.bundles[0]!.name).toBe("de");
    expect(r.bundles[0]!.files.has("images/a.png")).toBe(true);
  });

  it("accepts exam.json at the zip root", async () => {
    const r = await readBundleZip(zipFile({ "exam.json": json(exam("goc")) }, "de-goc.zip"));
    expect(r.errors).toEqual([]);
    expect(r.bundles).toHaveLength(1);
    expect(r.bundles[0]!.name).toBe("de-goc");
    expect(r.bundles[0]!.bundle.exam.code).toBe("goc");
  });

  it("handles a wrapping root folder (out/de01/exam.json)", async () => {
    const r = await readBundleZip(
      zipFile({ "out/de01/exam.json": json(exam("de01")), "out/de02/exam.json": json(exam("de02")) }),
    );
    expect(r.bundles.map((b) => b.name)).toEqual(["de01", "de02"]);
  });

  it("only maps images of its own folder", async () => {
    const withImg = (code: string) =>
      exam(code, { questions: [{ type: "short_answer", number: 1, content: [{ type: "image", src: "images/x.png" }], answer: "1" }] });
    const r = await readBundleZip(
      zipFile({
        "a/exam.json": json(withImg("aa")),
        "a/images/x.png": new Uint8Array([1]),
        "b/exam.json": json(withImg("bb")),
        "b/images/x.png": new Uint8Array([2, 2]),
        "b/images/y.svg": new Uint8Array([3]),
      }),
    );
    expect(r.bundles).toHaveLength(2);
    const a = r.bundles.find((b) => b.name === "a")!;
    const b = r.bundles.find((b) => b.name === "b")!;
    expect([...a.files.keys()]).toEqual(["images/x.png"]);
    expect(b.files.get("images/x.png")!.size).toBe(2);
    expect(b.files.get("images/y.svg")!.type).toBe("image/svg+xml");
  });

  it("reports a referenced image missing from the zip", async () => {
    const withImg = exam("de01", {
      questions: [{ type: "short_answer", number: 1, content: [{ type: "image", src: "images/nope.webp" }], answer: "1" }],
    });
    const r = await readBundleZip(zipFile({ "de01/exam.json": json(withImg) }));
    expect(r.bundles).toHaveLength(0);
    expect(r.errors[0]!.issues[0]).toMatchObject({ path: "images/nope.webp" });
  });

  it("reports invalid JSON in exam.json", async () => {
    const r = await readBundleZip(zipFile({ "de01/exam.json": "{ not json" }));
    expect(r.bundles).toHaveLength(0);
    expect(r.errors[0]!.name).toBe("de01");
    expect(r.errors[0]!.issues[0]!.path).toBe("exam.json");
    expect(r.errors[0]!.issues[0]!.message).toMatch(/JSON/);
  });

  it("reports a non-zip file", async () => {
    const r = await readBundleZip(new File(["hello, definitely not a zip"], "x.zip"));
    expect(r.bundles).toEqual([]);
    expect(r.errors[0]!.name).toBe("x.zip");
    expect(r.errors[0]!.issues[0]!.message).toMatch(/zip/);
  });

  it("reports a zip without exam.json", async () => {
    const r = await readBundleZip(zipFile({ "readme.txt": "hi" }));
    expect(r.bundles).toEqual([]);
    expect(r.errors[0]!.issues[0]!.path).toBe("exam.json");
  });

  it("ignores __MACOSX entries and directories", async () => {
    const r = await readBundleZip(
      zipFile({ "de01/exam.json": json(exam("de01")), "__MACOSX/de01/exam.json": "junk", "de01/images/": new Uint8Array() }),
    );
    expect(r.errors).toEqual([]);
    expect(r.bundles).toHaveLength(1);
  });

  it("surfaces semantic issues from validateBundle with their paths", async () => {
    const dup = exam("de03", {
      questions: [
        { type: "short_answer", number: 1, content: t("a"), answer: "1" },
        { type: "short_answer", number: 1, content: t("b"), answer: "2" },
      ],
    });
    const r = await readBundleZip(zipFile({ "de03/exam.json": json(dup) }));
    expect(r.errors[0]!.issues.map((i) => i.path)).toContain("questions[1].number");
  });
});
