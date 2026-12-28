import { MAX_DOC_BYTES, STORAGE_QUOTA_BYTES, isYoutubeUrl } from "@ttc/core";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { assets, documents } from "../src/db/schema";
import { peekPrefix } from "../src/documents/upload";
import { memoryStore, pipePrefixed, r2Store } from "../src/storage";
import { createHarness, deepKeys, fakePng, guestCookie, makeBundle, type Harness } from "./harness";
import { j, minimalPdf, seedClass, seedGuestLink, seedStudent } from "./helpers";

// ---------------------------------------------------------------- tiện ích

/** Stream phát `bytes` theo từng mẩu `chunk` byte (stream byte thật, không phải một khối). */
function chunked(bytes: Uint8Array, chunk = 64 * 1024): ReadableStream<Uint8Array> {
  let off = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (off >= bytes.length) return c.close();
      c.enqueue(bytes.slice(off, off + chunk));
      off += chunk;
    },
  });
}

async function readAll(s: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  const r = s.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value);
    n += value.length;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** So sánh byte mà không in cả mảng vài MB khi lệch. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && Buffer.from(a).equals(Buffer.from(b));
}

let h: Harness;
let tA: { id: string; cookie: string };
let tB: { id: string; cookie: string };
let classA1: string;
let classA2: string;
let classB1: string;
const viewers: Record<string, string | undefined> = {};

/** Mọi body JSON đã nhận từ API trong file này: test cuối kiểm không cái nào lộ khoá R2. */
const seenBodies: string[] = [];
const seenHeaders: string[] = [];

async function call(method: string, path: string, o: Parameters<Harness["req"]>[2] = {}) {
  const res = await h.req(method, path, o);
  record(res);
  return res;
}
function record(res: Response) {
  res.headers.forEach((v, k) => seenHeaders.push(`${k}: ${v}`));
  if ((res.headers.get("content-type") ?? "").includes("json")) {
    void res
      .clone()
      .text()
      .then((t) => t && seenBodies.push(t)); // HEAD: thân rỗng
  }
}

const baseQuery = { title: "Tài liệu", category: "Sách lý thuyết", visibility: "public" };

function uploadPdf(
  cookie: string | undefined,
  bytes: Uint8Array,
  q: Record<string, string> = {},
  o: { type?: string; length?: number | null; method?: string; path?: string } = {},
) {
  const qs = new URLSearchParams({ ...baseQuery, ...q }).toString();
  const headers: Record<string, string> = {};
  if (o.length !== null) headers["content-length"] = String(o.length ?? bytes.byteLength);
  return call(o.method ?? "POST", `${o.path ?? "/documents/pdf"}?${qs}`, {
    cookie,
    raw: bytes as BodyInit,
    type: o.type ?? "application/pdf",
    headers,
  });
}

async function uploadOk(cookie: string, bytes: Uint8Array, q: Record<string, string> = {}) {
  const res = await uploadPdf(cookie, bytes, q);
  expect(res.status).toBe(201);
  return (await j(res)) as { id: string } & Record<string, unknown>;
}

const getFile = (id: string, cookie?: string) => call("GET", `/documents/${id}/file`, { cookie });
const docCount = async () => (await h.db.select({ n: sql<number>`count(*)::int` }).from(documents))[0]!.n;
const docRow = async (id: string) => (await h.db.select().from(documents).where(eq(documents.id, id)))[0];

/** Không có blob mới và không có dòng mới sau `fn`. */
async function expectNothingLeft(fn: () => Promise<void>) {
  const blobsBefore = [...h.blobs.keys()].sort();
  const rowsBefore = await docCount();
  await fn();
  expect([...h.blobs.keys()].sort()).toEqual(blobsBefore);
  expect(await docCount()).toBe(rowsBefore);
}

beforeAll(async () => {
  h = await createHarness();
  tA = await h.login();
  tB = await h.login();
  const sA = await seedStudent(h.db);
  const sP = await seedStudent(h.db);
  const sO = await seedStudent(h.db);
  const sN = await seedStudent(h.db);
  const sB = await seedStudent(h.db);
  classA1 = (
    await seedClass(h.db, tA.id, {
      code: "DOC-A1",
      name: "Luyện thi A1",
      members: [
        { userId: sA.id, status: "active" },
        { userId: sP.id, status: "pending" },
      ],
    })
  ).id;
  classA2 = (await seedClass(h.db, tA.id, { code: "DOC-A2", members: [{ userId: sO.id, status: "active" }] })).id;
  // Học sinh chỉ có lớp pending thì không đăng nhập được (P2): cho em "pending" thêm một lớp active của
  // giáo viên B, nhờ vậy còn kiểm luôn học sinh active của giáo viên khác không thấy tài liệu của A.
  classB1 = (
    await seedClass(h.db, tB.id, {
      code: "DOC-B1",
      members: [
        { userId: sB.id, status: "active" },
        { userId: sP.id, status: "active" },
      ],
    })
  ).id;
  viewers.owner = tA.cookie;
  viewers.teacherB = tB.cookie;
  viewers.active = await h.loginWith(sA.username, sA.password);
  viewers.pending = await h.loginWith(sP.username, sP.password);
  viewers.otherClass = await h.loginWith(sO.username, sO.password);
  viewers.noClass = await h.loginWith(sN.username, sN.password);
  viewers.anon = undefined;
});

// ---------------------------------------------------------------- hàm thuần

describe("peekPrefix", () => {
  it("1-byte chunks: prefix is %PDF- and the returned stream still yields every original byte", async () => {
    const pdf = minimalPdf(300);
    const { prefix, stream } = await peekPrefix(chunked(pdf, 1), 5);
    expect(new TextDecoder().decode(prefix)).toBe("%PDF-");
    expect(sameBytes(await readAll(stream), pdf)).toBe(true);
  });

  it("chunk larger than n: prefix is exactly n bytes, nothing duplicated", async () => {
    const pdf = minimalPdf(200_000);
    const { prefix, stream } = await peekPrefix(chunked(pdf, 65_536), 5);
    expect(prefix.length).toBe(5);
    expect(sameBytes(await readAll(stream), pdf)).toBe(true);
  });

  it("stream shorter than n: prefix is what there is", async () => {
    const { prefix, stream } = await peekPrefix(chunked(new Uint8Array([1, 2]), 1), 5);
    expect([...prefix]).toEqual([1, 2]);
    expect([...(await readAll(stream))]).toEqual([1, 2]);
  });
});

describe("peeked body composition (native pipe path)", () => {
  /** Giả FixedLengthStream: lỗi khi đóng nếu số byte khác `length` (như runtime Workers). */
  const fixed = (length: number) => {
    let seen = 0;
    return new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) {
        seen += chunk.byteLength;
        if (seen > length) throw new Error("Attempt to write too many bytes through a FixedLengthStream");
        c.enqueue(chunk);
      },
      flush() {
        if (seen !== length) throw new Error("FixedLengthStream did not see all expected bytes before close()");
      },
    });
  };

  it("pipePrefixed writes head then pipes the untouched tail: every byte exactly once", async () => {
    const pdf = minimalPdf(200_000);
    const { peeked } = await peekPrefix(chunked(pdf, 3), 5);
    expect(peeked.head.length).toBeGreaterThan(0);
    expect(peeked.tail.locked).toBe(false); // sẵn sàng pipe native
    const t = fixed(pdf.length);
    const [, got] = await Promise.all([pipePrefixed(peeked, t.writable), readAll(t.readable)]);
    expect(sameBytes(got, pdf)).toBe(true);
  });

  it("memoryStore.putPeeked stores exact bytes and enforces the length guard", async () => {
    const m = memoryStore();
    const pdf = minimalPdf(50_000);
    await m.putPeeked("documents/p.pdf", (await peekPrefix(chunked(pdf, 1000), 5)).peeked, pdf.length, "application/pdf");
    expect(sameBytes(await readAll((await m.get("documents/p.pdf"))!.body), pdf)).toBe(true);
    for (const len of [pdf.length - 1, pdf.length + 1]) {
      await expect(
        m.putPeeked("documents/q.pdf", (await peekPrefix(chunked(pdf, 1000), 5)).peeked, len, "application/pdf"),
      ).rejects.toThrow("length_mismatch");
    }
    expect([...m.keys()]).toEqual(["documents/p.pdf"]);
  });

  it("a stream that ends inside the prefix still composes (head only, empty tail)", async () => {
    const m = memoryStore();
    await m.putPeeked("documents/s.pdf", (await peekPrefix(chunked(new Uint8Array([1, 2, 3]), 1), 5)).peeked, 3, "application/pdf");
    expect([...(await readAll((await m.get("documents/s.pdf"))!.body))]).toEqual([1, 2, 3]);
  });

  it("r2Store.putPeeked on the Node path (non-native factory) keeps the length guard and cleans up", async () => {
    const objects = new Map<string, Uint8Array>();
    const deleted: string[] = [];
    const bucket = {
      async put(key: string, v: ReadableStream<Uint8Array>) {
        objects.set(key, await readAll(v));
      },
      async delete(key: string) {
        deleted.push(key);
        objects.delete(key);
      },
    } as unknown as R2Bucket;
    const store = r2Store(bucket, () => new TransformStream<Uint8Array, Uint8Array>());
    const pdf = minimalPdf(10_000);
    await store.putPeeked("documents/ok.pdf", (await peekPrefix(chunked(pdf, 777), 5)).peeked, pdf.length, "application/pdf");
    expect(sameBytes(objects.get("documents/ok.pdf")!, pdf)).toBe(true);
    await expect(
      store.putPeeked("documents/bad.pdf", (await peekPrefix(chunked(pdf, 777), 5)).peeked, pdf.length + 5, "application/pdf"),
    ).rejects.toThrow("length_mismatch");
    expect(deleted).toEqual(["documents/bad.pdf"]);
  });
});

describe("isYoutubeUrl", () => {
  it("accepts https youtube hosts only", () => {
    for (const u of [
      "https://youtu.be/abc",
      "https://www.youtube.com/watch?v=x",
      "https://youtube.com/watch?v=x",
      "https://m.youtube.com/watch?v=x",
      "https://WWW.YOUTUBE.COM/watch?v=x",
    ]) {
      expect(isYoutubeUrl(u), u).toBe(true);
    }
    for (const u of [
      "http://youtu.be/abc",
      "https://evil.com/watch?v=1",
      "https://youtube.com.evil.com/x",
      "https://evilyoutube.com/x",
      "https://user:pw@youtube.com/x",
      "https://youtube.com:8443/x",
      "javascript:alert(1)",
      "youtu.be/abc",
      "",
    ]) {
      expect(isYoutubeUrl(u), u).toBe(false);
    }
  });
});

describe("BlobStore.putStream", () => {
  it("memoryStore: stores exact bytes; shorter/longer stream throws length_mismatch and leaves nothing", async () => {
    const m = memoryStore();
    const pdf = minimalPdf(100_000);
    await m.putStream("documents/a.pdf", chunked(pdf, 7_000), pdf.length, "application/pdf");
    expect(sameBytes(await readAll((await m.get("documents/a.pdf"))!.body), pdf)).toBe(true);
    await expect(m.putStream("documents/b.pdf", chunked(pdf), pdf.length + 1, "application/pdf")).rejects.toThrow(
      "length_mismatch",
    );
    await expect(m.putStream("documents/c.pdf", chunked(pdf), pdf.length - 1, "application/pdf")).rejects.toThrow(
      "length_mismatch",
    );
    expect([...m.keys()]).toEqual(["documents/a.pdf"]);
    await m.delete("documents/a.pdf");
    expect(m.size()).toBe(0);
  });

  /** R2Bucket giả: đọc hết stream như R2 thật; lỗi stream thì không tạo object. */
  function fakeBucket() {
    const objects = new Map<string, Uint8Array>();
    const deleted: string[] = [];
    const bucket = {
      async put(key: string, value: ReadableStream<Uint8Array>) {
        const data = await readAll(value);
        objects.set(key, data);
        return {};
      },
      async delete(key: string) {
        deleted.push(key);
        objects.delete(key);
      },
    };
    return { objects, deleted, bucket: bucket as unknown as R2Bucket };
  }
  const identity = () => new TransformStream<Uint8Array, Uint8Array>();

  it("r2Store: streams through the fixed-length stage into bucket.put", async () => {
    const f = fakeBucket();
    const store = r2Store(f.bucket, identity);
    const pdf = minimalPdf(3 * 1024 * 1024);
    await store.putStream("documents/x.pdf", chunked(pdf), pdf.length, "application/pdf");
    expect(sameBytes(f.objects.get("documents/x.pdf")!, pdf)).toBe(true);
  });

  it("r2Store: length mismatch throws length_mismatch and deletes any partial object", async () => {
    const f = fakeBucket();
    const store = r2Store(f.bucket, identity);
    const pdf = minimalPdf(10_000);
    await expect(store.putStream("documents/s.pdf", chunked(pdf, 999), 20_000, "application/pdf")).rejects.toThrow(
      "length_mismatch",
    );
    await expect(store.putStream("documents/l.pdf", chunked(pdf, 999), 5_000, "application/pdf")).rejects.toThrow(
      "length_mismatch",
    );
    expect(f.objects.size).toBe(0);
    expect(f.deleted).toEqual(["documents/s.pdf", "documents/l.pdf"]);
  });

  it("r2Store: a non-length failure is rethrown as is, after cleanup", async () => {
    const f = fakeBucket();
    (f.bucket as unknown as { put: unknown }).put = async () => {
      throw new Error("r2_down");
    };
    const store = r2Store(f.bucket, identity);
    const pdf = minimalPdf(1_000);
    await expect(store.putStream("documents/e.pdf", chunked(pdf), pdf.length, "application/pdf")).rejects.toThrow(
      "r2_down",
    );
    expect(f.deleted).toEqual(["documents/e.pdf"]);
  });
});

// ---------------------------------------------------------------- upload

describe("POST /documents/pdf", () => {
  it("201 for a valid upload; blob stored under documents/<uuid>.pdf; download returns identical bytes (3 MB)", async () => {
    const pdf = minimalPdf(3 * 1024 * 1024, 42);
    const res = await uploadPdf(tA.cookie, pdf, { pageCount: "12", visibility: "class", classId: classA1 });
    expect(res.status).toBe(201);
    const d = await j(res);
    expect(d).toMatchObject({
      title: "Tài liệu",
      category: "Sách lý thuyết",
      kind: "pdf",
      bytes: pdf.length,
      pageCount: 12,
      videoUrl: null,
      videoMinutes: null,
      visibility: "class",
      classes: [{ id: classA1, name: "Luyện thi A1" }],
      downloads: 0,
    });
    const row = await docRow(d.id);
    expect(row!.r2Key).toMatch(/^documents\/[0-9a-f-]{36}\.pdf$/);
    expect(await h.blobs.has(row!.r2Key!)).toBe(true);
    const got = await getFile(d.id, tA.cookie);
    expect(got.status).toBe(200);
    expect(sameBytes(new Uint8Array(await got.arrayBuffer()), pdf)).toBe(true);
  });

  it("accepts a real chunked request body stream (5 MB in 64 KiB chunks)", async () => {
    const pdf = minimalPdf(5 * 1024 * 1024, 7);
    const qs = new URLSearchParams(baseQuery).toString();
    const res = await h.app.request(`/api/v1/documents/pdf?${qs}`, {
      method: "POST",
      headers: { cookie: tA.cookie, "content-type": "application/pdf", "content-length": String(pdf.length) },
      body: chunked(pdf),
      duplex: "half",
    } as RequestInit);
    record(res);
    expect(res.status).toBe(201);
    const d = await j(res);
    const got = await getFile(d.id);
    expect(sameBytes(new Uint8Array(await got.arrayBuffer()), pdf)).toBe(true);
  });

  it("415 unsupported_type for image/png (or missing type), nothing left behind", async () => {
    await expectNothingLeft(async () => {
      const r = await uploadPdf(tA.cookie, minimalPdf(), {}, { type: "image/png" });
      expect(r.status).toBe(415);
      expect(await j(r)).toEqual({ error: "unsupported_type" });
      const r2 = await uploadPdf(tA.cookie, minimalPdf(), {}, { type: "" });
      expect(r2.status).toBe(415);
    });
  });

  it("415 not_pdf when the body is a PNG renamed .pdf, nothing left behind", async () => {
    await expectNothingLeft(async () => {
      const png = new Uint8Array(4096);
      png.set(fakePng(9));
      const r = await uploadPdf(tA.cookie, png);
      expect(r.status).toBe(415);
      expect(await j(r)).toEqual({ error: "not_pdf" });
      const tiny = await uploadPdf(tA.cookie, new TextEncoder().encode("%PD"));
      expect(tiny.status).toBe(415);
      expect(await j(tiny)).toEqual({ error: "not_pdf" });
    });
  });

  it("413 too_large from Content-Length = MAX_DOC_BYTES + 1 with a small body", async () => {
    await expectNothingLeft(async () => {
      const r = await uploadPdf(tA.cookie, minimalPdf(), {}, { length: MAX_DOC_BYTES + 1 });
      expect(r.status).toBe(413);
      expect(await j(r)).toEqual({ error: "too_large" });
    });
  });

  it("400 length_mismatch when Content-Length lies (shorter or longer body)", async () => {
    await expectNothingLeft(async () => {
      const r = await uploadPdf(tA.cookie, minimalPdf(1024), {}, { length: 2000 });
      expect(r.status).toBe(400);
      expect(await j(r)).toEqual({ error: "length_mismatch" });
      const r2 = await uploadPdf(tA.cookie, minimalPdf(1024), {}, { length: 1000 });
      expect(r2.status).toBe(400);
      expect(await j(r2)).toEqual({ error: "length_mismatch" });
    });
  });

  it("411 length_required when Content-Length is missing, zero or not a number", async () => {
    await expectNothingLeft(async () => {
      const qs = new URLSearchParams(baseQuery).toString();
      const res = await h.app.request(`/api/v1/documents/pdf?${qs}`, {
        method: "POST",
        headers: { cookie: tA.cookie, "content-type": "application/pdf" },
        body: chunked(minimalPdf()),
        duplex: "half",
      } as RequestInit);
      expect(res.status).toBe(411);
      expect(await j(res)).toEqual({ error: "length_required" });
      for (const bad of ["abc", "0", "-5", "1e3", "12.5"]) {
        const r = await call("POST", `/documents/pdf?${qs}`, {
          cookie: tA.cookie,
          raw: minimalPdf() as BodyInit,
          type: "application/pdf",
          headers: { "content-length": bad },
        });
        expect(r.status, bad).toBe(411);
      }
    });
  });

  it("400 invalid_query for bad metadata, including a class of teacher B", async () => {
    await expectNothingLeft(async () => {
      const cases: Record<string, string>[] = [
        { visibility: "class", classId: classB1 },
        { visibility: "class" },
        { visibility: "class", classId: "not-a-uuid" },
        { visibility: "public", classId: classA1 },
        { title: "   " },
        { title: "x".repeat(201) },
        { category: "Bài tập" },
        { visibility: "everyone" },
        { pageCount: "0" },
        { pageCount: "5001" },
        { pageCount: "1.5" },
        { pageCount: "abc" },
      ];
      for (const q of cases) {
        const r = await uploadPdf(tA.cookie, minimalPdf(), q);
        expect(r.status, JSON.stringify(q)).toBe(400);
        expect(await j(r)).toEqual({ error: "invalid_query" });
      }
    });
  });

  it("title with diacritics round-trips; Content-Disposition carries filename* and an ASCII filename", async () => {
    const title = "Tổng hợp công thức mũ – logarit";
    const d = await uploadOk(tA.cookie, minimalPdf(2048, 3), { title: `  ${title}  ` });
    expect(d.title).toBe(title);
    const r = await getFile(d.id);
    const cd = r.headers.get("content-disposition")!;
    expect(cd.startsWith("inline;")).toBe(true);
    expect(cd).toContain("filename*=UTF-8''T%E1%BB%95ng%20h%E1%BB%A3p");
    expect(cd).toMatch(/filename="Tong-hop-cong-thuc-mu-logarit\.pdf"/);
    expect(/^[\x20-\x7e]*$/.test(cd)).toBe(true);
  });

  it("403 for a student, 401 anonymous", async () => {
    await expectNothingLeft(async () => {
      expect((await uploadPdf(viewers.active, minimalPdf())).status).toBe(403);
      expect((await uploadPdf(undefined, minimalPdf())).status).toBe(401);
    });
  });

  it("orphan cleanup: if the DB insert fails after the blob was written, the blob is deleted", async () => {
    await h.db.execute(sql`alter table documents add constraint t_fail_insert check (title <> 'FAIL-INSERT')`);
    try {
      await expectNothingLeft(async () => {
        const r = await uploadPdf(tA.cookie, minimalPdf(5000), { title: "FAIL-INSERT" });
        expect(r.status).toBe(500);
      });
    } finally {
      await h.db.execute(sql`alter table documents drop constraint t_fail_insert`);
    }
  });
});

describe("storage quota", () => {
  it("507 storage_full when documents + assets would exceed 95% of the quota; exact limit is allowed", async () => {
    const q = await createHarness();
    const t = await q.login();
    const limit = Math.floor((STORAGE_QUOTA_BYTES * 95) / 100);
    // 4 × 2e9 + 2 dòng nữa = limit − 1024 (cột integer tối đa ~2.1e9 mỗi dòng).
    const sizes = [2e9, 2e9, 2e9, 2e9, 1_100_273_664, limit - 1024 - 8e9 - 1_100_273_664];
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(limit - 1024);
    await q.db.insert(assets).values(
      sizes.map((bytes, i) => ({ sha256: `quota-${i}`, r2Key: `assets/quota-${i}`, mime: "image/png", bytes, createdBy: t.id })),
    );
    const send = (bytes: Uint8Array) =>
      q.req("POST", `/documents/pdf?${new URLSearchParams(baseQuery)}`, {
        cookie: t.cookie,
        raw: bytes as BodyInit,
        type: "application/pdf",
        headers: { "content-length": String(bytes.length) },
      });
    const full = await send(minimalPdf(1025));
    expect(full.status).toBe(507);
    expect(await j(full)).toEqual({ error: "storage_full" });
    expect(q.blobs.size()).toBe(0);
    const ok = await send(minimalPdf(1024));
    expect(ok.status).toBe(201);
    const list = await j(await q.req("GET", "/documents", { cookie: t.cookie }));
    expect(list.usedBytes).toBe(limit);
    expect(list.quotaBytes).toBe(STORAGE_QUOTA_BYTES);
    const after = await send(minimalPdf(16));
    expect(after.status).toBe(507);
  });
});

// ---------------------------------------------------------------- quyền xem

describe("access matrix", () => {
  const cols = ["owner", "teacherB", "active", "pending", "otherClass", "noClass", "anon"] as const;
  const matrix: Record<"class" | "students" | "public", number[]> = {
    class: [200, 404, 200, 404, 404, 404, 404],
    students: [200, 404, 200, 404, 200, 404, 404],
    public: [200, 200, 200, 200, 200, 200, 200],
  };
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ids.class = (await uploadOk(tA.cookie, minimalPdf(1500, 11), { title: "M-class", visibility: "class", classId: classA1 })).id;
    ids.students = (await uploadOk(tA.cookie, minimalPdf(1500, 12), { title: "M-students", visibility: "students" })).id;
    ids.public = (await uploadOk(tA.cookie, minimalPdf(1500, 13), { title: "M-public", visibility: "public" })).id;
  });

  it("GET /documents/:id/file follows the matrix", async () => {
    for (const vis of ["class", "students", "public"] as const) {
      for (const [i, col] of cols.entries()) {
        const r = await getFile(ids[vis]!, viewers[col]);
        expect(r.status, `${vis} × ${col}`).toBe(matrix[vis][i]);
        if (r.status === 404) expect(await j(r)).toEqual({ error: "not_found" });
        else await r.arrayBuffer();
      }
    }
  });

  it("GET /me/documents of each student matches the matrix", async () => {
    for (const col of ["active", "pending", "otherClass", "noClass"] as const) {
      const r = await call("GET", "/me/documents", { cookie: viewers[col] });
      expect(r.status).toBe(200);
      const list = (await j(r)) as { id: string }[];
      const got = new Set(list.map((d) => d.id));
      const i = cols.indexOf(col);
      for (const vis of ["class", "students", "public"] as const) {
        expect(got.has(ids[vis]!), `${col} sees ${vis}`).toBe(matrix[vis][i] === 200);
      }
    }
  });

  it("/me/documents payload: audience, fileUrl, newest first; teachers get 403", async () => {
    const list = await j(await call("GET", "/me/documents", { cookie: viewers.active }));
    const byId = new Map(list.map((d: any) => [d.id, d]));
    expect(byId.get(ids.class)).toMatchObject({
      title: "M-class",
      kind: "pdf",
      audience: "Lớp Luyện thi A1",
      fileUrl: `/api/v1/documents/${ids.class}/file`,
      bytes: 1500,
    });
    expect((byId.get(ids.students) as any).audience).toBe("Mọi học sinh");
    expect((byId.get(ids.public) as any).audience).toBe("Công khai");
    const times = list.map((d: any) => Date.parse(d.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect((await call("GET", "/me/documents", { cookie: tA.cookie })).status).toBe(403);
    expect((await call("GET", "/me/documents")).status).toBe(401);
  });

  it("download headers: pdf type, nosniff, CSP sandbox, cache by visibility; never a bucket URL", async () => {
    const priv = await getFile(ids.class!, viewers.active);
    expect(priv.headers.get("content-type")).toBe("application/pdf");
    expect(priv.headers.get("x-content-type-options")).toBe("nosniff");
    expect(priv.headers.get("content-security-policy")).toBe("sandbox");
    expect(priv.headers.get("cache-control")).toBe("private, no-store");
    expect(priv.headers.get("content-length")).toBe("1500");
    await priv.arrayBuffer();
    const pub = await getFile(ids.public!);
    expect(pub.headers.get("cache-control")).toBe("public, max-age=300");
    await pub.arrayBuffer();
    const stu = await getFile(ids.students!, viewers.otherClass);
    expect(stu.headers.get("cache-control")).toBe("private, no-store");
    await stu.arrayBuffer();
    expect(priv.headers.get("location")).toBeNull();
  });

  it("a guest (ttc_guest cookie, no session) cannot read class/students documents", async () => {
    const res = await call("POST", "/exams/import", { cookie: tA.cookie, body: makeBundle("doc-g1") });
    const examId = (await j(res)).examId as string;
    await call("POST", `/exams/${examId}/publish?force=true`, { cookie: tA.cookie });
    const l = await seedGuestLink(h.db, tA.id, { examId });
    const st = await call("POST", `/public/k/${l.code}/start`, {
      body: { name: "Khách Thử", phone: "0987 654 321", grade: "12" },
      headers: { "cf-connecting-ip": "10.9.9.9" },
    });
    expect(st.status).toBe(201);
    const g = guestCookie(st);
    expect((await getFile(ids.class!, g)).status).toBe(404);
    expect((await getFile(ids.students!, g)).status).toBe(404);
    expect((await getFile(ids.public!, g)).status).toBe(200);
    expect((await call("GET", "/me/documents", { cookie: g })).status).toBe(401);
  });

  it("a student who must change password is treated as anonymous", async () => {
    const s = await seedStudent(h.db, { mustChange: true });
    await h.db.execute(sql`insert into class_members (class_id, user_id, status) values (${classA1}, ${s.id}, 'active')`);
    const cookie = await h.loginWith(s.username, s.password);
    expect((await getFile(ids.class!, cookie)).status).toBe(404);
    expect((await getFile(ids.public!, cookie)).status).toBe(200);
  });

  it("unknown or malformed ids are 404", async () => {
    expect((await getFile("00000000-0000-0000-0000-000000000000", tA.cookie)).status).toBe(404);
    expect((await getFile("nope", tA.cookie)).status).toBe(404);
  });
});

describe("downloads counter", () => {
  it("student downloads twice -> 2; owner download does not count", async () => {
    const d = await uploadOk(tA.cookie, minimalPdf(1100, 21), { visibility: "students" });
    for (let i = 0; i < 2; i++) await (await getFile(d.id, viewers.active)).arrayBuffer();
    await (await getFile(d.id, tA.cookie)).arrayBuffer();
    expect((await docRow(d.id))!.downloads).toBe(2);
    await (await getFile(d.id, viewers.noClass)).arrayBuffer(); // 404: không đếm
    expect((await docRow(d.id))!.downloads).toBe(2);
  });
});

describe("HEAD /file", () => {
  it("does not bump downloads nor open the blob body", async () => {
    const d = await uploadOk(tA.cookie, minimalPdf(1100, 22), { visibility: "students" });
    const key = (await docRow(d.id))!.r2Key!;
    const spy = vi.spyOn(h.blobs, "get");
    const res = await call("HEAD", `/documents/${d.id}/file`, { cookie: viewers.active });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect((await docRow(d.id))!.downloads).toBe(0);
    expect(await h.blobs.has(key)).toBe(true);
    expect((await call("HEAD", `/documents/${d.id}/file`, { cookie: viewers.noClass })).status).toBe(404);
  });
});

// ---------------------------------------------------------------- quản lý

describe("teacher management", () => {
  it("PUT /:id/file replaces the PDF: old key gone, download returns new bytes", async () => {
    const d = await uploadOk(tA.cookie, minimalPdf(3000, 31), { pageCount: "3" });
    const oldKey = (await docRow(d.id))!.r2Key!;
    const next = minimalPdf(2 * 1024 * 1024, 32);
    const r = await uploadPdf(tA.cookie, next, { pageCount: "40" }, { method: "PUT", path: `/documents/${d.id}/file` });
    expect(r.status).toBe(200);
    const body = await j(r);
    expect(body).toMatchObject({ id: d.id, bytes: next.length, pageCount: 40 });
    const row = (await docRow(d.id))!;
    expect(row.r2Key).not.toBe(oldKey);
    expect(await h.blobs.has(oldKey)).toBe(false);
    expect(await h.blobs.has(row.r2Key!)).toBe(true);
    const got = await getFile(d.id);
    expect(sameBytes(new Uint8Array(await got.arrayBuffer()), next)).toBe(true);
  });

  it("PUT /:id/file: bad magic keeps the old file; teacher B gets 404; video gets 409", async () => {
    const orig = minimalPdf(3000, 33);
    const d = await uploadOk(tA.cookie, orig);
    await expectNothingLeft(async () => {
      const bad = await uploadPdf(tA.cookie, fakePng(1), {}, { method: "PUT", path: `/documents/${d.id}/file` });
      expect(bad.status).toBe(415);
      const other = await uploadPdf(tB.cookie, minimalPdf(), {}, { method: "PUT", path: `/documents/${d.id}/file` });
      expect(other.status).toBe(404);
      const lie = await uploadPdf(tA.cookie, minimalPdf(), {}, { method: "PUT", path: `/documents/${d.id}/file`, length: 5000 });
      expect(lie.status).toBe(400);
    });
    expect(sameBytes(new Uint8Array(await (await getFile(d.id)).arrayBuffer()), orig)).toBe(true);
    const v = await call("POST", "/documents/video", {
      cookie: tA.cookie,
      body: { title: "Video", category: "Chuyên đề ôn", visibility: "public", videoUrl: "https://youtu.be/abc" },
    });
    const vid = (await j(v)).id;
    const r = await uploadPdf(tA.cookie, minimalPdf(), {}, { method: "PUT", path: `/documents/${vid}/file` });
    expect(r.status).toBe(409);
    expect(await j(r)).toEqual({ error: "not_pdf_document" });
  });

  it("PUT race: if the row no longer points at the old key, the new blob is deleted and the call is 404", async () => {
    const d = await uploadOk(tA.cookie, minimalPdf(3000, 51));
    const before = (await docRow(d.id))!.r2Key!;
    const orig = h.blobs.putPeeked.bind(h.blobs);
    const spy = vi.spyOn(h.blobs, "putPeeked").mockImplementation(async (...a) => {
      await orig(...a);
      // Một PUT khác đã thắng trong lúc blob này đang được ghi.
      await h.db.update(documents).set({ r2Key: "documents/winner.pdf" }).where(eq(documents.id, d.id));
    });
    const keysBefore = [...h.blobs.keys()].sort();
    const r = await uploadPdf(tA.cookie, minimalPdf(2000, 52), {}, { method: "PUT", path: `/documents/${d.id}/file` });
    spy.mockRestore();
    expect(r.status).toBe(404);
    expect([...h.blobs.keys()].sort()).toEqual(keysBefore);
    expect(await h.blobs.has(before)).toBe(true);
    expect((await docRow(d.id))!.r2Key).toBe("documents/winner.pdf");
  });

  it("titles lose control characters; video URLs are stored as URL.href", async () => {
    const d = await uploadOk(tA.cookie, minimalPdf(1500, 53), { title: "  Chương\u0001 1\u0007\n\u200e ôn " });
    const row = await docRow(d.id);
    expect(row!.title).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect(row!.title.startsWith("Chương")).toBe(true);
    const v = await call("POST", "/documents/video", {
      cookie: tA.cookie,
      body: { title: "V\u0001ideo", category: "Chuyên đề ôn", visibility: "public", videoUrl: " https://YOUTU.BE/abc?t=1 " },
    });
    expect(v.status).toBe(201);
    const vb = await j(v);
    expect(vb.title).toBe("V ideo");
    expect(vb.videoUrl).toBe("https://youtu.be/abc?t=1");
    const p = await call("PATCH", `/documents/${vb.id}`, { cookie: tA.cookie, body: { videoUrl: "https://WWW.youtube.com/watch?v=x" } });
    expect((await j(p)).videoUrl).toBe("https://www.youtube.com/watch?v=x");
  });

  it("DELETE: 204, then download is 404 and the blob is gone; teacher B gets 404", async () => {
    const d = await uploadOk(tA.cookie, minimalPdf(1200, 41));
    const key = (await docRow(d.id))!.r2Key!;
    expect((await call("DELETE", `/documents/${d.id}`, { cookie: tB.cookie })).status).toBe(404);
    const r = await call("DELETE", `/documents/${d.id}`, { cookie: tA.cookie });
    expect(r.status).toBe(204);
    expect((await getFile(d.id, tA.cookie)).status).toBe(404);
    expect(await h.blobs.has(key)).toBe(false);
    expect(await docRow(d.id)).toBeUndefined();
    expect((await call("DELETE", `/documents/${d.id}`, { cookie: tA.cookie })).status).toBe(404);
  });

  it("video: non-YouTube 400 invalid_body; youtu.be 201 and its /file is 404", async () => {
    const bad = await call("POST", "/documents/video", {
      cookie: tA.cookie,
      body: { title: "V", category: "Chuyên đề ôn", visibility: "public", videoUrl: "https://evil.com/watch?v=1" },
    });
    expect(bad.status).toBe(400);
    expect(await j(bad)).toEqual({ error: "invalid_body" });
    for (const extra of [{ videoMinutes: 0 }, { videoMinutes: 601 }, { videoMinutes: 2.5 }, { classId: classA1 }]) {
      const r = await call("POST", "/documents/video", {
        cookie: tA.cookie,
        body: { title: "V", category: "Chuyên đề ôn", visibility: "public", videoUrl: "https://youtu.be/abc", ...extra },
      });
      expect(r.status, JSON.stringify(extra)).toBe(400);
    }
    const ok = await call("POST", "/documents/video", {
      cookie: tA.cookie,
      body: { title: "Bài giảng", category: "Sách lý thuyết", visibility: "class", classId: classA2, videoUrl: "https://youtu.be/abc", videoMinutes: 25 },
    });
    expect(ok.status).toBe(201);
    const v = await j(ok);
    expect(v).toMatchObject({
      kind: "video",
      videoUrl: "https://youtu.be/abc",
      videoMinutes: 25,
      bytes: null,
      classes: [{ id: classA2 }],
    });
    expect((await getFile(v.id, tA.cookie)).status).toBe(404);
    const mine = await j(await call("GET", "/me/documents", { cookie: viewers.otherClass }));
    expect(mine.find((d: any) => d.id === v.id)).toMatchObject({ fileUrl: null, videoUrl: "https://youtu.be/abc" });
    const b = await call("POST", "/documents/video", {
      cookie: tA.cookie,
      body: { title: "V", category: "Chuyên đề ôn", visibility: "class", classId: classB1, videoUrl: "https://youtu.be/abc" },
    });
    expect(b.status).toBe(400);
    expect((await call("POST", "/documents/video", { cookie: viewers.active, body: {} })).status).toBe(403);
  });

  it("GET /documents lists only own documents, newest first, with usedBytes and class filter", async () => {
    await uploadOk(tB.cookie, minimalPdf(1000, 51), { title: "B-doc" });
    const r = await call("GET", "/documents", { cookie: tA.cookie });
    expect(r.status).toBe(200);
    const list = await j(r);
    expect(list.items.some((d: any) => d.title === "B-doc")).toBe(false);
    expect(list.items.length).toBeGreaterThan(3);
    const times = list.items.map((d: any) => Date.parse(d.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    const res = await h.db.execute(
      sql`select ((select coalesce(sum(bytes),0) from documents) + (select coalesce(sum(bytes),0) from assets))::float8 as total`,
    );
    const [{ total }] = (res as unknown as { rows: { total: number }[] }).rows;
    expect(list.usedBytes).toBe(Number(total));
    expect(list.quotaBytes).toBe(STORAGE_QUOTA_BYTES);
    const f = await j(await call("GET", `/documents?classId=${classA1}`, { cookie: tA.cookie }));
    expect(f.items.length).toBeGreaterThan(0);
    expect(f.items.every((d: any) => d.classes.some((c: any) => c.id === classA1))).toBe(true);
    expect((await call("GET", "/documents?classId=zzz", { cookie: tA.cookie })).status).toBe(400);
    expect((await call("GET", "/documents", { cookie: viewers.active })).status).toBe(403);
    const bList = await j(await call("GET", "/documents", { cookie: tB.cookie }));
    expect(bList.items.map((d: any) => d.title)).toEqual(["B-doc"]);
  });

  it("PATCH updates fields and updatedAt, enforces the same rules, isolates teachers", async () => {
    const d = await uploadOk(tA.cookie, minimalPdf(1000, 61), { visibility: "public" });
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const r = await call("PATCH", `/documents/${d.id}`, {
      cookie: tA.cookie,
      body: { title: "Đổi tên", category: "Sách tóm tắt", visibility: "class", classId: classA1 },
    });
    expect(r.status).toBe(200);
    const u = await j(r);
    expect(u).toMatchObject({
      title: "Đổi tên",
      category: "Sách tóm tắt",
      visibility: "class",
      classes: [{ id: classA1, name: "Luyện thi A1" }],
    });
    expect(Date.parse(u.updatedAt)).toBe(h.clock.now.getTime());
    expect((await getFile(d.id)).status).toBe(404);
    // về "students": danh sách lớp tự bỏ
    const s = await j(await call("PATCH", `/documents/${d.id}`, { cookie: tA.cookie, body: { visibility: "students" } }));
    expect(s).toMatchObject({ visibility: "students", classes: [] });
    for (const body of [
      { visibility: "class", classId: classB1 },
      { visibility: "class" },
      { title: "" },
      { category: "x" },
      { videoUrl: "https://youtu.be/abc" },
      { videoMinutes: 5 },
      { classId: classA1 },
      { title: 5 },
    ]) {
      const bad = await call("PATCH", `/documents/${d.id}`, { cookie: tA.cookie, body });
      expect(bad.status, JSON.stringify(body)).toBe(400);
      expect(await j(bad)).toEqual({ error: "invalid_body" });
    }
    expect((await call("PATCH", `/documents/${d.id}`, { cookie: tB.cookie, body: { title: "hack" } })).status).toBe(404);
    expect((await docRow(d.id))!.title).toBe("Đổi tên");
  });

  it("PATCH a video: YouTube rule applies to videoUrl", async () => {
    const v = await j(
      await call("POST", "/documents/video", {
        cookie: tA.cookie,
        body: { title: "V2", category: "Chuyên đề ôn", visibility: "public", videoUrl: "https://youtu.be/v2" },
      }),
    );
    expect(
      (await call("PATCH", `/documents/${v.id}`, { cookie: tA.cookie, body: { videoUrl: "https://evil.com/x" } })).status,
    ).toBe(400);
    const ok = await j(
      await call("PATCH", `/documents/${v.id}`, {
        cookie: tA.cookie,
        body: { videoUrl: "https://www.youtube.com/watch?v=q", videoMinutes: null },
      }),
    );
    expect(ok).toMatchObject({ videoUrl: "https://www.youtube.com/watch?v=q", videoMinutes: null });
  });
});

// ---------------------------------------------------------------- không lộ khoá R2

describe("no response exposes the R2 key", () => {
  it("no JSON body or header contains r2Key / r2_key / a documents/<uuid>.pdf key", async () => {
    await new Promise((r) => setTimeout(r, 20)); // chờ các clone().text() còn dở
    const keys = (await h.db.select({ k: documents.r2Key }).from(documents)).map((r) => r.k).filter(Boolean) as string[];
    expect(keys.length).toBeGreaterThan(5);
    expect(seenBodies.length).toBeGreaterThan(30);
    for (const t of [...seenBodies, ...seenHeaders]) {
      expect(t).not.toMatch(/r2_?key/i);
      expect(t).not.toMatch(/documents\/[0-9a-f-]{36}\.pdf/);
      for (const k of keys) expect(t.includes(k)).toBe(false);
    }
    for (const t of seenBodies) {
      const ks = deepKeys(JSON.parse(t));
      expect(ks.has("r2Key")).toBe(false);
    }
  });
});
