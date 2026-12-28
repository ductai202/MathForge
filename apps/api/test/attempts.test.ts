import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildChoiceOrders, buildQuestionOrder } from "../src/attempts/shuffle";
import { toStudentItems, type QuestionRow } from "../src/attempts/view";
import { attemptAnswers, attempts } from "../src/db/schema";
import { createHarness, deepKeys, makeBundle, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

/** PRNG xác định (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const T0 = new Date("2026-12-16T10:00:00Z");
const MIN = 60_000;
const FORBIDDEN = ["answer", "accept", "solution", "videoUrl"];

describe("buildQuestionOrder / buildChoiceOrders", () => {
  const qs = [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, type: "mcq", groupKey: n >= 2 && n <= 4 ? "g1" : null }));

  it("keeps groups contiguous for 100 seeds", () => {
    for (let s = 1; s <= 100; s++) {
      const o = buildQuestionOrder(qs, true, seeded(s));
      expect([...o].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
      const i = o.indexOf(2);
      expect(o.slice(i, i + 3)).toEqual([2, 3, 4]);
    }
  });

  // Đề kiểu HSA: 3 cụm (2, 3, 4 câu) xen câu lẻ, đưa vào không theo thứ tự.
  const hsa = [
    ...[1, 2].map((n) => ({ number: n, type: "short_answer", groupKey: "a" })),
    { number: 3, type: "short_answer", groupKey: null },
    ...[4, 5, 6].map((n) => ({ number: n, type: "short_answer", groupKey: "b" })),
    { number: 7, type: "short_answer", groupKey: null },
    { number: 8, type: "short_answer", groupKey: null },
    ...[9, 10, 11, 12].map((n) => ({ number: n, type: "short_answer", groupKey: "c" })),
  ].reverse();
  const CLUSTERS = { a: [1, 2], b: [4, 5, 6], c: [9, 10, 11, 12] };

  it("keeps every cluster contiguous and in number order for 500 seeds, and actually shuffles", () => {
    const seen = new Set<string>();
    for (let s = 1; s <= 500; s++) {
      const o = buildQuestionOrder(hsa, true, seeded(s));
      expect([...o].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      for (const members of Object.values(CLUSTERS)) {
        const i = o.indexOf(members[0]!);
        expect(o.slice(i, i + members.length), `seed ${s}`).toEqual(members);
      }
      seen.add(o.join(","));
    }
    expect(seen.size).toBeGreaterThan(50);
  });

  it("display positions of a cluster are consecutive after shuffling", () => {
    const rows = hsa.map((q) => ({
      number: q.number, type: "short_answer", content: [], choices: null, statements: null,
      groupId: q.groupKey ? `id-${q.groupKey}` : null,
    })) as unknown as QuestionRow[];
    const keys = new Map(Object.keys(CLUSTERS).map((k) => [`id-${k}`, k]));
    for (let s = 1; s <= 200; s++) {
      const items = toStudentItems(rows, keys, buildQuestionOrder(hsa, true, seeded(s)), null);
      expect(items.map((it) => it.position)).toEqual(items.map((_, i) => i + 1));
      for (const [k, members] of Object.entries(CLUSTERS)) {
        const pos = items.filter((it) => it.groupKey === k).map((it) => it.position);
        expect(pos).toHaveLength(members.length);
        expect(pos[pos.length - 1]! - pos[0]!, `seed ${s} cluster ${k}`).toBe(members.length - 1);
        expect(items.filter((it) => it.groupKey === k).map((it) => it.number)).toEqual(members);
      }
    }
  });

  // THPTQG: 12 trắc nghiệm, 4 đúng/sai, 6 trả lời ngắn; câu 20–22 là một cụm.
  const typeOf = (n: number) => (n <= 12 ? "mcq" : n <= 16 ? "true_false" : "short_answer");
  const thptqg = Array.from({ length: 22 }, (_, i) => i + 1).map((n) => ({ number: n, type: typeOf(n), groupKey: n >= 20 ? "g" : null }));

  it("THPTQG: parts stay I, II, III for 500 seeds and each part is shuffled inside", () => {
    const firsts = [new Set<number>(), new Set<number>(), new Set<number>()];
    for (let s = 1; s <= 500; s++) {
      const o = buildQuestionOrder([...thptqg].reverse(), true, seeded(s));
      const parts = [o.slice(0, 12), o.slice(12, 16), o.slice(16)];
      expect(parts.map((p) => [...p].sort((a, b) => a - b)), `seed ${s}`).toEqual([
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20, 21, 22],
      ]);
      const i = o.indexOf(20);
      expect(o.slice(i, i + 3)).toEqual([20, 21, 22]);
      parts.forEach((p, k) => firsts[k]!.add(p[0]!));
    }
    expect(firsts.map((f) => f.size)).toEqual([12, 4, 4]);
  });

  it("a cluster mixing question types is never split, even if the exam then has no parts", () => {
    const mixed = [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, type: n <= 3 ? "mcq" : "short_answer", groupKey: n === 3 || n === 4 ? "g" : null }));
    for (let s = 1; s <= 200; s++) {
      const o = buildQuestionOrder(mixed, true, seeded(s));
      expect(o[o.indexOf(3) + 1], `seed ${s}`).toBe(4);
    }
  });

  it("section is set for ordered attempts and left out for old attempts that mixed the parts", () => {
    const rows = thptqg.map((q) => ({ ...q, content: [], choices: null, statements: null, groupId: q.groupKey })) as unknown as QuestionRow[];
    const keys = new Map([["g", "g"]]);
    const ok = toStudentItems(rows, keys, buildQuestionOrder(thptqg, true, seeded(7)), null);
    expect(ok.map((i) => i.section)).toEqual([...Array(12).fill(1), ...Array(4).fill(2), ...Array(6).fill(3)]);
    const old = toStudentItems(rows, keys, [17, 16, 21, 8], null);
    expect(old.map((i) => i.number)).toEqual([17, 16, 21, 8]);
    expect(old.every((i) => i.section === undefined)).toBe(true);
  });

  it("no shuffle gives natural order", () => {
    expect(buildQuestionOrder([...qs].reverse(), false, seeded(1))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("choice orders are permutations or null", () => {
    expect(buildChoiceOrders([1, 4], false, seeded(1))).toBeNull();
    const co = buildChoiceOrders([1, 4], true, seeded(3))!;
    expect(Object.keys(co).sort()).toEqual(["1", "4"]);
    for (const v of Object.values(co)) expect([...v].sort()).toEqual(["A", "B", "C", "D"]);
  });
});

let h: Harness;
let T: { id: string; cookie: string };
let n = 0;
beforeAll(async () => {
  h = await createHarness({ rand: seeded(42) });
  T = await h.login();
});
beforeEach(() => {
  h.clock.now = new Date(T0);
});

async function setup(cfg: Record<string, unknown> = {}) {
  const code = `at-${++n}`;
  const { examId } = await j(await h.req("POST", "/exams/import", { cookie: T.cookie, body: makeBundle(code) }));
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: T.cookie });
  const s = await seedStudent(h.db);
  const cls = await seedClass(h.db, T.id, { code: `AT-${n}`, members: [{ userId: s.id, status: "active" }] });
  const r = await h.req("POST", "/assignments", {
    cookie: T.cookie,
    body: {
      examId,
      mode: "test",
      maxAttempts: 1,
      shuffleQuestions: false,
      shuffleChoices: false,
      reveal: "after_submit",
      targets: { classIds: [cls.id], studentIds: [] },
      ...cfg,
    },
  });
  expect(r.status).toBe(201);
  const a = await j(r);
  const cookie = await h.loginWith(s.username, s.password);
  return { assignmentId: a.id as string, student: s, cookie };
}

const start = (id: string, cookie: string) => h.req("POST", `/me/assignments/${id}/attempts`, { cookie });
const view = async (id: string, cookie: string) => j(await h.req("GET", `/attempts/${id}`, { cookie }));
const save = (id: string, cookie: string, answers: unknown[]) => h.req("PUT", `/attempts/${id}/answers`, { cookie, body: { answers } });
const submit = (id: string, cookie: string) => h.req("POST", `/attempts/${id}/submit`, { cookie });

describe("start", () => {
  it("201 then 200 same attempt; deadline clipped to dueAt", async () => {
    const due = new Date(T0.getTime() + 20 * MIN);
    const { assignmentId, cookie } = await setup({ durationMinutes: 75, dueAt: due.toISOString() });
    const r1 = await start(assignmentId, cookie);
    expect(r1.status).toBe(201);
    const b1 = await j(r1);
    expect(b1.mode).toBe("test");
    const r2 = await start(assignmentId, cookie);
    expect(r2.status).toBe(200);
    expect((await j(r2)).attemptId).toBe(b1.attemptId);
    const v = await view(b1.attemptId, cookie);
    expect(v.attempt.deadlineAt).toBe(due.toISOString());
    expect(v.attempt.serverNow).toBe(T0.toISOString());
  });

  it("not_opened / past_due", async () => {
    const a = await setup({ opensAt: new Date(T0.getTime() + 60 * MIN).toISOString() });
    // chưa mở thì cũng không thấy trong danh sách -> vẫn phải 409 not_opened khi gọi thẳng
    let r = await start(a.assignmentId, a.cookie);
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("not_opened");
    const b = await setup({ dueAt: new Date(T0.getTime() + 10 * MIN).toISOString() });
    h.clock.now = new Date(T0.getTime() + 10 * MIN);
    r = await start(b.assignmentId, b.cookie);
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("past_due");
  });

  it("concurrent starts create one attempt", async () => {
    const { assignmentId, cookie, student } = await setup();
    const rs = await Promise.all([start(assignmentId, cookie), start(assignmentId, cookie)]);
    const bodies = await Promise.all(rs.map(j));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(bodies[0].attemptId).toBe(bodies[1].attemptId);
    const rows = await h.db
      .select()
      .from(attempts)
      .where(and(eq(attempts.assignmentId, assignmentId), eq(attempts.studentId, student.id)));
    expect(rows).toHaveLength(1);
  });

  it("student not targeted gets 404", async () => {
    const { assignmentId } = await setup();
    const other = await seedStudent(h.db);
    await seedClass(h.db, T.id, { code: `AT-X${n}`, members: [{ userId: other.id, status: "active" }] });
    const oc = await h.loginWith(other.username, other.password);
    expect((await start(assignmentId, oc)).status).toBe(404);
  });

  it("maxAttempts 1 blocks a second start; null allows attemptNo 2", async () => {
    const one = await setup({ maxAttempts: 1 });
    const a1 = (await j(await start(one.assignmentId, one.cookie))).attemptId;
    expect((await submit(a1, one.cookie)).status).toBe(200);
    const r = await start(one.assignmentId, one.cookie);
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("max_attempts_reached");

    const many = await setup({ maxAttempts: null });
    const b1 = (await j(await start(many.assignmentId, many.cookie))).attemptId;
    await submit(b1, many.cookie);
    const r2 = await start(many.assignmentId, many.cookie);
    expect(r2.status).toBe(201);
    const b2 = (await j(r2)).attemptId;
    const [row] = await h.db.select().from(attempts).where(eq(attempts.id, b2));
    expect(row!.attemptNo).toBe(2);
  });
});

describe("view", () => {
  it("never leaks answer keys; shuffled choices stable", async () => {
    const { assignmentId, cookie } = await setup({ shuffleChoices: true, shuffleQuestions: true });
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    const v1 = await view(id, cookie);
    const keys = deepKeys(v1);
    for (const k of FORBIDDEN) expect(keys.has(k)).toBe(false);
    expect(v1.items).toHaveLength(3);
    expect(v1.groups.map((g: any) => g.key)).toEqual(["g1"]);
    const mcq = v1.items.find((i: any) => i.type === "mcq");
    const ks = mcq.choices.map((c: any) => c.key);
    expect([...ks].sort()).toEqual(["A", "B", "C", "D"]);
    const tf = v1.items.find((i: any) => i.type === "true_false");
    expect(tf.statements).toHaveLength(4);
    const v2 = await view(id, cookie);
    expect(v2.items.find((i: any) => i.type === "mcq").choices.map((c: any) => c.key)).toEqual(ks);
    expect(v2.items.map((i: any) => i.number)).toEqual(v1.items.map((i: any) => i.number));
    expect(v1.checked).toEqual([]);

    // lưu và nộp cũng không lộ
    const sv = await j(await save(id, cookie, [{ number: 1, response: { choice: "A" } }]));
    for (const k of FORBIDDEN) expect(deepKeys(sv).has(k)).toBe(false);
    const sb = await j(await submit(id, cookie));
    for (const k of FORBIDDEN) expect(deepKeys(sb).has(k)).toBe(false);
    const after = await view(id, cookie);
    for (const k of FORBIDDEN) expect(deepKeys(after).has(k)).toBe(false);
  });

  it("other student's attempt is 404 for view, save, submit", async () => {
    const { assignmentId, cookie } = await setup();
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    const other = await seedStudent(h.db);
    await seedClass(h.db, T.id, { code: `AT-Y${n}`, members: [{ userId: other.id, status: "active" }] });
    const oc = await h.loginWith(other.username, other.password);
    expect((await h.req("GET", `/attempts/${id}`, { cookie: oc })).status).toBe(404);
    expect((await save(id, oc, [{ number: 1, response: { choice: "A" } }])).status).toBe(404);
    expect((await submit(id, oc)).status).toBe(404);
    expect((await h.req("GET", `/attempts/not-a-uuid`, { cookie: oc })).status).toBe(404);
    expect((await h.req("GET", `/attempts/${id}`, { cookie: T.cookie })).status).toBe(403);
  });
});

describe("autosave", () => {
  it("merges response and flagged per key", async () => {
    const { assignmentId, cookie } = await setup();
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    let r = await save(id, cookie, [{ number: 1, response: { choice: "C" } }]);
    expect(r.status).toBe(200);
    const b = await j(r);
    expect(b.savedAt).toBe(T0.toISOString());
    expect(b.serverNow).toBe(T0.toISOString());
    r = await save(id, cookie, [{ number: 2, response: { tf: [true, null, null, false] } }, { number: 1, flagged: true }]);
    expect(r.status).toBe(200);
    const v = await view(id, cookie);
    const byNo = new Map(v.answers.map((a: any) => [a.number, a]));
    expect(byNo.get(1)).toEqual({ number: 1, response: { choice: "C" }, flagged: true });
    expect(byNo.get(2)).toEqual({ number: 2, response: { tf: [true, null, null, false] }, flagged: false });
  });

  it("rejects unknown number, bad shapes and oversize batches", async () => {
    const { assignmentId, cookie } = await setup();
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    for (const answers of [
      [{ number: 99, response: { choice: "A" } }],
      [{ number: 1, response: { choice: "E" } }],
      [{ number: 1, flagged: "yes" }],
      Array.from({ length: 201 }, () => ({ number: 1, flagged: true })),
    ]) {
      const r = await save(id, cookie, answers);
      expect(r.status).toBe(400);
      expect((await j(r)).error).toBe("invalid_body");
    }
    expect((await h.req("PUT", `/attempts/${id}/answers`, { cookie, body: { nope: 1 } })).status).toBe(400);
  });
});

describe("submit and deadlines", () => {
  it("submits on time at deadline + 29s", async () => {
    const { assignmentId, cookie } = await setup({ durationMinutes: 30 });
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    h.clock.now = new Date(T0.getTime() + 30 * MIN + 29_000);
    expect((await save(id, cookie, [{ number: 1, response: { choice: "B" } }])).status).toBe(200);
    const r = await submit(id, cookie);
    expect(r.status).toBe(200);
    const b = await j(r);
    expect(b).toMatchObject({ attemptId: id, status: "submitted", autoSubmitted: false, score: 1, maxScore: 3 });
    const [row] = await h.db.select().from(attempts).where(eq(attempts.id, id));
    expect(row!.submittedAt!.toISOString()).toBe(h.clock.now.toISOString());
    // nộp lại trả kết quả cũ
    h.clock.now = new Date(T0.getTime() + 60 * MIN);
    expect(await j(await submit(id, cookie))).toEqual(b);
    const r2 = await save(id, cookie, [{ number: 1, response: { choice: "A" } }]);
    expect(r2.status).toBe(409);
    expect(await j(r2)).toEqual({ error: "attempt_closed", attemptId: id });
  });

  it("late at deadline + 31s: save 409, submit auto with submittedAt = deadline", async () => {
    const { assignmentId, cookie } = await setup({ durationMinutes: 30 });
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    await save(id, cookie, [{ number: 1, response: { choice: "B" } }]);
    const deadline = new Date(T0.getTime() + 30 * MIN);
    h.clock.now = new Date(deadline.getTime() + 31_000);
    const r = await save(id, cookie, [{ number: 3, response: { text: "-3" } }]);
    expect(r.status).toBe(409);
    expect(await j(r)).toEqual({ error: "attempt_closed", attemptId: id });
    const s = await submit(id, cookie);
    expect(s.status).toBe(200);
    expect(await j(s)).toMatchObject({ autoSubmitted: true, score: 1, maxScore: 3 });
    const [row] = await h.db.select().from(attempts).where(eq(attempts.id, id));
    expect(row!.submittedAt!.toISOString()).toBe(deadline.toISOString());
    expect(row!.status).toBe("submitted");
  });

  it("GET /me/assignments lazily finalizes an expired attempt -> done", async () => {
    const { assignmentId, cookie } = await setup({ durationMinutes: 30, maxAttempts: 1 });
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    h.clock.now = new Date(T0.getTime() + 35 * MIN);
    const list = await j(await h.req("GET", "/me/assignments", { cookie }));
    const row = list.find((x: any) => x.id === assignmentId);
    expect(row.state).toBe("done");
    expect(row.current).toBeNull();
    const [a] = await h.db.select().from(attempts).where(eq(attempts.id, id));
    expect(a).toMatchObject({ status: "submitted", autoSubmitted: true, score: 0 });
    const ans = await h.db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, id));
    expect(ans).toHaveLength(3);
    expect(ans.every((x) => x.correct === false && x.points === 0)).toBe(true);
  });

  it("GET /me/assignments/:id and GET /attempts/:id also finalize", async () => {
    const a = await setup({ durationMinutes: 30 });
    const b = await setup({ durationMinutes: 30 });
    const id = (await j(await start(a.assignmentId, a.cookie))).attemptId;
    const id2 = (await j(await start(b.assignmentId, b.cookie))).attemptId;
    h.clock.now = new Date(T0.getTime() + 31 * MIN);
    const d = await j(await h.req("GET", `/me/assignments/${a.assignmentId}`, { cookie: a.cookie }));
    expect(d.state).toBe("done");
    const v = await view(id2, b.cookie);
    expect(v.attempt.status).toBe("submitted");
    expect(id).not.toBe(id2);
  });

  it("scores mcq right + short wrong + 3/4 true_false = 1.5 / 3", async () => {
    const { assignmentId, cookie } = await setup();
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    await save(id, cookie, [
      { number: 1, response: { choice: "B" } },
      { number: 2, response: { tf: [true, false, true, true] } },
      { number: 3, response: { text: "5" } },
    ]);
    const b = await j(await submit(id, cookie));
    expect(b.score).toBe(1.5);
    expect(b.maxScore).toBe(3);
    const ans = await h.db.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, id));
    const byNo = new Map(ans.map((x) => [x.questionNumber, x]));
    expect(byNo.get(1)).toMatchObject({ correct: true, points: 1 });
    expect(byNo.get(2)).toMatchObject({ correct: false, points: 0.5 });
    expect(byNo.get(3)).toMatchObject({ correct: false, points: 0 });
  });
});

describe("practice", () => {
  it("has no deadline and returns mode practice", async () => {
    const { assignmentId, cookie } = await setup({ mode: "practice" });
    const r = await start(assignmentId, cookie);
    expect(r.status).toBe(201);
    const b = await j(r);
    expect(b.mode).toBe("practice");
    const v = await view(b.attemptId, cookie);
    expect(v.attempt.deadlineAt).toBeNull();
    h.clock.now = new Date(T0.getTime() + 24 * 60 * MIN);
    expect((await save(b.attemptId, cookie, [{ number: 1, response: { choice: "A" } }])).status).toBe(200);
  });

  it("changing the response of a checked question is 409 already_checked", async () => {
    const { assignmentId, cookie } = await setup({ mode: "practice" });
    const id = (await j(await start(assignmentId, cookie))).attemptId;
    await save(id, cookie, [{ number: 1, response: { choice: "A" } }]);
    await h.db
      .update(attemptAnswers)
      .set({ checkedAt: h.clock.now, correct: false, points: 0 })
      .where(and(eq(attemptAnswers.attemptId, id), eq(attemptAnswers.questionNumber, 1)));
    const r = await save(id, cookie, [{ number: 1, response: { choice: "B" } }]);
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe("already_checked");
    expect((await save(id, cookie, [{ number: 1, flagged: true, response: { choice: "A" } }])).status).toBe(200);
    const v = await view(id, cookie);
    expect(v.checked).toHaveLength(1);
    expect(v.checked[0]).toMatchObject({ number: 1, correct: false, answer: "B" });
  });
});
