import { describe, expect, it, vi } from "vitest";
import { fitWithin, toEssayJpeg, uploadEssayImage } from "../src/lib/essay-image";
import { mockApi } from "./helpers";

function fakeCanvas(sizes: number[]) {
  const made: { w: number; h: number; calls: [string, number][] }[] = [];
  const drawn: unknown[][] = [];
  let i = 0;
  const makeCanvas = (w: number, h: number) => {
    const rec = { w, h, calls: [] as [string, number][] };
    made.push(rec);
    return {
      getContext: () => ({
        fillStyle: "",
        fillRect: vi.fn(),
        drawImage: (...a: unknown[]) => void drawn.push(a),
      }) as unknown as CanvasRenderingContext2D,
      toBlob: (cb: (b: Blob | null) => void, type: string, q: number) => {
        rec.calls.push([type, q]);
        cb(new Blob([new Uint8Array(sizes[Math.min(i++, sizes.length - 1)]!)], { type }));
      },
    };
  };
  return { made, drawn, makeCanvas };
}
const bitmap = (width: number, height: number) => async () => ({ width, height, close() {} }) as unknown as ImageBitmap;

describe("fitWithin", () => {
  it("scales the long edge down to 1600 and keeps the ratio", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(900, 5000)).toEqual({ width: 288, height: 1600 });
  });
  it("never enlarges", () => {
    expect(fitWithin(1200, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it("is at least 1 px", () => {
    expect(fitWithin(10, 100000)).toEqual({ width: 1, height: 1600 });
  });
});

describe("toEssayJpeg", () => {
  it("draws on a 1600x1200 canvas and encodes JPEG at 0.85", async () => {
    const c = fakeCanvas([900_000]);
    const out = await toEssayJpeg(new Blob(["x"]), { createImageBitmap: bitmap(4000, 3000) as never, makeCanvas: c.makeCanvas as never });
    expect(c.made[0]).toMatchObject({ w: 1600, h: 1200 });
    expect(c.made[0]!.calls).toEqual([["image/jpeg", 0.85]]);
    expect(c.drawn[0]!.slice(1)).toEqual([0, 0, 1600, 1200]);
    expect(out.size).toBe(900_000);
  });

  it("retries at 0.7 when the first blob is over 1.5 MB and returns the smaller one", async () => {
    const c = fakeCanvas([1_600_000, 1_200_000]);
    const out = await toEssayJpeg(new Blob(["x"]), { createImageBitmap: bitmap(4000, 3000) as never, makeCanvas: c.makeCanvas as never });
    expect(out.size).toBe(1_200_000);
    expect(c.made.flatMap((m) => m.calls).map((x) => x[1])).toEqual([0.85, 0.7]);
  });

  it("tries 0.55 as the last step and then gives up with image_too_large", async () => {
    const c = fakeCanvas([1_600_000, 1_600_000, 1_600_000]);
    await expect(
      toEssayJpeg(new Blob(["x"]), { createImageBitmap: bitmap(4000, 3000) as never, makeCanvas: c.makeCanvas as never }),
    ).rejects.toThrow("image_too_large");
    expect(c.made.flatMap((m) => m.calls).map((x) => x[1])).toEqual([0.85, 0.7, 0.55]);
  });

  it("throws image_unreadable when the file cannot be decoded", async () => {
    await expect(
      toEssayJpeg(new Blob(["x"]), { createImageBitmap: (async () => { throw new Error("bad"); }) as never, makeCanvas: fakeCanvas([1]).makeCanvas as never }),
    ).rejects.toThrow("image_unreadable");
  });
});

describe("uploadEssayImage", () => {
  it("PUTs the raw JPEG with its content type", async () => {
    const api = mockApi({ "PUT /attempts/a1/essay-images": { status: 201, json: { id: "i9", url: "/api/v1/essay-images/i9", position: 1 } } });
    const jpeg = new Blob(["jpg"], { type: "image/jpeg" });
    const r = await uploadEssayImage("a1", 2, jpeg);
    expect(r).toEqual({ id: "i9", url: "/api/v1/essay-images/i9", position: 1 });
    const call = api.to("PUT", "/attempts/a1/essay-images")[0]!;
    expect(call.search).toBe("?number=2");
    expect(call.headers.get("content-type")).toBe("image/jpeg");
  });
});
