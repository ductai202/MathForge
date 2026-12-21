import { STORAGE_QUOTA_BYTES } from "@ttc/core";
import { beforeEach, describe, expect, it } from "vitest";
import { jpegSize, purgeEssayBlobs } from "../src/essays/images";
import { aiSecrets } from "../src/grading/secrets";
import { documents, essayImages } from "../src/db/schema";
import { seedEssayExam, type EssayFx } from "./essay-fixture";
import { createHarness, type Harness } from "./harness";
import { j } from "./helpers";

const SECRET = "test-secret-0123456789-abcdefghijklmnop";
let h: Harness;
let fx: EssayFx;

beforeEach(async () => {
  h = await createHarness({ ai: { keysSecret: SECRET, publicOrigin: "https://ttc.example.com", maxRetries: 0 } });
  fx = await seedEssayExam(h);
});

const put = (cookie: string, attemptId: string, number: number, bytes: Uint8Array, type = "image/jpeg") =>
  h.req("PUT", `/attempts/${attemptId}/essay-images?number=${number}`, {
    cookie, raw: bytes as BodyInit, type, headers: { "content-length": String(bytes.byteLength) },
  });

describe("jpegSize", () => {
  it("reads baseline, progressive, and rejects truncated or non-JPEG data", () => {
    expect(jpegSize(fx.jpeg(320, 200))).toEqual({ width: 320, height: 200 });
    const prog = fx.jpeg(640, 480);
    const i = prog.indexOf(0xc0, 20);
    prog[i] = 0xc2; // SOF2
    expect(jpegSize(prog)).toEqual({ width: 640, height: 480 });
    expect(jpegSize(fx.jpeg(10, 10).slice(0, 25))).toBeNull();
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
  it("is strict: needs SOS, EOI as the very last bytes, and no trailing data", () => {
    const ok = fx.jpeg(50, 40, 64);
    expect(jpegSize(ok)).toEqual({ width: 50, height: 40 });
    const trailing = new Uint8Array(ok.length + 3);
    trailing.set(ok);
    expect(jpegSize(trailing)).toBeNull(); // bytes after EOI
    expect(jpegSize(ok.slice(0, ok.length - 2))).toBeNull(); // no EOI
    const noScan = new Uint8Array([...ok.slice(0, ok.indexOf(0xda) - 1), 0xff, 0xd9]);
    expect(jpegSize(noScan)).toBeNull(); // SOF but no SOS
    const early = new Uint8Array(ok);
    early[early.length - 8] = 0xff;
    early[early.length - 7] = 0xd9; // EOI in the middle of the scan data
    expect(jpegSize(early)).toBeNull();
  });
});

describe("essay answers", () => {
  it("saves typed text for an essay and refuses checking it in practice", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    expect((await h.req("PUT", `/attempts/${a}/answers`, { cookie: fx.s.cookie, body: { answers: [{ number: 2, response: { essay: "MA + MC = 2MO" } }] } })).status).toBe(200);
    expect((await h.req("PUT", `/attempts/${a}/answers`, { cookie: fx.s.cookie, body: { answers: [{ number: 2, response: { essay: "x".repeat(5001) } }] } })).status).toBe(400);
    expect((await h.req("PUT", `/attempts/${a}/answers`, { cookie: fx.s.cookie, body: { answers: [{ number: 2, response: { text: "x" } }] } })).status).toBe(400);
    const view = await j(await h.req("GET", `/attempts/${a}`, { cookie: fx.s.cookie }));
    expect(view.items.find((i: any) => i.number === 2)).toMatchObject({ type: "essay", maxPoints: 2 });
    expect(view.items.find((i: any) => i.number === 2).rubric).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain("Bước 1");
    const p = await seedEssayExam(h, { mode: "practice" });
    const pa = await p.startAttempt(p.s.cookie);
    expect(await j(await h.req("POST", `/attempts/${pa}/check`, { cookie: p.s.cookie, body: { number: 2, response: { essay: "x" } } }))).toEqual({ error: "not_checkable" });
  });
});

describe("essay images", () => {
  it("uploads up to four JPEGs per question and lists them in the attempt view", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    for (let i = 1; i <= 4; i++) {
      const r = await put(fx.s.cookie, a, 2, fx.jpeg(1200, 1600));
      expect(r.status).toBe(201);
      expect((await j(r)).position).toBe(i);
    }
    expect(await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)))).toEqual({ error: "too_many_images" });
    expect((await put(fx.s.cookie, a, 3, fx.jpeg(10, 10))).status).toBe(201); // other question has its own four
    const view = await j(await h.req("GET", `/attempts/${a}`, { cookie: fx.s.cookie }));
    expect(view.essayImages["2"]).toHaveLength(4);
    expect(view.essayImages["2"][0].url).toMatch(/^\/api\/v1\/essay-images\/[0-9a-f-]{36}$/);
    expect(h.blobs.size()).toBeGreaterThanOrEqual(5);
  });
  it("rejects non-JPEG, oversize bytes, oversize dimensions, non-essay questions", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    expect((await put(fx.s.cookie, a, 2, fx.jpeg(10, 10), "image/png")).status).toBe(415);
    expect(await j(await put(fx.s.cookie, a, 2, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])))).toEqual({ error: "not_jpeg" });
    expect((await put(fx.s.cookie, a, 2, fx.jpeg(10, 10, 1_500_001))).status).toBe(413);
    expect(await j(await put(fx.s.cookie, a, 2, fx.jpeg(1601, 900)))).toEqual({ error: "image_too_large_dimensions" });
    expect((await put(fx.s.cookie, a, 1, fx.jpeg(10, 10))).status).toBe(404);
    expect((await put(fx.s.cookie, a, 99, fx.jpeg(10, 10))).status).toBe(404);
    const noLen = await h.req("PUT", `/attempts/${a}/essay-images?number=2`, { cookie: fx.s.cookie, raw: fx.jpeg(10, 10) as BodyInit, type: "image/jpeg" });
    expect(noLen.status).toBe(411);
    expect([...h.blobs.keys()].filter((k) => k.startsWith("essay/"))).toEqual([]);
  });
  it("counts toward the 9 GB quota", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    // documents.bytes là integer (≤ 2 GB mỗi dòng): chia thành nhiều dòng cho tới sát ngưỡng 95%.
    let left = Math.floor(STORAGE_QUOTA_BYTES * 0.95) - 10;
    for (let i = 0; left > 0; i++) {
      const bytes = Math.min(left, 2_000_000_000);
      await h.db.insert(documents).values({ teacherId: fx.t.id, title: `big${i}`, category: "Đề thi", kind: "pdf", r2Key: `k${i}`, bytes, visibility: "students" });
      left -= bytes;
    }
    expect((await put(fx.s.cookie, a, 2, fx.jpeg(10, 10, 100))).status).toBe(507);
  });
  it("only the owner can change images, only while the attempt is open", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    const { id } = await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)));
    expect((await put(fx.s2.cookie, a, 2, fx.jpeg(10, 10))).status).toBe(404);
    expect((await h.req("DELETE", `/attempts/${a}/essay-images/${id}`, { cookie: fx.s2.cookie })).status).toBe(404);
    expect((await h.req("DELETE", `/attempts/${a}/essay-images/${id}`, { cookie: fx.s.cookie })).status).toBe(204);
    const { id: id2 } = await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)));
    await h.req("POST", `/attempts/${a}/submit`, { cookie: fx.s.cookie });
    expect((await put(fx.s.cookie, a, 2, fx.jpeg(10, 10))).status).toBe(409);
    expect((await h.req("DELETE", `/attempts/${a}/essay-images/${id2}`, { cookie: fx.s.cookie })).status).toBe(409);
  });
  it("deleting removes the blob and frees the position", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    const before = h.blobs.size();
    const { id } = await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)));
    expect(h.blobs.size()).toBe(before + 1);
    await h.req("DELETE", `/attempts/${a}/essay-images/${id}`, { cookie: fx.s.cookie });
    expect(h.blobs.size()).toBe(before);
    expect((await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)))).position).toBe(1);
  });
  it("serves an image to its student and to the owning teacher only", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    const { id } = await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)));
    for (const [cookie, status] of [[fx.s.cookie, 200], [fx.t.cookie, 200], [fx.s2.cookie, 404], [fx.t2.cookie, 404], [undefined, 401]] as const) {
      const r = await h.req("GET", `/essay-images/${id}`, { cookie });
      expect(r.status, String(cookie)).toBe(status);
      if (status === 200) {
        expect(r.headers.get("cache-control")).toBe("private, no-store");
        expect(r.headers.get("content-type")).toBe("image/jpeg");
      }
    }
  });
});

describe("signed image URLs", () => {
  it("works without a session until it expires; tampering and missing secret give 404", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    const { id } = await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)));
    const sig = await aiSecrets(SECRET)!.signImage(id, h.clock.now);
    const path = `/essay-images/${id}/signed?exp=${sig.exp}&sig=${sig.sig}`;
    const ok = await h.req("GET", path);
    expect([ok.status, ok.headers.get("content-type"), ok.headers.get("cache-control")]).toEqual([200, "image/jpeg", "private, no-store"]);
    expect((await h.req("GET", `/essay-images/${id}/signed?exp=${sig.exp + 1}&sig=${sig.sig}`)).status).toBe(404);
    expect((await h.req("GET", `/essay-images/${id}/signed?exp=${sig.exp}&sig=${sig.sig.slice(1)}A`)).status).toBe(404);
    expect((await h.req("GET", `/essay-images/${crypto.randomUUID()}/signed?exp=${sig.exp}&sig=${sig.sig}`)).status).toBe(404);
    expect((await h.req("GET", `/essay-images/${id}/signed`)).status).toBe(404);
    h.clock.now = new Date((sig.exp + 1) * 1000);
    expect((await h.req("GET", path)).status).toBe(404);
    const noSecret = await createHarness(); // keysSecret null
    expect((await noSecret.req("GET", path)).status).toBe(404);
  });
});

it("guest links refuse exams with essays", async () => {
  expect(await j(await h.req("POST", "/guest-links", { cookie: fx.t.cookie, body: { examId: fx.examId, name: "x", kind: "public", expiresAt: "2027-01-01T00:00:00Z", showAnswers: false } }))).toEqual({ error: "exam_has_essay" });
});

describe("essay image caps and cleanup", () => {
  it("caps images per attempt (12) and bytes per attempt (8 MB)", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    const rows = [4, 5, 6].flatMap((n) => [1, 2, 3, 4].map((position) => ({ attemptId: a, questionNumber: n, position, r2Key: `essay/${a}/seed-${n}-${position}.jpg`, bytes: 1000, width: 10, height: 10 })));
    await h.db.insert(essayImages).values(rows);
    expect(await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)))).toEqual({ error: "too_many_images" });
    const b = await fx.startAttempt(fx.s2.cookie);
    for (const n of [2, 2, 2, 2, 3]) expect((await put(fx.s2.cookie, b, n, fx.jpeg(10, 10, 1_400_000))).status).toBe(201);
    const r = await put(fx.s2.cookie, b, 3, fx.jpeg(10, 10, 1_400_000)); // 6 x 1.4 MB > 8 MB
    expect([r.status, await j(r)]).toEqual([413, { error: "attempt_images_too_large" }]);
  });
  it("limits uploads per student per 24 hours, and deleting does not give the quota back", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    let ok = 0;
    let last = 201;
    for (let i = 0; i < 70 && last === 201; i++) {
      const r = await put(fx.s.cookie, a, 2, fx.jpeg(10, 10));
      last = r.status;
      if (r.status === 201) {
        ok++;
        await h.req("DELETE", `/attempts/${a}/essay-images/${(await j(r)).id}`, { cookie: fx.s.cookie });
      }
    }
    expect([ok, last]).toEqual([60, 429]);
    h.clock.now = new Date(h.clock.now.getTime() + 25 * 3_600_000);
    const a2 = await fx.startAttempt(fx.s.cookie);
    expect((await put(fx.s.cookie, a2, 2, fx.jpeg(10, 10))).status).toBe(201);
  });
  it("purgeEssayBlobs removes the R2 objects of the given attempts", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    await put(fx.s.cookie, a, 2, fx.jpeg(10, 10));
    await put(fx.s.cookie, a, 3, fx.jpeg(10, 10));
    const before = h.blobs.size();
    expect(await purgeEssayBlobs(h.db, h.blobs, [a])).toBe(2);
    expect(h.blobs.size()).toBe(before - 2);
    expect(await purgeEssayBlobs(h.db, h.blobs, [])).toBe(0);
  });
  it("delete refuses once the attempt is submitted (checked under the attempt lock)", async () => {
    const a = await fx.startAttempt(fx.s.cookie);
    const id = (await j(await put(fx.s.cookie, a, 2, fx.jpeg(10, 10)))).id;
    await h.req("POST", `/attempts/${a}/submit`, { cookie: fx.s.cookie });
    expect((await h.req("DELETE", `/attempts/${a}/essay-images/${id}`, { cookie: fx.s.cookie })).status).toBe(409);
    expect((await h.req("DELETE", `/attempts/${a}/essay-images/00000000-0000-4000-8000-000000000000`, { cookie: fx.s.cookie })).status).toBe(404);
  });
});
