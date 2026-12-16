import { collectImageSrcs, validateBundle } from "@ttc/core";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import type { Db } from "../src/db/client";
import { exams, questionGroups, questions } from "../src/db/schema";
import { imageRefs } from "../src/exams/mapping";
import { createHarness, fakePng, makeBundle, type Harness } from "./harness";
import { j } from "./helpers";

let h: Harness;
let teacher: Awaited<ReturnType<Harness["login"]>>;
let key: string;
let imageId: string;
let n = 0;
const code = () => `de-${++n}`;

beforeAll(async () => {
  h = await createHarness();
  teacher = await h.login();
  key = await h.makeKey(teacher.cookie);
  imageId = (await h.upload({ cookie: teacher.cookie }, fakePng(900))).body.id;
});

const doImport = (bundle: unknown, o: { cookie?: string; key?: string; replace?: boolean; headers?: Record<string, string> } = { cookie: teacher.cookie }) =>
  h.req("POST", `/exams/import${o.replace ? "?replace=true" : ""}`, { cookie: o.cookie, key: o.key, headers: o.headers, body: bundle });
const importOk = async (bundle: ReturnType<typeof makeBundle>) => {
  const res = await doImport(bundle);
  expect(res.status).toBe(201);
  return j(res);
};
const examRows = (c: string) => h.db.select().from(exams).where(eq(exams.code, c));

describe("POST /exams/import - success", () => {
  it("201 with examId/status draft/questionCount and writes rows", async () => {
    const c = code();
    const res = await doImport(makeBundle(c, imageId));
    expect(res.status).toBe(201);
    const body = await j(res);
    expect(body).toEqual({ examId: expect.any(String), status: "draft", questionCount: 3 });
    const [e] = await examRows(c);
    expect(e).toMatchObject({ id: body.examId, status: "draft", title: `Đề ${c}`, durationMinutes: 90, scale: 10, description: "mô tả", tags: ["hsa"], createdBy: teacher.id, publishedAt: null });
    const qs = await h.db.select().from(questions).where(eq(questions.examId, e!.id));
    expect(qs).toHaveLength(3);
    const q1 = qs.find((q) => q.number === 1)!;
    expect(q1).toMatchObject({ type: "mcq", answer: "B", level: "NB", tags: ["dai-so"] });
    expect((q1.choices as unknown[]).length).toBe(4);
    const q3 = qs.find((q) => q.number === 3)!;
    expect(q3).toMatchObject({ answer: "-3", accept: ["−3"], videoUrl: "https://youtu.be/x", points: 1 });
  });

  it("maps groups[].id to question_groups.key and links questions to the group row", async () => {
    const c = code();
    const { examId } = await importOk(makeBundle(c, imageId));
    const groups = await h.db.select().from(questionGroups).where(eq(questionGroups.examId, examId));
    expect(groups).toHaveLength(1);
    expect(groups[0]!.key).toBe("g1");
    const qs = await h.db.select().from(questions).where(eq(questions.examId, examId));
    expect(qs.find((q) => q.number === 1)!.groupId).toBe(groups[0]!.id);
    expect(qs.find((q) => q.number === 2)!.groupId).toBeNull();
  });

  it("always creates a draft, even if the bundle tries to say published", async () => {
    const c = code();
    const b: any = makeBundle(c, imageId, { status: "published", publishedAt: "2026-01-01T00:00:00Z" });
    b.status = "published";
    const { examId, status } = await importOk(b);
    expect(status).toBe("draft");
    const [e] = await h.db.select().from(exams).where(eq(exams.id, examId));
    expect(e).toMatchObject({ status: "draft", publishedAt: null });
  });

  it("maps source: cookie=web, key=api, X-TTC-Source: cli=cli (with key or cookie)", async () => {
    const cases: [Parameters<typeof doImport>[1], string][] = [
      [{ cookie: teacher.cookie }, "web"],
      [{ key }, "api"],
      [{ key, headers: { "x-ttc-source": "cli" } }, "cli"],
      [{ cookie: teacher.cookie, headers: { "x-ttc-source": "cli" } }, "cli"],
      [{ key, headers: { "x-ttc-source": "evil" } }, "api"],
    ];
    for (const [o, expected] of cases) {
      const c = code();
      expect((await doImport(makeBundle(c, imageId), o)).status).toBe(201);
      expect((await examRows(c))[0]!.source, expected).toBe(expected);
    }
  });

  it("an asset uploaded by another teacher is still valid", async () => {
    const other = await h.login();
    const { body } = await h.upload({ cookie: other.cookie }, fakePng(901));
    expect((await doImport(makeBundle(code(), body.id))).status).toBe(201);
  });

  it("accepts images in group, content, choices, statements and solution", async () => {
    const c = code();
    const img = { type: "image", src: `asset:${imageId}` };
    const b: any = makeBundle(c);
    b.questions[0].choices[0] = [img];
    b.questions[0].solution = [img];
    b.questions[1].statements[2] = [img];
    b.groups[0].content.push(img);
    expect((await doImport(b)).status).toBe(201);
  });

  it("stores NFC-normalized text", async () => {
    const c = code();
    const b: any = makeBundle(c);
    b.exam.title = "Đề thi".normalize("NFD");
    expect((await doImport(b)).status).toBe(201);
    expect((await examRows(c))[0]!.title).toBe("Đề thi".normalize("NFC"));
  });

  it("accepts exactly 200 questions", async () => {
    const b: any = makeBundle(code());
    b.groups = [];
    b.questions = Array.from({ length: 200 }, (_, i) => ({ number: i + 1, type: "short_answer", content: [{ type: "text", text: `q${i}` }], answer: "1" }));
    const res = await doImport(b);
    expect(res.status).toBe(201);
    expect((await j(res)).questionCount).toBe(200);
  });

  it("imageRefs finds exactly the same sources as core's collectImageSrcs", () => {
    const img = { type: "image", src: `asset:${imageId}` };
    const b: any = makeBundle("x-code", imageId);
    b.questions[0].choices[1] = [img];
    b.questions[1].statements[0] = [img];
    b.questions[2].solution = [img];
    const v = validateBundle(b);
    if (!v.ok) throw new Error("bundle invalid");
    expect(imageRefs(v.bundle).map((r) => r.src)).toEqual(collectImageSrcs(v.bundle));
  });
});

describe("POST /exams/import - validation errors (Review Focus 4)", () => {
  it("unknown asset uuid -> 400 with a precise path", async () => {
    const b: any = makeBundle(code(), imageId);
    b.questions[0].content[1].src = "asset:00000000-0000-4000-8000-000000000000";
    const res = await doImport(b);
    expect(res.status).toBe(400);
    const body = await j(res);
    expect(body.error).toBe("invalid_bundle");
    expect(body.issues).toContainEqual({ path: "questions[0].content[1].src", message: "asset không tồn tại" });
  });

  it("reports every bad image, in group, choices, statements and solution", async () => {
    const b: any = makeBundle(code());
    const bad = (s: string) => ({ type: "image", src: s });
    b.groups[0].content.push(bad("asset:00000000-0000-4000-8000-000000000001"));
    b.questions[0].choices[2] = [bad("images/c.webp")];
    b.questions[0].solution = [bad("asset:zzz")];
    b.questions[1].statements[3] = [bad("https://evil.example/x.png")];
    const body = await j(await doImport(b));
    expect(body.issues.map((i: any) => i.path).sort()).toEqual(
      ["groups[0].content[1].src", "questions[0].choices[2][0].src", "questions[0].solution[0].src", "questions[1].statements[3][0].src"].sort(),
    );
  });

  it("relative path images/x.webp -> 400 mentioning the expected asset: form", async () => {
    const b: any = makeBundle(code(), imageId);
    b.questions[0].content[1].src = "images/x.webp";
    const res = await doImport(b);
    expect(res.status).toBe(400);
    const body = await j(res);
    const issue = body.issues.find((i: any) => i.path === "questions[0].content[1].src");
    expect(issue.message).toContain("asset:<uuid>");
  });

  it("duplicate question number -> path questions[1].number", async () => {
    const b: any = makeBundle(code(), imageId);
    b.questions[1].number = 1;
    const res = await doImport(b);
    expect(res.status).toBe(400);
    expect((await j(res)).issues).toContainEqual(expect.objectContaining({ path: "questions[1].number" }));
  });

  it("unknown groupId -> path questions[0].groupId", async () => {
    const b: any = makeBundle(code(), imageId);
    b.questions[0].groupId = "nope";
    const body = await j(await doImport(b));
    expect(body.issues).toContainEqual(expect.objectContaining({ path: "questions[0].groupId" }));
  });

  it("more than 200 questions, zero questions, bad format, bad mcq answer -> 400", async () => {
    const many: any = makeBundle(code());
    many.groups = [];
    many.questions = Array.from({ length: 201 }, (_, i) => ({ number: i + 1, type: "short_answer", content: [], answer: "1" }));
    const empty: any = { ...makeBundle(code()), questions: [] };
    const fmt: any = { ...makeBundle(code()), format: "ttc-exam/v2" };
    const mcq: any = makeBundle(code());
    mcq.questions[0].answer = "E";
    for (const b of [many, empty, fmt, mcq]) {
      const res = await doImport(b);
      expect(res.status).toBe(400);
      const body = await j(res);
      expect(body.error).toBe("invalid_bundle");
      expect(body.issues.length).toBeGreaterThan(0);
    }
  });

  it("invalid code, non-JSON body and non-object bodies -> 400 invalid_bundle", async () => {
    const bad: any = makeBundle("Bad Code!");
    expect((await doImport(bad)).status).toBe(400);
    const res = await h.req("POST", "/exams/import", { cookie: teacher.cookie, raw: "{oops", type: "application/json" });
    expect(res.status).toBe(400);
    expect((await j(res)).error).toBe("invalid_bundle");
    for (const body of [null, [], "str", 5]) expect((await doImport(body)).status).toBe(400);
  });

  it("a rejected bundle writes nothing", async () => {
    const c = code();
    const b: any = makeBundle(c, imageId);
    b.questions[0].content[1].src = "asset:00000000-0000-4000-8000-000000000000";
    await doImport(b);
    expect(await examRows(c)).toHaveLength(0);
  });
});

describe("POST /exams/import - auth", () => {
  it("401 anonymous, 401 bad key, 403 student", async () => {
    const b = makeBundle(code());
    expect((await doImport(b, {})).status).toBe(401);
    expect((await doImport(b, { key: "ttc_bad" })).status).toBe(401);
    const s = await h.login({ role: "student" });
    expect((await doImport(b, { cookie: s.cookie })).status).toBe(403);
  });
});

describe("POST /exams/import - duplicate code and replace (Review Focus 5)", () => {
  it("second import of same code -> 409 code_exists with the examId, no duplicate", async () => {
    const c = code();
    const first = await importOk(makeBundle(c, imageId));
    const res = await doImport(makeBundle(c, imageId));
    expect(res.status).toBe(409);
    expect(await j(res)).toEqual({ error: "code_exists", examId: first.examId });
    expect(await examRows(c)).toHaveLength(1);
  });

  it("replace=true on a draft: 201, still one exam, same id, new content, old questions gone", async () => {
    const c = code();
    const first = await importOk(makeBundle(c, imageId));
    const b: any = makeBundle(c);
    b.exam.title = "Tiêu đề mới";
    b.groups = [];
    b.questions = [{ number: 7, type: "short_answer", content: [{ type: "text", text: "mới" }], answer: "2" }];
    const res = await doImport(b, { key, replace: true, headers: { "x-ttc-source": "cli" } });
    expect(res.status).toBe(201);
    const body = await j(res);
    expect(body).toEqual({ examId: first.examId, status: "draft", questionCount: 1 });
    const rows = await examRows(c);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Tiêu đề mới", source: "cli" });
    const qs = await h.db.select().from(questions).where(eq(questions.examId, first.examId));
    expect(qs.map((q) => q.number)).toEqual([7]);
    expect(await h.db.select().from(questionGroups).where(eq(questionGroups.examId, first.examId))).toHaveLength(0);
  });

  it("replace=true when the code does not exist just creates it", async () => {
    const res = await doImport(makeBundle(code()), { cookie: teacher.cookie, replace: true });
    expect(res.status).toBe(201);
  });

  it("replace=true on a published exam -> still 409, nothing changed", async () => {
    const c = code();
    const first = await importOk(makeBundle(c, imageId));
    await h.req("POST", `/exams/${first.examId}/publish`, { cookie: teacher.cookie, headers: {} , body: undefined });
    await h.req("POST", `/exams/${first.examId}/publish?force=true`, { cookie: teacher.cookie });
    expect((await examRows(c))[0]!.status).toBe("published");
    const b: any = makeBundle(c);
    b.exam.title = "KHÔNG ĐƯỢC ĐỔI";
    const res = await doImport(b, { cookie: teacher.cookie, replace: true });
    expect(res.status).toBe(409);
    expect(await j(res)).toEqual({ error: "code_exists", examId: first.examId });
    const [e] = await examRows(c);
    expect(e!.title).not.toBe("KHÔNG ĐƯỢC ĐỔI");
    expect(e!.status).toBe("published");
  });

  it("an invalid replacement bundle leaves the old exam untouched", async () => {
    const c = code();
    const first = await importOk(makeBundle(c, imageId));
    const b: any = makeBundle(c);
    b.questions[0].answer = "Z";
    expect((await doImport(b, { cookie: teacher.cookie, replace: true })).status).toBe(400);
    const qs = await h.db.select().from(questions).where(eq(questions.examId, first.examId));
    expect(qs).toHaveLength(3);
  });

  it("a failure in the middle of the transaction rolls everything back (old exam intact)", async () => {
    const c = code();
    const first = await importOk(makeBundle(c, imageId));
    const failing = new Proxy(h.db, {
      get(t, p) {
        if (p === "transaction") {
          return (fn: (tx: unknown) => unknown, cfg?: unknown) =>
            (t as any).transaction((tx: any) =>
              fn(
                new Proxy(tx, {
                  get(tt, pp) {
                    if (pp === "insert") {
                      return (table: unknown) => {
                        if (table === questions) throw new Error("boom");
                        return tt.insert(table);
                      };
                    }
                    const v = Reflect.get(tt, pp);
                    return typeof v === "function" ? v.bind(tt) : v;
                  },
                }),
              ),
            cfg);
        }
        const v = Reflect.get(t, p);
        return typeof v === "function" ? v.bind(t) : v;
      },
    }) as unknown as Db;
    const app = createApp({ db: failing, blobs: h.blobs, now: () => h.clock.now });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const b: any = makeBundle(c);
    b.exam.title = "PHẢI BỊ HOÀN TÁC";
    b.questions = b.questions.slice(0, 1);
    const res = await app.request("/api/v1/exams/import?replace=true", {
      method: "POST",
      headers: { cookie: teacher.cookie, "content-type": "application/json" },
      body: JSON.stringify(b),
    });
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await j(res)).toEqual({ error: "internal_error" });
    const [e] = await examRows(c);
    expect(e!.title).toBe(`Đề ${c}`);
    expect(await h.db.select().from(questions).where(eq(questions.examId, first.examId))).toHaveLength(3);
    expect(await h.db.select().from(questionGroups).where(eq(questionGroups.examId, first.examId))).toHaveLength(1);
    // và một import mới (không replace) bị lỗi giữa chừng cũng không để lại đề rỗng
    const c2 = code();
    const res2 = await app.request("/api/v1/exams/import", {
      method: "POST",
      headers: { cookie: teacher.cookie, "content-type": "application/json" },
      body: JSON.stringify(makeBundle(c2)),
    });
    expect(res2.status).toBe(500);
    expect(await examRows(c2)).toHaveLength(0);
  });

  it("two concurrent imports of the same code: one 201, one 409, one exam", async () => {
    const c = code();
    const [a, b] = await Promise.all([doImport(makeBundle(c)), doImport(makeBundle(c))]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await examRows(c)).toHaveLength(1);
  });
});
