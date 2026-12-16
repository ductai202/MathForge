import { validateBundle } from "@ttc/core";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { exams, questions } from "../src/db/schema";
import { createHarness, fakePng, makeBundle, type Harness } from "./harness";
import { j } from "./helpers";

/** Hành trình trọn vẹn của thầy giáo, đi qua app thật bằng app.request (PGlite + memoryStore). */
describe("teacher journey (end to end)", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });

  it("login -> API key -> upload -> import -> review -> fix -> publish -> unpublish -> replace -> delete", async () => {
    const { req } = h;

    // 1. giáo viên đăng nhập bằng mật khẩu
    const teacher = await h.login({ username: "thay-long", password: "mat-khau-that-dai" });
    const me = await req("GET", "/auth/me", { cookie: teacher.cookie });
    expect((await j(me)).user).toMatchObject({ username: "thay-long", role: "teacher" });

    // 2. tạo khoá API (chỉ hiện đúng một lần)
    const created = await req("POST", "/api-keys", { cookie: teacher.cookie, body: { name: "máy của thầy" } });
    expect(created.status).toBe(201);
    const { key, id: keyId } = await j(created);
    expect(key).toMatch(/^ttc_/);
    const listedKeys = await j(await req("GET", "/api-keys", { cookie: teacher.cookie }));
    expect(JSON.stringify(listedKeys)).not.toContain(key);
    expect(listedKeys.items[0].lastUsedAt).toBeNull();

    // 3. dùng khoá API tải ảnh lên
    const png = fakePng(4242);
    h.clock.now = new Date("2026-12-16T11:00:00Z");
    const up = await h.upload({ key }, png);
    expect(up.res.status).toBe(201);
    const imageId = up.body.id as string;
    const keysAfterUse = await j(await req("GET", "/api-keys", { cookie: teacher.cookie }));
    expect(keysAfterUse.items[0].lastUsedAt).toBe("2026-12-16T11:00:00.000Z");

    // 4. nhập bundle (nhóm + ảnh) bằng khoá API
    h.clock.now = new Date("2026-12-16T11:05:00Z");
    const bundle: any = makeBundle("hsa-de-01", imageId);
    const imp = await req("POST", "/exams/import", { key, body: bundle });
    expect(imp.status).toBe(201);
    const { examId, status, questionCount } = await j(imp);
    expect({ status, questionCount }).toEqual({ status: "draft", questionCount: 3 });

    // nhập lần nữa mà không replace -> 409, không tạo bản trùng
    const dup = await req("POST", "/exams/import", { key, body: bundle });
    expect(dup.status).toBe(409);
    expect(await j(dup)).toEqual({ error: "code_exists", examId });

    // 5. danh sách: đề nháp, nguồn api, câu 3 đang bị gắn cờ
    const list = await j(await req("GET", "/exams", { cookie: teacher.cookie }));
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ id: examId, code: "hsa-de-01", status: "draft", source: "api", questionCount: 3, flaggedCount: 1, publishedAt: null });

    // 6. chi tiết: cùng hình dạng bundle, đủ để web dùng chung renderer
    const detailRes = await req("GET", `/exams/${examId}`, { cookie: teacher.cookie });
    const detail = await j(detailRes);
    const revalidated = validateBundle({ format: "ttc-exam/v1", ...detail });
    expect(revalidated.ok).toBe(true);
    expect(detail.groups).toEqual(bundle.groups);
    detail.questions.forEach((q: any, i: number) => expect(q).toMatchObject(bundle.questions[i]));
    expect(detail.exam).toMatchObject({ code: "hsa-de-01", title: bundle.exam.title, durationMinutes: 90, status: "draft" });

    // ảnh được phục vụ công khai (không cần đăng nhập), nội dung đúng từng byte
    const img = await req("GET", `/assets/${imageId}`);
    expect(img.status).toBe(200);
    expect(img.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(png);

    // 7. chưa xuất bản được vì còn câu bị gắn cờ
    const blocked = await req("POST", `/exams/${examId}/publish`, { cookie: teacher.cookie });
    expect(blocked.status).toBe(409);
    expect(await j(blocked)).toEqual({ error: "has_flagged_questions", count: 1 });

    // đáp án sai bị từ chối; sửa đúng và bỏ cờ
    expect((await req("PATCH", `/exams/${examId}/questions/1`, { cookie: teacher.cookie, body: { answer: "E" } })).status).toBe(400);
    const fixed = await req("PATCH", `/exams/${examId}/questions/3`, { cookie: teacher.cookie, body: { answer: "-5", tags: [] } });
    expect(fixed.status).toBe(200);
    expect((await j(fixed)).question).toMatchObject({ number: 3, answer: "-5", tags: [] });
    expect((await j(await req("GET", "/exams", { cookie: teacher.cookie }))).items[0].flaggedCount).toBe(0);

    // 8. xuất bản
    h.clock.now = new Date("2026-12-16T12:00:00Z");
    const pub = await req("POST", `/exams/${examId}/publish`, { cookie: teacher.cookie });
    expect(pub.status).toBe(200);
    expect(await j(pub)).toEqual({ status: "published" });
    const afterPub = (await j(await req("GET", "/exams?status=published", { cookie: teacher.cookie }))).items;
    expect(afterPub).toHaveLength(1);
    expect(afterPub[0].publishedAt).toBe("2026-12-16T12:00:00.000Z");

    // sửa đáp án sau khi xuất bản vẫn được
    expect((await req("PATCH", `/exams/${examId}/questions/1`, { cookie: teacher.cookie, body: { answer: "C" } })).status).toBe(200);

    // đề đã xuất bản: không xoá được, không replace được
    const del409 = await req("DELETE", `/exams/${examId}`, { cookie: teacher.cookie });
    expect(del409.status).toBe(409);
    expect(await j(del409)).toEqual({ error: "not_draft" });
    const rep409 = await req("POST", "/exams/import?replace=true", { key, body: makeBundle("hsa-de-01", imageId) });
    expect(rep409.status).toBe(409);

    // 9. rút về nháp
    const unpub = await req("POST", `/exams/${examId}/unpublish`, { cookie: teacher.cookie });
    expect(await j(unpub)).toEqual({ status: "draft" });
    expect((await j(await req("GET", `/exams/${examId}`, { cookie: teacher.cookie }))).exam.publishedAt).toBeNull();

    // 10. nhập lại đề nháp với ?replace=true (X-TTC-Source: cli) -> cùng examId, nội dung mới
    const v2: any = makeBundle("hsa-de-01", imageId);
    v2.exam.title = "Đề HSA số 01 (bản sửa)";
    v2.groups = [];
    v2.questions = [
      { number: 1, type: "short_answer", content: [{ type: "text", text: "Tính $2+2$" }], answer: "4" },
      { number: 2, type: "short_answer", content: [{ type: "text", text: "Tính $3+3$" }], answer: "6" },
    ];
    const rep = await req("POST", "/exams/import?replace=true", { key, headers: { "x-ttc-source": "cli" }, body: v2 });
    expect(rep.status).toBe(201);
    expect(await j(rep)).toEqual({ examId, status: "draft", questionCount: 2 });
    const afterReplace = await j(await req("GET", `/exams/${examId}`, { cookie: teacher.cookie }));
    expect(afterReplace.exam).toMatchObject({ title: "Đề HSA số 01 (bản sửa)", source: "cli", status: "draft" });
    expect(afterReplace.questions.map((q: any) => q.answer)).toEqual(["4", "6"]);
    expect(afterReplace.groups).toEqual([]);
    expect((await j(await req("GET", "/exams", { cookie: teacher.cookie }))).items).toHaveLength(1);

    // 11. xoá đề nháp -> 204, dữ liệu con biến mất
    expect((await req("DELETE", `/exams/${examId}`, { cookie: teacher.cookie })).status).toBe(204);
    expect((await j(await req("GET", "/exams", { cookie: teacher.cookie }))).items).toEqual([]);
    expect(await h.db.select().from(questions).where(eq(questions.examId, examId))).toHaveLength(0);
    expect(await h.db.select().from(exams).where(eq(exams.id, examId))).toHaveLength(0);

    // 12. đăng xuất: phiên chết, khoá API vẫn dùng được cho đến khi bị thu hồi
    expect((await req("POST", "/auth/logout", { cookie: teacher.cookie })).status).toBe(204);
    expect((await req("GET", "/auth/me", { cookie: teacher.cookie })).status).toBe(401);
    expect((await req("GET", "/exams", { cookie: teacher.cookie })).status).toBe(401);
    expect((await req("POST", "/exams/import", { key, body: makeBundle("sau-logout", imageId) })).status).toBe(201);

  });

  it("revoking the API key cuts off uploads and imports", async () => {
    const { req } = h;
    const teacher = await h.login();
    const key = await h.makeKey(teacher.cookie);
    expect((await h.upload({ key }, fakePng(9001))).res.status).toBe(201);
    const items = (await j(await req("GET", "/api-keys", { cookie: teacher.cookie }))).items as any[];
    const id = items.find((i) => key.startsWith(i.prefix)).id;
    expect((await req("DELETE", `/api-keys/${id}`, { cookie: teacher.cookie })).status).toBe(204);
    expect((await h.upload({ key }, fakePng(9002))).res.status).toBe(401);
    expect((await req("POST", "/exams/import", { key, body: makeBundle("revoked-key") })).status).toBe(401);
  });
});
