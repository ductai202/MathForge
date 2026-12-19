import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { STORAGE_QUOTA_BYTES } from "@ttc/core";
import { sha256HexOfBuffer } from "../src/auth/tokens";
import { assets } from "../src/db/schema";
import { createHarness, fakePng, type Harness } from "./harness";
import { j } from "./helpers";

let h: Harness;
let teacher: Awaited<ReturnType<Harness["login"]>>;
let key: string;
const MB15 = 15 * 1024 * 1024;

beforeAll(async () => {
  h = await createHarness();
  teacher = await h.login();
  key = await h.makeKey(teacher.cookie);
});

describe("PUT /assets", () => {
  it("201 first time, 200 with the same id on re-upload (dedup by sha256)", async () => {
    const png = fakePng(1);
    const a = await h.upload({ cookie: teacher.cookie }, png);
    expect(a.res.status).toBe(201);
    expect(a.body.url).toBe(`/api/v1/assets/${a.body.id}`);
    expect(a.body.sha256).toBe(await sha256HexOfBuffer(png.buffer as ArrayBuffer));
    const b = await h.upload({ key }, png);
    expect(b.res.status).toBe(200);
    expect(b.body).toEqual(a.body);
    const rows = await h.db.select().from(assets).where(eq(assets.sha256, a.body.sha256));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ r2Key: `assets/${a.body.sha256}`, mime: "image/png", bytes: png.byteLength, createdBy: teacher.id });
    expect(await h.blobs.has(`assets/${a.body.sha256}`)).toBe(true);
  });

  it("different bytes -> different assets", async () => {
    const a = await h.upload({ cookie: teacher.cookie }, fakePng(10));
    const b = await h.upload({ cookie: teacher.cookie }, fakePng(11));
    expect(a.body.id).not.toBe(b.body.id);
  });

  it("allows webp, jpeg, svg, pdf and ignores content-type parameters/case", async () => {
    let n = 100;
    for (const t of ["image/webp", "image/jpeg", "image/svg+xml", "application/pdf", "IMAGE/PNG; charset=binary"]) {
      const r = await h.upload({ cookie: teacher.cookie }, fakePng(n++), t);
      expect(r.res.status, t).toBe(201);
    }
  });

  it("415 unsupported_type for text/plain, html, missing type", async () => {
    for (const t of ["text/plain", "text/html", "application/octet-stream", "image/gif", undefined]) {
      const res = await h.req("PUT", "/assets", { cookie: teacher.cookie, raw: fakePng(2) as BodyInit, type: t });
      expect(res.status, String(t)).toBe(415);
      expect(await j(res)).toEqual({ error: "unsupported_type" });
    }
  });

  it("15 MB exactly is accepted, one byte more is 413", async () => {
    const at = new Uint8Array(MB15).fill(7);
    const ok = await h.upload({ cookie: teacher.cookie }, at, "application/pdf");
    expect(ok.res.status).toBe(201);
    const over = await h.upload({ cookie: teacher.cookie }, new Uint8Array(MB15 + 1).fill(7), "application/pdf");
    expect(over.res.status).toBe(413);
    expect(over.body).toEqual({ error: "too_large" });
    const rows = await h.db.select().from(assets).where(eq(assets.bytes, MB15 + 1));
    expect(rows).toHaveLength(0);
  });

  it("413 is decided from Content-Length without needing the body", async () => {
    const res = await h.req("PUT", "/assets", {
      cookie: teacher.cookie,
      raw: fakePng(3) as BodyInit,
      type: "image/png",
      headers: { "content-length": String(MB15 + 1) },
    });
    expect(res.status).toBe(413);
  });

  it("400 for an empty body", async () => {
    const res = await h.req("PUT", "/assets", { cookie: teacher.cookie, raw: new Uint8Array(0) as BodyInit, type: "image/png" });
    expect(res.status).toBe(400);
  });

  it("401 anonymous / bad key, 403 student", async () => {
    expect((await h.upload({}, fakePng(4))).res.status).toBe(401);
    expect((await h.upload({ key: "ttc_nope" }, fakePng(4))).res.status).toBe(401);
    const s = await h.login({ role: "student" });
    expect((await h.upload({ cookie: s.cookie }, fakePng(4))).res.status).toBe(403);
  });

  it("a revoked key can no longer upload", async () => {
    const k2 = await h.makeKey(teacher.cookie, "tmp");
    expect((await h.upload({ key: k2 }, fakePng(5))).res.status).toBe(201);
    const list = await j(await h.req("GET", "/api-keys", { cookie: teacher.cookie }));
    const id = list.items.find((i: any) => k2.startsWith(i.prefix))!.id;
    await h.req("DELETE", `/api-keys/${id}`, { cookie: teacher.cookie });
    expect((await h.upload({ key: k2 }, fakePng(6))).res.status).toBe(401);
  });

  it("re-puts a blob that went missing from storage when the same file is uploaded again", async () => {
    const png = fakePng(77);
    const a = await h.upload({ cookie: teacher.cookie }, png);
    h.blobs.delete(`assets/${a.body.sha256}`);
    expect((await h.req("GET", `/assets/${a.body.id}`)).status).toBe(404);
    const again = await h.upload({ cookie: teacher.cookie }, png);
    expect(again.res.status).toBe(200);
    expect(again.body.id).toBe(a.body.id);
    expect((await h.req("GET", `/assets/${a.body.id}`)).status).toBe(200);
  });
});

describe("GET /assets/:id", () => {
  it("is public, returns exact bytes, content-type and immutable cache header", async () => {
    const png = fakePng(200);
    const { body } = await h.upload({ cookie: teacher.cookie }, png);
    const res = await h.req("GET", `/assets/${body.id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
  });

  it("svg is served with a sandboxing CSP", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const { body } = await h.upload({ cookie: teacher.cookie }, svg, "image/svg+xml");
    const res = await h.req("GET", `/assets/${body.id}`);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("pdf keeps its mime", async () => {
    const { body } = await h.upload({ cookie: teacher.cookie }, new TextEncoder().encode("%PDF-1.4 x"), "application/pdf");
    expect((await h.req("GET", `/assets/${body.id}`)).headers.get("content-type")).toBe("application/pdf");
  });

  it("404 for unknown id, malformed id, or a row whose blob is gone", async () => {
    for (const id of ["00000000-0000-4000-8000-000000000000", "nope", "../etc/passwd"]) {
      const res = await h.req("GET", `/assets/${encodeURIComponent(id)}`);
      expect(res.status, id).toBe(404);
    }
    const { db, blobs } = h;
    const [row] = await db.insert(assets).values({ sha256: "f".repeat(64), r2Key: "assets/missing", mime: "image/png", bytes: 1, createdBy: teacher.id }).returning();
    expect(await blobs.has("assets/missing")).toBe(false);
    expect((await h.req("GET", `/assets/${row!.id}`)).status).toBe(404);
  });
});

describe("GET /format/schema", () => {
  it("is public and mentions ttc-exam/v1", async () => {
    const res = await h.req("GET", "/format/schema");
    expect(res.status).toBe(200);
    expect(JSON.stringify(await j(res))).toContain("ttc-exam/v1");
  });
});

describe("giới hạn dung lượng R2 cho ảnh", () => {
  it("507 storage_full khi vượt mức; ảnh đã có vẫn upload lại được", async () => {
    const q = await createHarness();
    const t = await q.login();
    const png = fakePng(21);
    expect((await q.upload({ cookie: t.cookie }, png)).res.status).toBe(201);
    let left = Math.floor((STORAGE_QUOTA_BYTES * 95) / 100) - png.byteLength;
    for (let i = 0; left > 0; i++) {
      const bytes = Math.min(left, 2_000_000_000); // cột integer
      await q.db.insert(assets).values({ sha256: `q-${i}`, r2Key: `assets/q-${i}`, mime: "image/png", bytes, createdBy: t.id });
      left -= bytes;
    }
    const before = q.blobs.size();
    const full = await q.upload({ cookie: t.cookie }, fakePng(22));
    expect([full.res.status, full.body]).toEqual([507, { error: "storage_full" }]);
    expect(q.blobs.size()).toBe(before);
    expect((await q.upload({ cookie: t.cookie }, png)).res.status).toBe(200);
  });
});
