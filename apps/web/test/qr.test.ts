import { describe, expect, it } from "vitest";
import { qrSvg } from "../src/lib/qr";

describe("qrSvg", () => {
  it("encodes a URL into a square module grid with a non-empty path", async () => {
    const url = "https://toanthucchien.vn/k/test-hsa-thang-12-x7k2";
    const q = await qrSvg(url);
    expect((q.size - 17) % 4).toBe(0);
    expect(q.size).toBeGreaterThanOrEqual(21);
    expect(q.path).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
  });

  it("is deterministic and differs for different text", async () => {
    const a = await qrSvg("https://a.example/k/m-AAAAAAAA");
    expect(await qrSvg("https://a.example/k/m-AAAAAAAA")).toEqual(a);
    expect((await qrSvg("https://a.example/k/m-BBBBBBBB")).path).not.toBe(a.path);
  });

  it("longer text needs a bigger grid", async () => {
    const s = await qrSvg("x");
    const l = await qrSvg("https://example.com/k/" + "a".repeat(60));
    expect(l.size).toBeGreaterThan(s.size);
  });
});
