import { beforeAll, describe, expect, it } from "vitest";
import { createHarness, deepKeys, makeBundle, type Harness } from "./harness";
import { j } from "./helpers";

const T0 = new Date("2026-12-16T10:00:00Z");
const MIN = 60_000;
const FORBIDDEN = ["answer", "accept", "solution", "videoUrl"];
const noAnswerKeys = (v: unknown) => {
  const keys = deepKeys(v);
  for (const k of FORBIDDEN) expect(keys.has(k), `payload chứa khoá ${k}`).toBe(false);
};

/** Hành trình P2 trọn vẹn: lớp, học sinh, giao đề, làm bài, tự chốt, công bố đáp án, chấm lại, tổng quan. */
describe("P2 journey (end to end)", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
    h.clock.now = new Date(T0);
  });

  it("class -> students -> assign -> take -> auto-finalize -> reveal -> regrade -> overview", async () => {
    const { req } = h;
    const at = (ms: number) => (h.clock.now = new Date(T0.getTime() + ms));

    // 1. Giáo viên import + publish đề, tạo lớp, cấp tài khoản học sinh A.
    const T = await h.login({ username: "thay-long", password: "mat-khau-that-dai" });
    const imp = await req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle("e2e-p2") });
    expect(imp.status).toBe(201);
    const { examId } = await j(imp);
    expect((await req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie })).status).toBe(200);

    const clsRes = await req("POST", "/classes", { cookie: T.cookie, body: { name: "Luyện thi HSA K25", code: " hsa-k25 " } });
    expect(clsRes.status).toBe(201);
    const cls = await j(clsRes);
    expect(cls).toMatchObject({ code: "HSA-K25", selfRegister: true, studentCount: 0 });

    const aRes = await req("POST", `/classes/${cls.id}/students`, { cookie: T.cookie, body: { name: "Học sinh A", phone: "0900 000 011" } });
    expect(aRes.status).toBe(201);
    const A = await j(aRes);
    expect(A.username).toMatch(/^TTC-\d{4}$/);
    expect(A.tempPassword).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/);

    // 2. Học sinh B tự đăng ký bằng mã lớp, chờ duyệt, được giáo viên duyệt.
    const pub = await req("GET", "/public/classes/hsa-k25");
    expect(await j(pub)).toEqual({ name: "Luyện thi HSA K25", teacherName: expect.any(String) });
    const reg = await req("POST", "/auth/register", {
      body: { name: "Học sinh B", phone: "+84 900 000 022", password: "b-mat-khau-dai", classCode: "hsa-k25" },
    });
    expect(reg.status).toBe(201);
    const blocked = await req("POST", "/auth/login", { body: { username: "0900000022", password: "b-mat-khau-dai" } });
    expect(blocked.status).toBe(403);
    expect(await j(blocked)).toEqual({ error: "pending_approval" });
    const detail = await j(await req("GET", `/classes/${cls.id}`, { cookie: T.cookie }));
    expect(detail.pending).toHaveLength(1);
    const bId = detail.pending[0].userId as string;
    expect((await req("POST", `/classes/${cls.id}/members/${bId}/approve`, { cookie: T.cookie })).status).toBe(204);
    const B = await h.loginWith("0900000022", "b-mat-khau-dai");

    // 3. A đăng nhập (bằng mã học sinh), bị buộc đổi mật khẩu, đổi xong.
    let Acookie = await h.loginWith(A.username, A.tempPassword);
    expect((await j(await req("GET", "/auth/me", { cookie: Acookie }))).user.mustChangePassword).toBe(true);
    const forced = await req("GET", "/me/assignments", { cookie: Acookie });
    expect(forced.status).toBe(403);
    expect(await j(forced)).toEqual({ error: "must_change_password" });
    expect((await req("POST", "/auth/change-password", { cookie: Acookie, body: { newPassword: "a-mat-khau-moi" } })).status).toBe(204);
    expect((await j(await req("GET", "/auth/me", { cookie: Acookie }))).user.mustChangePassword).toBe(false);
    Acookie = await h.loginWith("0900000011", "a-mat-khau-moi");

    // 4. Giao đề: mode test, 1 lượt, trộn phương án, công bố đáp án sau hạn, hạn = now + 2 giờ.
    const dueAt = new Date(T0.getTime() + 120 * MIN);
    const asgRes = await req("POST", "/assignments", {
      cookie: T.cookie,
      body: {
        examId,
        mode: "test",
        maxAttempts: 1,
        shuffleChoices: true,
        reveal: "after_due",
        dueAt: dueAt.toISOString(),
        targets: { classIds: [cls.id], studentIds: [] },
      },
    });
    expect(asgRes.status).toBe(201);
    const asg = await j(asgRes);
    expect(asg).toMatchObject({ targeted: 2, submitted: 0 });
    const aid = asg.id as string;

    // 5. A bắt đầu, lưu 2 lượt, tải lại view, nộp. Kết quả đang "pending".
    const mine = await j(await req("GET", "/me/assignments", { cookie: Acookie }));
    expect(mine.map((x: any) => x.id)).toContain(aid);
    const startA = await req("POST", `/me/assignments/${aid}/attempts`, { cookie: Acookie });
    expect(startA.status).toBe(201);
    const attA = (await j(startA)).attemptId as string;
    const v0 = await j(await req("GET", `/attempts/${attA}`, { cookie: Acookie }));
    noAnswerKeys(v0);
    expect(v0.attempt.deadlineAt).toBe(new Date(T0.getTime() + 90 * MIN).toISOString());

    at(5 * MIN);
    const s1 = await req("PUT", `/attempts/${attA}/answers`, {
      cookie: Acookie,
      body: { answers: [{ number: 1, response: { choice: "B" } }, { number: 3, response: { text: "-3" } }] },
    });
    expect(s1.status).toBe(200);
    noAnswerKeys(await j(s1));
    at(10 * MIN);
    const s2 = await req("PUT", `/attempts/${attA}/answers`, {
      cookie: Acookie,
      body: { answers: [{ number: 2, response: { tf: [true, false, true, true] }, flagged: true }] },
    });
    expect(s2.status).toBe(200);

    const reload = await j(await req("GET", `/attempts/${attA}`, { cookie: Acookie }));
    noAnswerKeys(reload);
    expect(reload.attempt.status).toBe("in_progress");
    const saved = Object.fromEntries(reload.answers.map((x: any) => [x.number, x]));
    expect(saved[1]).toMatchObject({ response: { choice: "B" }, flagged: false });
    expect(saved[2]).toMatchObject({ response: { tf: [true, false, true, true] }, flagged: true });
    expect(saved[3]).toMatchObject({ response: { text: "-3" } });
    // trộn phương án ổn định qua các lần tải lại
    const mcqKeys = (v: any) => v.items.find((i: any) => i.type === "mcq").choices.map((c: any) => c.key);
    expect(mcqKeys(reload)).toEqual(mcqKeys(v0));

    at(20 * MIN);
    const sub = await req("POST", `/attempts/${attA}/submit`, { cookie: Acookie });
    expect(sub.status).toBe(200);
    const subBody = await j(sub);
    noAnswerKeys(subBody);
    expect(subBody).toMatchObject({ status: "submitted", autoSubmitted: false });
    const scoreBefore = subBody.score as number;
    expect(scoreBefore).toBeGreaterThan(2); // câu 1 + câu 3 đúng, câu 2 đúng 3/4 ý

    const pending = await j(await req("GET", `/attempts/${attA}/result`, { cookie: Acookie }));
    expect(pending.reveal).toBe("pending");
    expect(pending.revealAt).toBe(dueAt.toISOString());
    noAnswerKeys(pending);
    // hết lượt
    expect((await req("POST", `/me/assignments/${aid}/attempts`, { cookie: Acookie })).status).toBe(409);

    // 6. B bắt đầu rồi bỏ đó. +91 phút sau khi B bắt đầu: bảng điểm cho thấy B bị chốt tự động.
    at(25 * MIN);
    const startB = await req("POST", `/me/assignments/${aid}/attempts`, { cookie: B });
    expect(startB.status).toBe(201);
    const attB = (await j(startB)).attemptId as string;
    await req("PUT", `/attempts/${attB}/answers`, { cookie: B, body: { answers: [{ number: 1, response: { choice: "A" } }] } });
    at(25 * MIN + 91 * MIN);
    const sc = await j(await req("GET", `/assignments/${aid}/scores`, { cookie: T.cookie }));
    expect(sc.stats).toMatchObject({ submitted: 2, targeted: 2 });
    const rowB = sc.rows.find((r: any) => r.studentId === bId);
    expect(rowB).toMatchObject({ attemptId: attB, autoSubmitted: true, score: 0, durationMinutes: 90 });
    // hạn nộp là T0+120', bắt đầu lúc T0+25' -> deadline = T0+115' (bị cắt về due_at)
    expect(rowB.submittedAt).toBe(new Date(T0.getTime() + 115 * MIN).toISOString());
    const rowA = sc.rows.find((r: any) => r.attemptId === attA);
    expect(rowA).toMatchObject({ score: scoreBefore, autoSubmitted: false });

    // 7. Qua hạn nộp: kết quả của A đầy đủ đáp án.
    at(121 * MIN);
    const full = await j(await req("GET", `/attempts/${attA}/result`, { cookie: Acookie }));
    expect(full.reveal).toBe("full");
    expect(full.revealAt).toBeNull();
    const q1 = full.questions.find((q: any) => q.number === 1);
    expect(q1).toMatchObject({ answer: "B", correct: true, response: { choice: "B" } });
    expect(full.attempt.score).toBe(scoreBefore);

    // 8. Giáo viên sửa đáp án câu 1 (B -> C): điểm của A giảm 1.
    const patch = await req("PATCH", `/exams/${examId}/questions/1`, { cookie: T.cookie, body: { answer: "C", regrade: true } });
    expect(patch.status).toBe(200);
    expect((await j(patch)).regraded).toBe(1); // chỉ bài của A đổi điểm (B chọn A: sai cả trước và sau)
    const after = await j(await req("GET", `/attempts/${attA}/result`, { cookie: Acookie }));
    expect(after.attempt.score).toBe(scoreBefore - 1);
    expect(after.questions.find((q: any) => q.number === 1)).toMatchObject({ answer: "C", correct: false });
    const sc2 = await j(await req("GET", `/assignments/${aid}/scores`, { cookie: T.cookie }));
    expect(sc2.rows.find((r: any) => r.attemptId === attA).score).toBe(scoreBefore - 1);
    // giáo viên xem bài của A
    const tView = await req("GET", `/attempts/${attA}/result`, { cookie: T.cookie });
    expect(tView.status).toBe(200);
    expect((await j(tView)).attempt.studentName).toBe("Học sinh A");

    // 9. Tổng quan: 2 bài nộp trong 7 ngày.
    const ov = await j(await req("GET", "/teacher/overview", { cookie: T.cookie }));
    expect(ov).toMatchObject({ submissions7d: 2, students: 2, openClasses: 1 });
  });
});
