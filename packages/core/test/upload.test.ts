import { describe, expect, it } from "vitest";
import { UploadError, uploadBundle, type ExamBundle } from "../src/index";

const img = (src: string) => ({ type: "image" as const, src });
const txt = (text: string) => [{ type: "text" as const, text }];

function bundle(srcs: string[] = ["images/x.webp", "images/y.webp"]): ExamBundle {
  return {
    format: "ttc-exam/v1",
    exam: { title: "Đề", code: "de-01" },
    groups: [],
    questions: [
      {
        number: 1,
        type: "mcq",
        content: [...txt("c"), ...srcs.map(img)],
        choices: [txt("a"), txt("b"), txt("c"), txt("d")],
        answer: "A",
      },
    ],
  } as ExamBundle;
}

const blob = (type = "image/webp") => new Blob(["x"], { type });

type Call = { url: string; init: RequestInit };
function fakeFetch(opts: { importStatus?: number; importBody?: string; delay?: number } = {}) {
  const calls: Call[] = [];
  let n = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (init.method === "PUT") {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, opts.delay ?? 0));
      inFlight--;
      n++;
      return new Response(JSON.stringify({ id: `a${n}`, url: `/a/${n}`, sha256: "h" }), { status: 200 });
    }
    const status = opts.importStatus ?? 200;
    return new Response(opts.importBody ?? JSON.stringify({ examId: "e1", status: "draft", questionCount: 1 }), { status });
  }) as unknown as typeof fetch;
  return { f, calls, max: () => maxInFlight };
}

const key = { apiKey: "ttc_k" };
const files2 = () => new Map([["images/x.webp", blob()], ["images/y.webp", blob()]]);
const headersOf = (c: Call) => c.init.headers as Record<string, string>;

describe("uploadBundle", () => {
  it("uploads each image then imports with asset: srcs", async () => {
    const { f, calls } = fakeFetch();
    const r = await uploadBundle(bundle(), files2(), { apiUrl: "https://api.x", auth: key, fetch: f });
    expect(r).toMatchObject({ examId: "e1", questionCount: 1 });
    const puts = calls.filter((c) => c.init.method === "PUT");
    expect(puts).toHaveLength(2);
    expect(puts[0]!.url).toBe("https://api.x/api/v1/assets");
    const imp = calls.at(-1)!;
    expect(imp.url).toBe("https://api.x/api/v1/exams/import");
    expect(headersOf(imp)["X-TTC-Source"]).toBe("cli");
    const sent = JSON.parse(imp.init.body as string);
    expect(sent.questions[0].content.filter((b: any) => b.type === "image").map((b: any) => b.src)).toEqual(["asset:a1", "asset:a2"]);
  });
  it("does not mutate the input bundle", async () => {
    const b = bundle();
    await uploadBundle(b, files2(), { apiUrl: "", auth: key, fetch: fakeFetch().f });
    expect(JSON.stringify(b)).toContain("images/x.webp");
  });
  it("throws before import when a file is missing", async () => {
    const { f, calls } = fakeFetch();
    const files = new Map([["images/x.webp", blob()]]);
    await expect(uploadBundle(bundle(), files, { apiUrl: "", auth: key, fetch: f })).rejects.toThrow(/images\/y\.webp/);
    expect(calls).toHaveLength(0);
  });
  it("throws UploadError on 409", async () => {
    const { f } = fakeFetch({ importStatus: 409, importBody: JSON.stringify({ error: "exam_exists" }) });
    const e = await uploadBundle(bundle(), files2(), { apiUrl: "", auth: key, fetch: f }).catch((x) => x);
    expect(e).toBeInstanceOf(UploadError);
    expect(e.status).toBe(409);
    expect(e.body).toEqual({ error: "exam_exists" });
  });
  it("throws UploadError with non-JSON error body", async () => {
    const { f } = fakeFetch({ importStatus: 502, importBody: "<html>Bad gateway</html>" });
    const e = await uploadBundle(bundle(), files2(), { apiUrl: "", auth: key, fetch: f }).catch((x) => x);
    expect(e).toBeInstanceOf(UploadError);
    expect(e.status).toBe(502);
    expect(e.body).toBe("<html>Bad gateway</html>");
  });
  it("caps parallel uploads at 4", async () => {
    const srcs = Array.from({ length: 12 }, (_, i) => `images/${i}.webp`);
    const files = new Map(srcs.map((s) => [s, blob()] as const));
    const { f, calls, max } = fakeFetch({ delay: 5 });
    await uploadBundle(bundle(srcs), files, { apiUrl: "", auth: key, fetch: f });
    expect(calls.filter((c) => c.init.method === "PUT")).toHaveLength(12);
    expect(max()).toBeLessThanOrEqual(4);
    expect(max()).toBe(4);
  });
  it("reports progress", async () => {
    const seen: [number, number][] = [];
    await uploadBundle(bundle(), files2(), { apiUrl: "", auth: key, fetch: fakeFetch().f, onProgress: (d, t) => seen.push([d, t]) });
    expect(seen).toEqual([[1, 2], [2, 2]]);
  });
  it("adds ?replace=true only when replace", async () => {
    const a = fakeFetch();
    await uploadBundle(bundle([]), new Map(), { apiUrl: "", auth: key, fetch: a.f, replace: true });
    expect(a.calls.at(-1)!.url).toBe("/api/v1/exams/import?replace=true");
    const b = fakeFetch();
    await uploadBundle(bundle([]), new Map(), { apiUrl: "", auth: key, fetch: b.f });
    expect(b.calls.at(-1)!.url).toBe("/api/v1/exams/import");
  });
  it("apiKey mode sends Bearer and no credentials", async () => {
    const { f, calls } = fakeFetch();
    await uploadBundle(bundle(), files2(), { apiUrl: "", auth: key, fetch: f });
    for (const c of calls) {
      expect(headersOf(c).Authorization).toBe("Bearer ttc_k");
      expect(c.init.credentials).toBeUndefined();
    }
  });
  it("cookie mode sends credentials include and no Authorization, source web", async () => {
    const { f, calls } = fakeFetch();
    await uploadBundle(bundle(), files2(), { apiUrl: "", auth: { cookie: "include" }, source: "web", fetch: f });
    for (const c of calls) {
      expect(c.init.credentials).toBe("include");
      expect(headersOf(c).Authorization).toBeUndefined();
      expect(headersOf(c)["X-TTC-Source"]).toBe("web");
    }
  });
  it("PUT sends the file's Content-Type", async () => {
    const files = new Map([["images/x.webp", blob("image/webp")], ["images/y.webp", blob("image/png")]]);
    const { f, calls } = fakeFetch();
    await uploadBundle(bundle(), files, { apiUrl: "", auth: key, fetch: f });
    const types = calls.filter((c) => c.init.method === "PUT").map((c) => headersOf(c)["Content-Type"]);
    expect(types.sort()).toEqual(["image/png", "image/webp"]);
  });
  it("uploads a repeated image once", async () => {
    const { f, calls } = fakeFetch();
    const b = bundle(["images/x.webp", "images/x.webp"]);
    await uploadBundle(b, new Map([["images/x.webp", blob()]]), { apiUrl: "", auth: key, fetch: f });
    expect(calls.filter((c) => c.init.method === "PUT")).toHaveLength(1);
    const sent = JSON.parse(calls.at(-1)!.init.body as string);
    expect(sent.questions[0].content.filter((b: any) => b.type === "image").map((b: any) => b.src)).toEqual(["asset:a1", "asset:a1"]);
  });
  it("tolerates trailing slash in apiUrl", async () => {
    const { f, calls } = fakeFetch();
    await uploadBundle(bundle([]), new Map(), { apiUrl: "https://api.x/", auth: key, fetch: f });
    expect(calls[0]!.url).toBe("https://api.x/api/v1/exams/import");
  });
});
