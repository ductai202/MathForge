import { parseCsv, STORAGE_QUOTA_BYTES } from "@ttc/core";
import { like } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { readWakeSchedule, WAKE_KEY } from "../src/cron";
import type { Db } from "../src/db/client";
import { assets } from "../src/db/schema";
import { createWorker } from "../src/worker";
import { createHarness, deepKeys, guestCookie, makeBundle, type Harness } from "./harness";
import { j, minimalPdf } from "./helpers";

const MIN = 60_000;
const DAY = 86_400_000;
/** "Bây giờ" của phần chính: 01:00Z = 08:00 giờ Việt Nam, ngoài khung buổi tối 11–15 UTC của cron. */
const T0 = new Date("2026-12-16T01:00:00Z");
/** Bài giao cũ: 45 ngày trước T0, rơi vào khoảng [now − 60 ngày, now − 30 ngày) của delta30d. */
const C0 = new Date(T0.getTime() - 45 * DAY);
const OPENS = new Date(T0.getTime() + 3 * 3_600_000); // 04:00Z

/** Khoá bí mật của câu hỏi: không được có trong payload học sinh/khách trước khi công bố. */
const SECRET_KEYS = ["answer", "accept", "solution", "videoUrl"];
/** Payload tài liệu có `videoUrl` là link video của chính tài liệu (hợp lệ); thay vào đó cấm khoá R2/chủ sở hữu. */
const DOC_SECRET_KEYS = ["answer", "accept", "solution", "r2Key", "teacherId"];
const GUEST_PHONE_DIGITS = ["0987654321", "987654321"];

/** Ô của một sheet: "A1" -> { t: "s" | "n", v }. */
function cellsOf(xml: string): Map<string, { t: "s" | "n"; v: string }> {
  const out = new Map<string, { t: "s" | "n"; v: string }>();
  const unx = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?: t="inlineStr")?>(?:<is><t[^>]*>([\s\S]*?)<\/t><\/is>|<v>([^<]*)<\/v>)<\/c>/g)) {
    out.set(m[1]!, m[2] !== undefined ? { t: "s", v: unx(m[2]) } : { t: "n", v: m[3]! });
  }
  return out;
}
async function openXlsx(res: Response) {
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const wb = strFromU8(files["xl/workbook.xml"]!);
  const names = [...wb.matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]!);
  const sheets = names.map((_, i) => strFromU8(files[`xl/worksheets/sheet${i + 1}.xml`]!));
  return { names, sheets, cells: sheets.map(cellsOf) };
}
const s = (v: string) => ({ t: "s", v });
const n = (v: number) => ({ t: "n", v: String(v) });

/** Bundle của e2e: câu 1 nói về lôgarit, đáp án C; ba câu cùng chuyên đề "Hàm số" viết ba kiểu. */
function p4Bundle() {
  const b = makeBundle("e2e-p4");
  const q = b.questions as any[];
  q[0].content = [{ type: "text", text: "Đạo hàm của hàm số lôgarit" }];
  q[0].answer = "C";
  q[0].tags = ["Hàm số"];
  q[1].tags = [" hàm  số"];
  q[1].level = "TH";
  q[2].tags = ["can-kiem-tra", "Hàm số".normalize("NFD")];
  q[2].level = "VD";
  return b;
}

describe("P4 journey (end to end)", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    h.clock.now = new Date(C0);
  });

  it("stats -> export -> wake-up -> documents -> bank -> roster -> guests -> isolation", async () => {
    const { req } = h;
    const at = (d: Date | number) => (h.clock.now = new Date(d));
    /** Mọi body JSON gửi cho học sinh (quét khoá bí mật ở cuối). */
    const studentPayloads: unknown[] = [];
    const docPayloads: unknown[] = [];
    const guestPayloads: unknown[] = [];
    const keep = (bucket: unknown[]) => async (res: Response) => {
      const text = await res.clone().text();
      const body = text ? JSON.parse(text) : null;
      bucket.push(body);
      return body;
    };
    const st = keep(studentPayloads);
    const sd = keep(docPayloads);
    const gp = keep(guestPayloads);

    // ------------------------------------------------------------ 1. Đề, lớp, 3 học sinh (lúc C0)
    let A = await h.login({ username: "thay-long", password: "mat-khau-that-dai" });
    const imp = await req("POST", "/exams/import", { cookie: A.cookie, body: p4Bundle() });
    expect(imp.status).toBe(201);
    const { examId } = await j(imp);
    expect((await req("POST", `/exams/${examId}/publish?force=true`, { cookie: A.cookie })).status).toBe(200);
    const clsRes = await req("POST", "/classes", { cookie: A.cookie, body: { name: "Luyện thi HSA K25", code: "HSA-K25" } });
    expect(clsRes.status).toBe(201);
    const cls = await j(clsRes);

    const people = [
      { name: "Nguyễn Văn An", phone: "0911000001", pw: "an-mat-khau-moi" },
      { name: "Trần Thị Bình", phone: "0911000002", pw: "binh-mat-khau-moi" },
      { name: "Lê Hoàng Cường", phone: "0911000003", pw: "cuong-mat-khau-moi" },
    ];
    const S: { id: string; username: string; phone: string; pw: string; cookie: string }[] = [];
    for (const p of people) {
      const r = await req("POST", `/classes/${cls.id}/students`, { cookie: A.cookie, body: { name: p.name, phone: p.phone } });
      expect(r.status).toBe(201);
      const acc = await j(r);
      const tmp = await h.loginWith(acc.username, acc.tempPassword);
      expect((await req("POST", "/auth/change-password", { cookie: tmp, body: { newPassword: p.pw } })).status).toBe(204);
      S.push({ id: acc.userId, username: acc.username, phone: p.phone, pw: p.pw, cookie: await h.loginWith(p.phone, p.pw) });
    }
    const [S1, S2, S3] = S as [(typeof S)[0], (typeof S)[0], (typeof S)[0]];

    /** Học sinh bắt đầu, lưu đáp án, nộp lúc `submitAt`. Trả attemptId. */
    async function take(who: (typeof S)[0], aid: string, answers: { number: number; response: unknown; flagged?: boolean }[], submitAt: Date) {
      const start = await req("POST", `/me/assignments/${aid}/attempts`, { cookie: who.cookie });
      expect(start.status).toBe(201);
      const attemptId = (await st(start)).attemptId as string;
      await st(await req("GET", `/attempts/${attemptId}`, { cookie: who.cookie }));
      if (answers.length) {
        const sv = await req("PUT", `/attempts/${attemptId}/answers`, { cookie: who.cookie, body: { answers } });
        expect(sv.status).toBe(200);
        await st(sv);
      }
      const prev = h.clock.now;
      at(submitAt);
      const sub = await req("POST", `/attempts/${attemptId}/submit`, { cookie: who.cookie });
      expect(sub.status).toBe(200);
      await st(sub);
      at(prev);
      return attemptId;
    }

    // ------------------------------------------------------------ 2. Bài giao cũ (C0): S1 được 1/3, S2 được 2/3
    const old = await req("POST", "/assignments", {
      cookie: A.cookie,
      body: { examId, mode: "test", maxAttempts: 1, targets: { classIds: [cls.id], studentIds: [] } },
    });
    expect(old.status).toBe(201);
    const aOld = (await j(old)).id as string;
    // Lịch đánh thức chỉ giữ mốc trong tương lai: bài mở ngay thì không có mốc.
    expect(await readWakeSchedule(h.blobs)).toEqual([]);
    at(C0.getTime() + MIN);
    await take(S1, aOld, [{ number: 1, response: { choice: "B" } }, { number: 2, response: { tf: [true, false, true, false] } }], new Date(C0.getTime() + 10 * MIN));
    await take(
      S2,
      aOld,
      [
        { number: 1, response: { choice: "C" } },
        { number: 2, response: { tf: [false, true, false, true] } },
        { number: 3, response: { text: "-3" } },
      ],
      new Date(C0.getTime() + 12 * MIN),
    );
    const qsOld = await j(await req("GET", `/assignments/${aOld}/question-stats`, { cookie: A.cookie }));
    expect(qsOld.counted).toBe(2);
    expect(qsOld.questions.find((q: any) => q.number === 3)).toMatchObject({ correct: 1, blank: 1, pctCorrect: 50 });
    expect(qsOld.questions.find((q: any) => q.number === 2).statementsWrong).toEqual([1, 1, 1, 1]);

    // ------------------------------------------------------------ 3. 45 ngày sau (T0): phiên cũ đã hết hạn (30 ngày) -> đăng nhập lại
    at(T0);
    expect((await req("GET", "/auth/me", { cookie: A.cookie })).status).toBe(401);
    A = { ...A, cookie: await h.loginWith("thay-long", "mat-khau-that-dai") };
    for (const x of S) x.cookie = await h.loginWith(x.phone, x.pw);

    // Bài giao mới mở lúc T0 + 3 giờ, công bố đáp án sau hạn (hạn = mở + 1 ngày).
    const dueAt = new Date(OPENS.getTime() + DAY);
    const nw = await req("POST", "/assignments", {
      cookie: A.cookie,
      body: {
        examId,
        mode: "test",
        maxAttempts: 1,
        opensAt: OPENS.toISOString(),
        dueAt: dueAt.toISOString(),
        reveal: "after_due",
        targets: { classIds: [cls.id], studentIds: [] },
      },
    });
    expect(nw.status).toBe(201);
    const aNew = (await j(nw)).id as string;

    // ------------------------------------------------------------ 4. Lịch đánh thức ở R2 + cron chỉ ping trong cửa sổ
    expect((await readWakeSchedule(h.blobs)).map((d) => d.toISOString())).toEqual([OPENS.toISOString()]);
    const wakeRaw = await new Response((await h.blobs.get(WAKE_KEY))!.body).text();
    expect(JSON.parse(wakeRaw)).toEqual({ v: 1, updatedAt: T0.toISOString(), opensAt: [OPENS.toISOString()] });
    // DB giả: mỗi ping là một lần `execute("select 1")`.
    const fakeDb = { execute: vi.fn(async () => ({ rows: [] })) };
    const close = vi.fn(async () => {});
    const connect = vi.fn(() => ({ db: fakeDb as unknown as Db, close }));
    const worker = createWorker<{}>({ connect, store: () => h.blobs });
    const ctx = { waitUntil: () => {} };
    const tick = async (iso: string) => {
      const before = fakeDb.execute.mock.calls.length;
      await worker.scheduled({ scheduledTime: Date.parse(iso) }, {}, ctx);
      return fakeDb.execute.mock.calls.length - before;
    };
    expect(await tick("2026-12-16T03:49:59Z")).toBe(0); // trước opensAt − 10'
    expect(await tick("2026-12-16T03:50:00Z")).toBe(1);
    expect(await tick("2026-12-16T04:02:00Z")).toBe(1); // opensAt + 2'
    expect(await tick("2026-12-16T04:02:01Z")).toBe(0);
    expect(await tick("2026-12-16T09:00:00Z")).toBe(0);
    expect(connect).toHaveBeenCalledTimes(2); // ngoài cửa sổ không mở kết nối
    expect(close).toHaveBeenCalledTimes(2);
    // Buổi tối (12:00Z) luôn ping; cron tự ghi lại lịch bằng DB thật.
    const evening = createWorker<{}>({ connect: () => ({ db: h.db, close: async () => {} }), store: () => h.blobs });
    await evening.scheduled({ scheduledTime: Date.parse("2026-12-16T12:00:00Z") }, {}, ctx);
    expect(JSON.parse(await new Response((await h.blobs.get(WAKE_KEY))!.body).text()).updatedAt).toBe("2026-12-16T12:00:00.000Z");

    // ------------------------------------------------------------ 5. Ba học sinh làm bài mới lúc mở đề
    at(OPENS);
    const att1 = await take(
      S1,
      aNew,
      [
        { number: 1, response: { choice: "C" } },
        { number: 2, response: { tf: [true, false, true, false] }, flagged: true },
        { number: 3, response: { text: "-3" } },
      ],
      new Date(OPENS.getTime() + 20 * MIN),
    );
    await take(
      S2,
      aNew,
      [
        { number: 1, response: { choice: "B" } },
        { number: 2, response: { tf: [true, false, false, false] } }, // 3/4 ý -> 0,5 điểm
        { number: 3, response: { text: "3" } },
      ],
      new Date(OPENS.getTime() + 25 * MIN),
    );
    await take(
      S3,
      aNew,
      [
        { number: 1, response: { choice: "B" } },
        { number: 2, response: { tf: [true, true, false, null] } }, // 1/4 ý -> 0,1 điểm
        { number: 3, response: { text: "  3 " } }, // gộp với "3" khi thống kê
      ],
      new Date(OPENS.getTime() + 30 * MIN),
    );
    at(OPENS.getTime() + 40 * MIN);
    // Trước hạn: kết quả chưa công bố.
    const pend = await st(await req("GET", `/attempts/${att1}/result`, { cookie: S1.cookie }));
    expect(pend.reveal).toBe("pending");

    // ------------------------------------------------------------ 6. Thống kê từng câu
    const qs = await j(await req("GET", `/assignments/${aNew}/question-stats`, { cookie: A.cookie }));
    expect(qs.counted).toBe(3);
    expect(qs.mostMissed).toEqual([1, 2, 3]); // cùng 33% -> theo số câu
    const [q1, q2, q3] = [1, 2, 3].map((k) => qs.questions.find((q: any) => q.number === k));
    expect(q1).toMatchObject({
      type: "mcq",
      counted: 3,
      correct: 1,
      blank: 0,
      pctCorrect: 33,
      choices: { A: 0, B: 2, C: 1, D: 0 },
      commonWrong: { kind: "choice", letter: "B", count: 2, majority: true }, // 2·2 > 3 − 0 − 1
    });
    expect(q2).toMatchObject({
      correct: 1,
      blank: 0,
      pctCorrect: 33,
      statementsWrong: [0, 1, 2, 0], // ý c sai 2 lần; null không tính là sai
      commonWrong: { kind: "statement", index: 2, count: 2 },
    });
    expect(q3).toMatchObject({
      correct: 1,
      blank: 0,
      pctCorrect: 33,
      topWrongTexts: [{ text: "3", count: 2 }],
      commonWrong: { kind: "text", text: "3", count: 2 },
    });

    // ------------------------------------------------------------ 7. Xuất bảng điểm xlsx + csv
    const xr = await req("GET", `/assignments/${aNew}/export?format=xlsx`, { cookie: A.cookie });
    expect(xr.status).toBe(200);
    expect(xr.headers.get("content-disposition")).toBe(
      `attachment; filename="bang-diem-e2e-p4-20261216.xlsx"; filename*=UTF-8''bang-diem-e2e-p4-20261216.xlsx`,
    );
    expect(xr.headers.get("cache-control")).toBe("no-store");
    const x = await openXlsx(xr);
    expect(x.names).toEqual(["Bảng điểm", "Thống kê câu"]);
    for (const sh of x.sheets) expect(sh).not.toContain("<f>");
    const [sc, qsh] = x.cells as [ReturnType<typeof cellsOf>, ReturnType<typeof cellsOf>];
    // 3 dòng điểm (giảm dần): An 3 · Bình 0,5 · Cường 0,1; số là ô số, chữ tiếng Việt giữ nguyên.
    expect([sc.get("A2"), sc.get("B2"), sc.get("D2"), sc.get("E2"), sc.get("F2"), sc.get("G2"), sc.get("H2")]).toEqual([
      n(1), s("Nguyễn Văn An"), n(3), n(3), n(10), n(20), s("16/12/2026 11:20"),
    ]);
    expect([sc.get("B3"), sc.get("D3"), sc.get("F3"), sc.get("J3"), sc.get("K3"), sc.get("L3")]).toEqual([
      s("Trần Thị Bình"), n(0.5), n(1.7), n(0), n(0.5), n(0),
    ]);
    expect([sc.get("B4"), sc.get("D4"), sc.get("F4"), sc.get("K4")]).toEqual([s("Lê Hoàng Cường"), n(0.1), n(0.3), n(0.1)]);
    expect(sc.get("C2")).toEqual(s(S1.username));
    expect(sc.has("B5")).toBe(false);
    // Sheet 2: % đúng của câu 1 = 33, câu chữ "sai nhiều nhất".
    expect([qsh.get("A2"), qsh.get("B2"), qsh.get("C2"), qsh.get("D2"), qsh.get("E2"), qsh.get("H2"), qsh.get("I2")]).toEqual([
      n(1), s("Trắc nghiệm"), s("Hàm số"), s("NB"), n(3), n(33), s("đa số chọn B"),
    ]);
    expect([qsh.get("H3"), qsh.get("I3"), qsh.get("I4")]).toEqual([n(33), s("ý c sai nhiều"), s("nhiều em ghi 3")]);
    const cr = await req("GET", `/assignments/${aNew}/export?format=csv`, { cookie: A.cookie });
    expect(cr.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    const csvBytes = new Uint8Array(await cr.arrayBuffer());
    expect([...csvBytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder().decode(csvBytes); // TextDecoder bỏ BOM
    expect(csvText).toContain("\r\n");
    const csv = parseCsv(csvText);
    expect(csv[1]!.slice(0, 4)).toEqual(["1", "Nguyễn Văn An", S1.username, "3"]);
    expect(csv[2]![3]).toBe("0.5");

    // Danh sách lớp xlsx: SĐT là chuỗi giữ số 0.
    const rx = await openXlsx(await req("GET", `/classes/${cls.id}/export?format=xlsx`, { cookie: A.cookie }));
    expect(rx.names).toEqual(["Danh sách lớp"]);
    const rowOf = (cells: Map<string, { t: string; v: string }>, name: string) =>
      [...cells].find(([k, v]) => k.startsWith("A") && v.v === name)![0].slice(1);
    const rBinh = rowOf(rx.cells[0]!, "Trần Thị Bình");
    expect(rx.cells[0]!.get(`C${rBinh}`)).toEqual(s("0911 000 002"));
    expect(rx.cells[0]!.get(`G${rBinh}`)).toEqual(n(2)); // 2 bài đã nộp

    // ------------------------------------------------------------ 8. Thống kê học sinh
    const me1 = await st(await req("GET", "/me/stats", { cookie: S1.cookie }));
    // S1: bài cũ 1/3 (3,33/10), bài mới 3/3 (10/10).
    expect(me1).toMatchObject({ doneCount: 2, avg10: 6.7, delta30d: 6.7, flaggedCount: 1 });
    expect(me1.recentTests.map((t: any) => [t.examTitle, t.score10])).toEqual([["Đề e2e-p4", 3.3], ["Đề e2e-p4", 10]]);
    // Ba cách viết "Hàm số" gộp thành một chuyên đề; can-kiem-tra không phải chuyên đề. 6 lượt câu, đúng 4.
    expect(me1.topics).toEqual([{ key: "hàm số", tag: "Hàm số", correct: 4, total: 6, pct: 67 }]);
    expect(me1.weakTopics).toEqual(me1.topics);
    const me3 = await st(await req("GET", "/me/stats", { cookie: S3.cookie }));
    expect(me3).toMatchObject({ doneCount: 1, avg10: 0.3, delta30d: null, flaggedCount: 0 });
    expect(me3.topics).toEqual([{ key: "hàm số", tag: "Hàm số", correct: 0, total: 3, pct: 0 }]);
    expect(me3.weakTopics).toEqual([]); // total < 5
    // Giáo viên xem S2: bài cũ 2/3 (6,67), bài mới 0,5/3 (1,67) -> TB 4,2; delta 1,7 − 6,7 = −5.
    const t2 = await j(await req("GET", `/students/${S2.id}/stats`, { cookie: A.cookie }));
    expect(t2).toMatchObject({ doneCount: 2, avg10: 4.2, delta30d: -5, flaggedCount: 0 });
    expect(t2.topics).toEqual([{ key: "hàm số", tag: "Hàm số", correct: 2, total: 6, pct: 33 }]);
    expect(t2.student).toMatchObject({ name: "Trần Thị Bình", phone: "0911000002", classNames: ["Luyện thi HSA K25"] });
    expect(t2.history).toHaveLength(2);
    // Học sinh khác không gọi được route giáo viên.
    expect((await req("GET", `/students/${S2.id}/stats`, { cookie: S1.cookie })).status).toBe(403);

    // ------------------------------------------------------------ 9. Tài liệu: lớp, mọi học sinh, công khai
    at(OPENS.getTime() + 60 * MIN);
    // Giáo viên B có lớp riêng với học sinh "ngoài"; em này xin vào lớp của A nhưng chưa được duyệt.
    const B = await h.login({ username: "thay-khac", password: "mat-khau-khac-dai" });
    const clsB = await j(await req("POST", "/classes", { cookie: B.cookie, body: { name: "Lớp thầy khác", code: "KHAC-1" } }));
    const outAcc = await j(await req("POST", `/classes/${clsB.id}/students`, { cookie: B.cookie, body: { name: "Học sinh Ngoài", phone: "0922000009" } }));
    const outTmp = await h.loginWith(outAcc.username, outAcc.tempPassword);
    await req("POST", "/auth/change-password", { cookie: outTmp, body: { newPassword: "ngoai-mat-khau" } });
    const OUT = await h.loginWith("0922000009", "ngoai-mat-khau");
    const join = await req("POST", "/me/classes/join", { cookie: OUT, body: { code: "hsa-k25" } });
    expect(await j(join)).toEqual({ status: "pending" });

    const upload = (bytes: Uint8Array, q: Record<string, string>, cookie = A.cookie) =>
      req("POST", `/documents/pdf?${new URLSearchParams(q)}`, {
        cookie,
        raw: bytes as BodyInit,
        type: "application/pdf",
        headers: { "content-length": String(bytes.length) },
      });
    const big = minimalPdf(3 * 1024 * 1024 + 123, 7); // ~3 MB, bắt đầu bằng %PDF-
    const upC = await upload(big, { title: "Tổng hợp công thức mũ – logarit", category: "Sách tóm tắt", visibility: "class", classId: cls.id, pageCount: "12" });
    expect(upC.status).toBe(201);
    const dClass = await j(upC);
    expect(dClass).toMatchObject({ kind: "pdf", bytes: big.length, pageCount: 12, visibility: "class", classes: [{ id: cls.id, name: "Luyện thi HSA K25" }], downloads: 0 });
    const pub = minimalPdf(2048, 8);
    const dPublic = await j(await upload(pub, { title: "Đề minh hoạ HSA", category: "Đề thi", visibility: "public" }));
    const stu = minimalPdf(4096, 9);
    const dStudents = await j(await upload(stu, { title: "Lý thuyết lôgarit", category: "Sách lý thuyết", visibility: "students" }));
    const vid = await req("POST", "/documents/video", {
      cookie: A.cookie,
      body: { title: "Bài giảng: Thể tích khối chóp", category: "Sách lý thuyết", visibility: "public", videoUrl: "https://youtu.be/demo", videoMinutes: 32 },
    });
    expect(vid.status).toBe(201);
    // Từ chối: PNG đổi tên .pdf và sai Content-Type; không để lại blob.
    const blobsBefore = [...h.blobs.keys()].sort();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const notPdf = await upload(png, { title: "x", category: "Chuyên đề ôn", visibility: "public" });
    expect([notPdf.status, await j(notPdf)]).toEqual([415, { error: "not_pdf" }]);
    expect((await req("POST", `/documents/pdf?${new URLSearchParams({ title: "x", category: "Chuyên đề ôn", visibility: "public" })}`, { cookie: A.cookie, raw: pub as BodyInit, type: "image/png", headers: { "content-length": String(pub.length) } })).status).toBe(415);
    expect([...h.blobs.keys()].sort()).toEqual(blobsBefore);

    // Học sinh trong lớp: thấy 4 tài liệu, tải đúng từng byte.
    const list1 = await sd(await req("GET", "/me/documents", { cookie: S1.cookie }));
    expect(list1.map((d: any) => d.title).sort()).toEqual(
      ["Bài giảng: Thể tích khối chóp", "Lý thuyết lôgarit", "Tổng hợp công thức mũ – logarit", "Đề minh hoạ HSA"].sort(),
    );
    expect(list1.find((d: any) => d.id === dClass.id)).toMatchObject({ audience: "Lớp Luyện thi HSA K25", fileUrl: `/api/v1/documents/${dClass.id}/file` });
    const got = await req("GET", `/documents/${dClass.id}/file`, { cookie: S1.cookie });
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("application/pdf");
    expect(got.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(big))).toBe(true);
    // Học sinh chỉ đang chờ duyệt: chỉ thấy tài liệu công khai.
    const listOut = await sd(await req("GET", "/me/documents", { cookie: OUT }));
    expect(listOut.map((d: any) => d.title).sort()).toEqual(["Bài giảng: Thể tích khối chóp", "Đề minh hoạ HSA"].sort());

    // Ma trận quyền tải về (404, không 403).
    const gLinkRes = await req("POST", "/guest-links", {
      cookie: A.cookie,
      // `force`: đề này đang có bài kiểm tra (exam_answers_exposed), journey cố ý dựng cả hai kênh.
      body: { examId, name: "Thi thử tháng 12", kind: "public", showAnswers: false, force: true, expiresAt: new Date(OPENS.getTime() + 7 * DAY).toISOString() },
    });
    expect(gLinkRes.status).toBe(201);
    const gLink = await j(gLinkRes);
    const gStart = await req("POST", `/public/k/${gLink.code}/start`, {
      headers: { "cf-connecting-ip": "203.0.113.7" },
      body: { name: "Khách Một", phone: "0987 654 321", grade: "12", school: "THPT Demo", src: "fb" },
    });
    expect(gStart.status).toBe(201);
    const gAtt = (await gp(gStart)).attemptId as string;
    const GUEST = guestCookie(gStart);
    const who: Record<string, string | undefined> = { S1: S1.cookie, S3: S3.cookie, OUT, B: B.cookie, A: A.cookie, anon: undefined, guest: GUEST };
    const matrix: Record<string, number[]> = {};
    for (const [k, cookie] of Object.entries(who)) {
      matrix[k] = [];
      for (const d of [dClass, dStudents, dPublic]) matrix[k]!.push((await req("GET", `/documents/${d.id}/file`, { cookie })).status);
    }
    expect(matrix).toEqual({
      S1: [200, 200, 200],
      S3: [200, 200, 200],
      OUT: [404, 404, 200],
      B: [404, 404, 200],
      A: [200, 200, 200],
      anon: [404, 404, 200],
      guest: [404, 404, 200],
    });

    // Giáo viên: sửa nhóm, xoá tài liệu "mọi học sinh" (blob bị xoá), đếm lượt tải không tính chủ.
    const pat = await req("PATCH", `/documents/${dPublic.id}`, { cookie: A.cookie, body: { category: "Chuyên đề ôn" } });
    expect((await j(pat)).category).toBe("Chuyên đề ôn");
    const keysBeforeDel = h.blobs.size();
    expect((await req("DELETE", `/documents/${dStudents.id}`, { cookie: A.cookie })).status).toBe(204);
    expect(h.blobs.size()).toBe(keysBeforeDel - 1);
    expect((await req("GET", `/documents/${dStudents.id}/file`, { cookie: S1.cookie })).status).toBe(404);
    const tl = await j(await req("GET", "/documents", { cookie: A.cookie }));
    expect(tl.items).toHaveLength(3);
    expect(tl.usedBytes).toBe(big.length + pub.length);
    expect(tl.items.find((d: any) => d.id === dClass.id).downloads).toBe(3); // S1 (2 lần) + S3; A không tính
    expect(tl.items.find((d: any) => d.id === dPublic.id).downloads).toBe(6); // S1, S3, OUT, B, anon, guest

    // Hạn mức: documents + assets không vượt 95% của 10 GiB.
    const limit = Math.floor((STORAGE_QUOTA_BYTES * 95) / 100);
    let rest = limit - tl.usedBytes - 100;
    const fill: number[] = [];
    while (rest > 0) {
      fill.push(Math.min(rest, 2e9));
      rest -= fill.at(-1)!;
    }
    await h.db.insert(assets).values(fill.map((bytes, i) => ({ sha256: `quota-${i}`, r2Key: `assets/quota-${i}`, mime: "image/png", bytes, createdBy: A.id })));
    const full = await upload(minimalPdf(101), { title: "Quá hạn mức", category: "Chuyên đề ôn", visibility: "public" });
    expect([full.status, await j(full)]).toEqual([507, { error: "storage_full" }]);
    expect(h.blobs.size()).toBe(keysBeforeDel - 1);
    expect((await upload(minimalPdf(100), { title: "Vừa khít", category: "Chuyên đề ôn", visibility: "public" })).status).toBe(201);
    await h.db.delete(assets).where(like(assets.sha256, "quota-%"));

    // ------------------------------------------------------------ 10. Khách làm bài: không tính vào thống kê
    await gp(await req("GET", `/public/k/${gLink.code}/attempt`, { cookie: GUEST, headers: { "cf-connecting-ip": "203.0.113.7" } }));
    await gp(
      await req("PUT", `/public/k/${gLink.code}/answers`, {
        cookie: GUEST,
        headers: { "cf-connecting-ip": "203.0.113.7" },
        body: { answers: [{ number: 1, response: { choice: "C" } }] },
      }),
    );
    const gSub = await req("POST", `/public/k/${gLink.code}/submit`, { cookie: GUEST, headers: { "cf-connecting-ip": "203.0.113.7" } });
    expect(gSub.status).toBe(200);
    expect(await gp(gSub)).toMatchObject({ score: 1 });
    await gp(await req("GET", `/public/k/${gLink.code}/result`, { cookie: GUEST, headers: { "cf-connecting-ip": "203.0.113.7" } }));
    expect((await j(await req("GET", `/assignments/${aNew}/question-stats`, { cookie: A.cookie }))).counted).toBe(3);
    // Xuất danh sách khách: SĐT là chuỗi.
    const gx = await req("GET", "/teacher/guests/export?format=xlsx", { cookie: A.cookie });
    expect(gx.headers.get("content-disposition")).toContain('filename="khach-20261216.xlsx"');
    const gxl = await openXlsx(gx);
    expect(gxl.names).toEqual(["Danh sách khách"]);
    const g = gxl.cells[0]!;
    expect([g.get("A2"), g.get("B2"), g.get("E2"), g.get("F2"), g.get("G2"), g.get("H2"), g.get("J2")]).toEqual([
      s("Khách Một"), s("0987 654 321"), s("Thi thử tháng 12"), s("fb"), n(1), n(3), s("Chưa liên hệ"),
    ]);
    expect(g.has("A3")).toBe(false);
    const gcsv = parseCsv(new TextDecoder().decode(await (await req("GET", "/teacher/guests/export?format=csv", { cookie: A.cookie })).arrayBuffer()));
    expect(gcsv[1]!.slice(0, 2)).toEqual(["Khách Một", "0987 654 321"]);
    expect(gAtt).toBeTruthy();

    // ------------------------------------------------------------ 11. Ngân hàng: tìm, lọc, ghép đề nháp, xuất bản
    const found = await j(await req("GET", "/bank/questions?q=logarit", { cookie: A.cookie }));
    expect(found.total).toBe(1);
    // Câu 1 trên bài giao của A: cũ (S1 sai, S2 đúng) + mới (1/3) = 2/5 = 40%; bài của khách không tính.
    expect(found.items[0]).toMatchObject({ examId, number: 1, counted: 5, pctCorrect: 40, tags: ["Hàm số"], flagged: false });
    expect(deepKeys(found).has("answer")).toBe(false);
    const facets = await j(await req("GET", "/bank/facets", { cookie: A.cookie }));
    expect(facets).toMatchObject({ totalQuestions: 3, totalExams: 1 });
    // Import chuẩn hoá NFC nên dạng NFD của câu 3 thành "Hàm số"; " hàm  số" vẫn là biến thể riêng.
    expect(facets.tags).toEqual([{ key: "hàm số", label: "Hàm số", count: 3, variants: ["Hàm số", " hàm  số"] }]);
    expect(facets.levels).toEqual([{ level: "NB", count: 1 }, { level: "TH", count: 1 }, { level: "VD", count: 1 }]);
    const byTag = await j(await req("GET", `/bank/questions?${new URLSearchParams({ tags: facets.tags[0].variants.join(","), levels: "NB,TH" })}`, { cookie: A.cookie }));
    expect(byTag.items.map((q: any) => q.number)).toEqual([1, 2]);
    const comp = await req("POST", "/bank/compose", { cookie: A.cookie, body: { title: "Đề ghép lôgarit", questionIds: byTag.items.map((q: any) => q.id) } });
    expect(comp.status).toBe(201);
    const composed = await j(comp);
    expect(composed.questionCount).toBe(2);
    const draft = await j(await req("GET", `/exams/${composed.examId}`, { cookie: A.cookie }));
    expect(draft.exam).toMatchObject({ status: "draft", title: "Đề ghép lôgarit" });
    expect(draft.questions.map((q: any) => [q.number, q.type, q.answer])).toEqual([[1, "mcq", "C"], [2, "true_false", [true, false, true, false]]]);
    expect((await req("POST", `/exams/${composed.examId}/publish`, { cookie: A.cookie })).status).toBe(200);
    const after = await j(await req("GET", "/bank/questions?q=logarit", { cookie: A.cookie }));
    expect(after.total).toBe(2);
    expect(after.items.map((q: any) => [q.examId, q.pctCorrect])).toEqual([[composed.examId, null], [examId, 40]]);

    // ------------------------------------------------------------ 12. Nhập danh sách: kiểm tra rồi tạo từng em qua route thật
    // Một học sinh chỉ thuộc lớp của B (SĐT đã có tài khoản, không liên quan lớp A).
    expect((await req("POST", `/classes/${clsB.id}/students`, { cookie: B.cookie, body: { name: "Học sinh B2", phone: "0922000010" } })).status).toBe(201);
    const check = await req("POST", `/classes/${cls.id}/students/import-check`, {
      cookie: A.cookie,
      body: {
        rows: [
          { name: "Phạm Minh Đức", phone: "0911 000 004", school: "THPT Demo", grade: "12" },
          { name: "Nguyễn Văn An", phone: "+84 911 000 001" },
          { name: "Học sinh Ngoài", phone: "0922000009" }, // đang chờ duyệt: coi là đã trong lớp
          { name: "Học sinh B2", phone: "0922 000 010" },
          { name: "  ", phone: "0911000006" },
          { name: "Đức lặp", phone: "0911000004" },
          { name: "Võ Thị Em" },
        ],
      },
    });
    expect(check.status).toBe(200);
    const rows = await j(check);
    expect(rows.map((r: any) => [r.status, r.error ?? null])).toEqual([
      ["ok", null],
      ["already_member", null],
      ["already_member", null],
      ["error", "phone_exists"],
      ["error", "missing_name"],
      ["error", "duplicate_in_file"],
      ["ok", null],
    ]);
    expect(rows[1].username).toBe(S1.username);
    expect(rows[2].username).toBe(outAcc.username);
    expect(rows[5].dupOf).toBe(0);
    const created: { username: string; tempPassword: string }[] = [];
    for (const body of [{ name: "Phạm Minh Đức", phone: "0911 000 004", school: "THPT Demo", grade: "12" }, { name: "Võ Thị Em" }]) {
      const r = await req("POST", `/classes/${cls.id}/students`, { cookie: A.cookie, body });
      expect(r.status).toBe(201);
      created.push(await j(r));
    }
    const newcomer = await h.loginWith(created[1]!.username, created[1]!.tempPassword);
    expect((await j(await req("GET", "/auth/me", { cookie: newcomer }))).user).toMatchObject({ mustChangePassword: true, displayName: "Võ Thị Em" });
    const recheck = await j(await req("POST", `/classes/${cls.id}/students/import-check`, { cookie: A.cookie, body: { rows: [{ name: "Phạm Minh Đức", phone: "0911000004" }] } }));
    expect(recheck[0]).toMatchObject({ status: "already_member", username: created[0]!.username });
    const tooMany = await req("POST", `/classes/${cls.id}/students/import-check`, { cookie: A.cookie, body: { rows: Array.from({ length: 301 }, (_, i) => ({ name: `HS ${i}` })) } });
    expect([tooMany.status, await j(tooMany)]).toEqual([400, { error: "too_many_rows" }]);

    // ------------------------------------------------------------ 13. Cách ly: giáo viên B không thấy gì của A (trừ ngân hàng dùng chung)
    const notFound = async (method: string, path: string, body?: unknown) => {
      const r = await req(method, path, { cookie: B.cookie, body });
      expect([path, r.status]).toEqual([path, 404]);
    };
    await notFound("GET", `/assignments/${aNew}/question-stats`);
    await notFound("GET", `/assignments/${aNew}/export?format=xlsx`);
    await notFound("GET", `/assignments/${aNew}/scores`);
    await notFound("GET", `/classes/${cls.id}/export?format=xlsx`);
    await notFound("POST", `/classes/${cls.id}/students/import-check`, { rows: [{ name: "x" }] });
    await notFound("GET", `/students/${S1.id}/stats`);
    await notFound("PATCH", `/documents/${dClass.id}`, { category: "Chuyên đề ôn" });
    await notFound("DELETE", `/documents/${dClass.id}`);
    expect((await j(await req("GET", "/documents", { cookie: B.cookie }))).items).toEqual([]);
    expect(await j(await req("GET", "/assignments", { cookie: B.cookie }))).toEqual([]);
    const bGuests = await openXlsx(await req("GET", "/teacher/guests/export?format=xlsx", { cookie: B.cookie }));
    expect(bGuests.cells[0]!.has("A2")).toBe(false);
    // Ngân hàng là kho chung, nhưng % làm đúng chỉ tính bài giao của chính B (không có).
    const bBank = await j(await req("GET", "/bank/questions?q=logarit", { cookie: B.cookie }));
    expect(bBank.items.map((q: any) => [q.counted, q.pctCorrect])).toEqual([[0, null], [0, null]]);

    // ------------------------------------------------------------ 14. Không payload học sinh/khách nào lộ đáp án
    expect(studentPayloads.length).toBeGreaterThanOrEqual(20);
    for (const p of studentPayloads) {
      const keys = deepKeys(p);
      for (const k of SECRET_KEYS) expect(keys.has(k), `payload học sinh chứa khoá ${k}: ${JSON.stringify(p).slice(0, 200)}`).toBe(false);
    }
    expect(docPayloads.length).toBeGreaterThan(0);
    for (const p of docPayloads) {
      const keys = deepKeys(p);
      for (const k of DOC_SECRET_KEYS) expect(keys.has(k), `payload tài liệu chứa khoá ${k}`).toBe(false);
      expect(JSON.stringify(p)).not.toMatch(/documents\/[0-9a-f-]{36}\.pdf/); // khoá R2
    }
    expect(guestPayloads.length).toBeGreaterThanOrEqual(5);
    for (const p of guestPayloads) {
      const keys = deepKeys(p);
      for (const k of [...SECRET_KEYS, "phone"]) expect(keys.has(k), `payload khách chứa khoá ${k}`).toBe(false);
      for (const d of GUEST_PHONE_DIGITS) expect(JSON.stringify(p) ?? "").not.toContain(d);
    }
  });
});
