import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findBundleDirs, pushBundles } from "../src/push";

const bundle = (code: string, withImage = false) => ({
  format: "ttc-exam/v1",
  exam: { title: "Đề " + code, code },
  groups: [],
  questions: [
    {
      number: 1,
      type: "short_answer",
      content: [{ type: "text", text: "x" }, ...(withImage ? [{ type: "image", src: "images/a.webp" }] : [])],
      answer: "1",
    },
  ],
});

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ttc-push-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function mk(name: string, b: unknown, img = false) {
  const d = join(root, name);
  await mkdir(join(d, "images"), { recursive: true });
  await writeFile(join(d, "exam.json"), JSON.stringify(b));
  if (img) await writeFile(join(d, "images", "a.webp"), Buffer.from([1, 2, 3]));
  return d;
}

function fakeFetch(handler: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = handler(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("findBundleDirs", () => {
  it("accepts a bundle dir and a parent of bundle dirs, in sorted order, ignoring other folders", async () => {
    await mk("b", bundle("test-b"));
    await mk("a", bundle("test-a"));
    await mkdir(join(root, "empty"));
    expect((await findBundleDirs([root])).map((d) => d.split(/[\\/]/).pop())).toEqual(["a", "b"]);
    expect(await findBundleDirs([join(root, "a")])).toHaveLength(1);
    expect(await findBundleDirs([join(root, "missing")])).toEqual([]);
  });
});

describe("pushBundles", () => {
  it("đọc được exam.json lưu UTF-8 có BOM", async () => {
    const d = await mk("a", bundle("test-a"));
    await writeFile(join(d, "exam.json"), "\uFEFF" + JSON.stringify(bundle("test-a")));
    const { f } = fakeFetch(() => ({ status: 201, body: { examId: "e1", status: "draft", questionCount: 1 } }));
    const r = await pushBundles([root], { apiUrl: "https://x.test", apiKey: "ttc_k", fetch: f });
    expect(r).toEqual([expect.objectContaining({ ok: true })]);
  });
  it("uploads images then imports, sending the api key and cli source", async () => {
    await mk("a", bundle("test-a", true), true);
    const { f, calls } = fakeFetch((url) =>
      url.endsWith("/assets")
        ? { status: 201, body: { id: "a1", url: "/api/v1/assets/a1", sha256: "x" } }
        : { status: 201, body: { examId: "e1", status: "draft", questionCount: 1 } },
    );
    const lines: string[] = [];
    const r = await pushBundles([root], { apiUrl: "https://x.test", apiKey: "ttc_k", fetch: f, log: (l) => lines.push(l) });
    expect(r).toEqual([expect.objectContaining({ ok: true, examId: "e1", questionCount: 1 })]);
    expect(calls.map((c) => c.url)).toEqual(["https://x.test/api/v1/assets", "https://x.test/api/v1/exams/import"]);
    const h = new Headers(calls[1].init.headers);
    expect(h.get("authorization")).toBe("Bearer ttc_k");
    expect(h.get("x-ttc-source")).toBe("cli");
    expect(JSON.parse(calls[1].init.body as string).questions[0].content[1].src).toBe("asset:a1");
    expect(lines.join("\n")).toMatch(/✓ a: 1 câu/);
  });

  it("prints issues for an invalid bundle and continues with the next one", async () => {
    const bad = bundle("test-a");
    (bad.exam as any).title = "";
    await mk("a", bad);
    await mk("b", bundle("test-b"));
    const { f, calls } = fakeFetch(() => ({ status: 201, body: { examId: "e2", status: "draft", questionCount: 1 } }));
    const lines: string[] = [];
    const r = await pushBundles([root], { apiUrl: "https://x.test", apiKey: "ttc_k", fetch: f, log: (l) => lines.push(l) });
    expect(r.map((x) => x.ok)).toEqual([false, true]);
    expect(lines.join("\n")).toContain("exam.title");
    expect(calls).toHaveLength(1);
  });

  it("reports a server 400 invalid_bundle with its issues, and 409 code_exists", async () => {
    await mk("a", bundle("test-a"));
    await mk("b", bundle("test-b"));
    let n = 0;
    const { f } = fakeFetch(() =>
      n++ === 0
        ? { status: 400, body: { error: "invalid_bundle", issues: [{ path: "questions[0].content[1].src", message: "asset không tồn tại" }] } }
        : { status: 409, body: { error: "code_exists", examId: "old" } },
    );
    const lines: string[] = [];
    const r = await pushBundles([root], { apiUrl: "https://x.test", apiKey: "ttc_k", fetch: f, log: (l) => lines.push(l) });
    expect(r).toEqual([
      expect.objectContaining({ ok: false, reason: "invalid_bundle" }),
      expect.objectContaining({ ok: false, reason: "code_exists" }),
    ]);
    expect(lines.join("\n")).toContain("asset không tồn tại");
  });

  it("flags unreadable exam.json and passes ?replace=true", async () => {
    const d = join(root, "bad");
    await mkdir(d);
    await writeFile(join(d, "exam.json"), "{not json");
    await mk("ok", bundle("test-ok"));
    const { f, calls } = fakeFetch(() => ({ status: 201, body: { examId: "e", status: "draft", questionCount: 1 } }));
    const r = await pushBundles([root], { apiUrl: "https://x.test/", apiKey: "ttc_k", replace: true, fetch: f });
    expect(r[0]).toMatchObject({ ok: false });
    expect(calls[0].url).toBe("https://x.test/api/v1/exams/import?replace=true");
  });

  it("says so when nothing is found", async () => {
    const lines: string[] = [];
    const r = await pushBundles([join(root, "nope")], { apiUrl: "u", apiKey: "k", log: (l) => lines.push(l) });
    expect(r).toEqual([]);
    expect(lines[0]).toContain("exam.json");
  });
});
