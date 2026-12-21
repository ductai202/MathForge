import { questionSearchText } from "@ttc/core";
import { and, eq, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { incompleteGroups, orderForCompose } from "../src/bank/compose";
import { backfillSearchText } from "../src/bank/search-text";
import { questions } from "../src/db/schema";
import { rowToQuestion } from "../src/exams/mapping";
import { createHarness, deepKeys, type Harness } from "./harness";
import { j, seedAssignment, seedClass, seedStudent, seedSubmittedAttempt } from "./helpers";
import { classMembers } from "../src/db/schema";

const t = (text: string) => ({ type: "text" as const, text });
const sa = (number: number, over: Record<string, unknown> = {}) => ({
  number, type: "short_answer", content: [t(`Câu số ${number}`)], answer: "1", tags: [], ...over,
});
const bundle = (code: string, qs: unknown[], groups: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  format: "ttc-exam/v1",
  exam: { title: `Đề ${code}`, code, durationMinutes: 45, ...extra },
  groups,
  questions: qs,
});

let h: Harness;
let TA: { id: string; cookie: string };
let TB: { id: string; cookie: string };
let X: string;
let Y: string;
let big: string;

async function imp(cookie: string, b: unknown) {
  const res = await h.req("POST", "/exams/import", { cookie, body: b });
  expect(res.status).toBe(201);
  return (await j(res)).examId as string;
}
const bank = (path: string, cookie = TA.cookie) => h.req("GET", `/bank${path}`, { cookie });

describe("incompleteGroups", () => {
  it("lists groups with an unselected member, in first-seen order", () => {
    const members = [
      { id: "a1", groupId: "A" }, { id: "a2", groupId: "A" },
      { id: "b1", groupId: "B" }, { id: "b2", groupId: "B" },
      { id: "c1", groupId: "C" },
    ];
    expect(incompleteGroups(new Set(["a1", "a2", "b2", "c1"]), members)).toEqual(["B"]);
    expect(incompleteGroups(new Set(["a1", "b1", "c1"]), members)).toEqual(["A", "B"]);
    expect(incompleteGroups(new Set(["a1", "a2", "b1", "b2", "c1"]), members)).toEqual([]);
  });
});

describe("orderForCompose", () => {
  it("keeps selection order and pulls selected group members together at the first one", () => {
    const items = [
      { id: "q12", groupId: null, number: 12 },
      { id: "q10", groupId: "g9", number: 10 },
      { id: "q5", groupId: null, number: 5 },
      { id: "q9", groupId: "g9", number: 9 },
      { id: "q11", groupId: "g9", number: 11 },
    ];
    expect(orderForCompose(items, ["q12", "q10", "q5", "q9"])).toEqual(["q12", "q9", "q10", "q5"]);
  });
});

beforeAll(async () => {
  h = await createHarness();
  TA = await h.login();
  TB = await h.login();
  X = await imp(TA.cookie, bundle("bk-x", [
    sa(1, { type: "mcq", content: [t("Đạo hàm của hàm số lôgarit")], choices: [[t("a")], [t("b")], [t("c")], [t("d")]], answer: "B", tags: ["Hàm số"], level: "NB", solution: [t("lời giải bí mật")] }),
    sa(2, { content: [t("Tìm $x$ biết $\\frac{1}{2}x=3$")], level: "VD", tags: ["Hàm số"] }),
    sa(3, { content: [t("Giải bất phương trình")], level: "VD", tags: ["Bất phương trình"] }),
  ], [], { tfScale: [0.1, 0.25, 0.5, 1] }));
  Y = await imp(TA.cookie, bundle("bk-y", [
    sa(1, { tags: [" hàm  số", "can-kiem-tra"], level: "TH" }),
    ...Array.from({ length: 7 }, (_, i) => sa(i + 2)),
    sa(9, { groupId: "gg", content: [t("Câu nhóm chín")] }),
    sa(10, { groupId: "gg", content: [t("Câu nhóm mười")] }),
    sa(11, { groupId: "gg", content: [t("Câu nhóm mười một")] }),
  ], [{ id: "gg", content: [t("Đọc đoạn văn chung")] }], { tfScale: [0.1, 0.25, 0.5, 1] }));
  // 31 câu để thử phân trang
  big = await imp(TB.cookie, bundle("bk-big", Array.from({ length: 31 }, (_, i) => sa(i + 1, { content: [t(`Phân trang ${i + 1}`)] }))));
});

describe("auth", () => {
  it("students get 403, anonymous 401", async () => {
    const s = await seedStudent(h.db, { password: "pw-bank-12345" });
    const cookie = await h.loginWith(s.username, s.password);
    expect((await bank("/facets", cookie)).status).toBe(403);
    expect((await h.req("GET", "/bank/facets")).status).toBe(401);
  });
});

describe("GET /bank/facets", () => {
  it("merges tag spellings by tagKey, hides can-kiem-tra, keeps variants", async () => {
    const f = await j(await bank("/facets"));
    const hs = f.tags.filter((x: any) => x.key === "hàm số");
    expect(hs).toHaveLength(1);
    expect(hs[0]).toEqual({ key: "hàm số", label: "Hàm số", count: 3, variants: ["Hàm số", " hàm  số"] });
    expect(f.tags.some((x: any) => x.key === "can-kiem-tra")).toBe(false);
    expect(f.tags[0].count).toBeGreaterThanOrEqual(f.tags[f.tags.length - 1].count);
    expect(f.levels.map((l: any) => l.level).sort()).toEqual(["NB", "TH", "VD"]);
    expect(f.totalExams).toBe(3);
    expect(f.totalQuestions).toBe(3 + 11 + 31);
  });
});

describe("GET /bank/facets (dedupe per question)", () => {
  it("a question carrying two spellings of one topic is counted once for that topic", async () => {
    const [q1] = await h.db.select().from(questions).where(and(eq(questions.examId, X), eq(questions.number, 1)));
    await h.db.update(questions).set({ tags: ["Hàm số", " hàm  số"] }).where(eq(questions.id, q1!.id));
    try {
      const f = await j(await bank("/facets"));
      const hs = f.tags.find((x: any) => x.key === "hàm số");
      expect(hs.count).toBe(3); // X1 (hai cách viết), X2, Y1: không phải 4
      expect(hs.variants.sort()).toEqual([" hàm  số", "Hàm số"]);
    } finally {
      await h.db.update(questions).set({ tags: q1!.tags }).where(eq(questions.id, q1!.id));
    }
  });
});

describe("GET /bank/questions", () => {
  it("repeated tags= params keep commas inside a tag; comma form still works only without repeated params", async () => {
    const [q3] = await h.db.select().from(questions).where(and(eq(questions.examId, X), eq(questions.number, 3)));
    await h.db.update(questions).set({ tags: ["Hình học, không gian"] }).where(eq(questions.id, q3!.id));
    try {
      const a = await j(await bank(`/questions?tags=${encodeURIComponent("Hình học, không gian")}&tags=${encodeURIComponent("nhãn khác")}`));
      expect(a.items.map((i: any) => [i.examId, i.number])).toEqual([[X, 3]]);
      const legacy = await j(await bank(`/questions?tags=${encodeURIComponent("Hàm số")},${encodeURIComponent(" hàm  số")}`));
      expect(legacy.total).toBe(3);
      // Một nhãn có dấu phẩy: lặp hai lần để không bị coi là dạng cũ.
      const twice = encodeURIComponent("Hình học, không gian");
      expect((await j(await bank(`/questions?tags=${twice}&tags=${twice}`))).total).toBe(1);
      // Có tham số lặp thì dấu phẩy trong giá trị KHÔNG bị tách.
      const mixed = await j(await bank(`/questions?tags=${encodeURIComponent("Hàm số,Hình học")}&tags=${encodeURIComponent("zzz")}`));
      expect(mixed.total).toBe(0);
    } finally {
      await h.db.update(questions).set({ tags: q3!.tags }).where(eq(questions.id, q3!.id));
    }
  });

  it("the page is never cached", async () => {
    expect((await bank("/questions")).headers.get("cache-control")).toBe("no-store");
  });

  it("tag filter with both variants returns the questions of both spellings", async () => {
    const res = await bank(`/questions?tags=${encodeURIComponent("Hàm số")},${encodeURIComponent(" hàm  số")}`);
    const p = await j(res);
    expect(p.total).toBe(3);
    expect(p.items.map((i: any) => i.examId).sort()).toEqual([X, X, Y].sort());
  });

  it("matches ignoring diacritics, case and LaTeX commands", async () => {
    const a = await j(await bank("/questions?q=logarit"));
    expect(a.items.map((i: any) => i.number)).toEqual([1]);
    expect(a.items[0].examId).toBe(X);
    const b = await j(await bank(`/questions?q=${encodeURIComponent("ĐẠO HÀM")}`));
    expect(b.total).toBe(1);
    const c = await j(await bank(`/questions?q=${encodeURIComponent("frac")}`));
    expect(c.total).toBe(0); // tên lệnh cấu trúc nằm trong stoplist
    const d = await j(await bank(`/questions?q=${encodeURIComponent("biet 1 2 x")}`));
    expect(d.total).toBe(1);
  });

  it("escapes LIKE wildcards: 50%, _ and backslash match nothing and do not error", async () => {
    for (const q of ["50%", "_", "%", "\\", "a_b"]) {
      const res = await bank(`/questions?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      expect((await j(res)).total).toBe(0);
    }
  });

  it("combines levels and types", async () => {
    const p = await j(await bank("/questions?levels=VD&types=short_answer"));
    expect(p.items.map((i: any) => [i.examId, i.number])).toEqual([[X, 2], [X, 3]]);
    const mcq = await j(await bank("/questions?types=mcq"));
    expect(mcq.total).toBe(1);
  });

  it("first page has 30 items and nextOffset 30; second page the rest; ordering is stable", async () => {
    const p1 = await j(await bank("/questions"));
    expect(p1.items).toHaveLength(30);
    expect(p1.nextOffset).toBe(30);
    expect(p1.total).toBe(45);
    const p2 = await j(await bank("/questions?offset=30"));
    expect(p2.items).toHaveLength(15);
    expect(p2.nextOffset).toBeNull();
    const ids = new Set([...p1.items, ...p2.items].map((i: any) => `${i.examId}:${i.number}`));
    expect(ids.size).toBe(45);
  });

  it("rejects bad queries with 400 invalid_query", async () => {
    for (const q of ["offset=3030", "offset=15", "offset=-30", "offset=abc", "levels=XX", "types=essay,bogus", "types=", `q=${"a".repeat(101)}`]) {
      const res = await bank(`/questions?${q}`);
      expect(res.status, q).toBe(400);
      expect((await j(res)).error).toBe("invalid_query");
    }
    expect((await bank("/questions?offset=3000")).status).toBe(200);
    expect((await bank("/questions?levels=nb,vd")).status).toBe(200);
  });

  it("never exposes answer, accept, solution", async () => {
    const p = await j(await bank("/questions"));
    const keys = deepKeys(p);
    for (const k of ["answer", "solution", "accept", "choices", "statements"]) expect(keys.has(k), k).toBe(false);
    expect(JSON.stringify(p)).not.toContain("bí mật");
    const flagged = (await j(await bank(`/questions?tags=${encodeURIComponent(" hàm  số")}`))).items[0];
    expect(flagged.flagged).toBe(true);
    expect(flagged.tags).toEqual([" hàm  số"]);
  });

  it("groupRange spans the group; null otherwise", async () => {
    const p = await j(await bank("/questions?q=nh%C3%B3m+m%C6%B0%E1%BB%9Di"));
    const grouped = p.items.find((i: any) => i.number === 10);
    expect(grouped.groupRange).toEqual([9, 11]);
    const plain = (await j(await bank("/questions?q=logarit"))).items[0];
    expect(plain.groupRange).toBeNull();
  });

  it("groupMemberIds lists every member of the group in number order; null otherwise", async () => {
    const p = await j(await bank("/questions?q=nh%C3%B3m+m%C6%B0%E1%BB%9Di"));
    const grouped = p.items.find((i: any) => i.number === 10);
    const rows = (await h.db.select().from(questions).where(eq(questions.examId, Y))).filter((r) => r.number >= 9).sort((a, b) => a.number - b.number);
    expect(grouped.groupMemberIds).toEqual(rows.map((r) => r.id));
    expect((await j(await bank("/questions?q=logarit"))).items[0].groupMemberIds).toBeNull();
  });

  it("the essay type is a valid filter", async () => {
    expect((await bank("/questions?types=essay")).status).toBe(200);
    expect((await bank("/questions?types=mcq,essay")).status).toBe(200);
  });

  it("archived exams are out of scope", async () => {
    const Z = await imp(TA.cookie, bundle("bk-arch", [sa(1, { content: [t("ẩn lưu trữ xyz")] })]));
    expect((await j(await bank("/questions?q=xyz"))).total).toBe(1);
    const { exams } = await import("../src/db/schema");
    await h.db.update(exams).set({ status: "archived" }).where(eq(exams.id, Z));
    expect((await j(await bank("/questions?q=xyz"))).total).toBe(0);
  });

  it("pctCorrect counts only the viewing teacher's assignments", async () => {
    const cls = await seedClass(h.db, TA.id, { code: "BK1" });
    const s1 = await seedStudent(h.db);
    const s2 = await seedStudent(h.db);
    await h.db.insert(classMembers).values([{ classId: cls.id, userId: s1.id, status: "active" }, { classId: cls.id, userId: s2.id, status: "active" }]);
    const a = await seedAssignment(h.db, { examId: X, teacherId: TA.id, classId: cls.id });
    const at = new Date("2026-12-16T09:00:00Z");
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s1.id, score: 1, maxScore: 3, submittedAt: at,
      answers: [{ number: 1, response: { choice: "B" }, correct: true, points: 1 }] });
    await seedSubmittedAttempt(h.db, { assignmentId: a.id, studentId: s2.id, score: 0, maxScore: 3, submittedAt: at,
      answers: [{ number: 1, response: { choice: "A" }, correct: false, points: 0 }] });
    const forA = (await j(await bank("/questions?q=logarit", TA.cookie))).items[0];
    expect(forA.pctCorrect).toBe(50);
    expect(forA.counted).toBe(2);
    const forB = (await j(await bank("/questions?q=logarit", TB.cookie))).items[0];
    expect(forB.pctCorrect).toBeNull();
    expect(forB.counted).toBe(0);
  });
});

describe("GET /bank/questions/:id", () => {
  it("returns the full question (with answer) and group content for teachers; 404 for junk", async () => {
    const [row] = await h.db.select().from(questions).where(eq(questions.examId, Y));
    const rows = await h.db.select().from(questions).where(eq(questions.examId, Y));
    const g = rows.find((r) => r.number === 10)!;
    const d = await j(await bank(`/questions/${g.id}`));
    expect(d.examId).toBe(Y);
    expect(d.question.answer).toBe("1");
    expect(d.group).toEqual([t("Đọc đoạn văn chung")]);
    expect(row).toBeTruthy();
    expect((await bank("/questions/not-a-uuid")).status).toBe(404);
    expect((await bank("/questions/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});

describe("POST /bank/compose", () => {
  const post = (body: unknown, cookie = TA.cookie) => h.req("POST", "/bank/compose", { cookie, body });
  const ids = async (examId: string, nums: number[]) =>
    (await h.db.select().from(questions).where(eq(questions.examId, examId))).filter((r) => nums.includes(r.number)).sort((a, b) => nums.indexOf(a.number) - nums.indexOf(b.number)).map((r) => r.id);

  it("builds a draft exam: renumbered 1..3, one copied group, valid bundle, publishable without force", async () => {
    const sel = [...(await ids(X, [2, 3])), ...(await ids(Y, [10, 9, 11]))];
    const res = await post({ title: "Đề ghép", questionIds: sel });
    expect(res.status).toBe(201);
    const { examId, questionCount } = await j(res);
    expect(questionCount).toBe(5);
    const full = await j(await h.req("GET", `/exams/${examId}`, { cookie: TA.cookie }));
    expect(full.exam.status).toBe("draft");
    expect(full.exam.source).toBe("web");
    expect(full.exam.code).toMatch(/^bank-\d{12}-[a-z0-9]{4}$/);
    expect(full.exam.tags).toEqual([]);
    expect(full.exam.durationMinutes).toBeUndefined();
    expect(full.exam.tfScale).toEqual([0.1, 0.25, 0.5, 1]);
    expect(full.questions.map((q: any) => q.number)).toEqual([1, 2, 3, 4, 5]);
    expect(full.groups).toEqual([{ id: "g1", content: [t("Đọc đoạn văn chung")] }]);
    for (const i of [2, 3, 4]) expect(full.questions[i].groupId).toBe("g1");
    expect(full.questions[0].groupId).toBeNull();
    const { validateBundle } = await import("@ttc/core");
    expect(validateBundle({ format: "ttc-exam/v1", exam: { title: full.exam.title, code: full.exam.code }, groups: full.groups, questions: full.questions }).ok).toBe(true);
    const copied = await h.db.select().from(questions).where(eq(questions.examId, examId));
    expect(copied.every((r) => r.searchText !== null)).toBe(true);
    expect((await h.req("POST", `/exams/${examId}/publish`, { cookie: TA.cookie })).status).toBe(200);
  });

  it("keeps flag tag, pulls the selected group members together, tfScale null when sources differ", async () => {
    const sel = [...(await ids(Y, [10])), ...(await ids(Y, [1])), ...(await ids(Y, [9])), ...(await ids(Y, [11])), ...(await ids(big, [1]))];
    const res = await post({ title: "Ghép khác tfScale", questionIds: sel });
    expect(res.status).toBe(201);
    const { examId } = await j(res);
    const full = await j(await h.req("GET", `/exams/${examId}`, { cookie: TA.cookie }));
    expect(full.exam.tfScale).toBeUndefined();
    expect(full.questions.map((q: any) => q.content[0].text)).toEqual(["Câu nhóm chín", "Câu nhóm mười", "Câu nhóm mười một", "Câu số 1", "Phân trang 1"]);
    expect(full.questions[3].tags).toEqual([" hàm  số", "can-kiem-tra"]);
    expect(full.questions[0].groupId).toBe("g1");
    expect(full.questions[1].groupId).toBe("g1");
    expect(full.questions[2].groupId).toBe("g1");
  });

  it("rejects a partial group with 400 partial_group and creates nothing", async () => {
    const { exams } = await import("../src/db/schema");
    const before = (await h.db.select().from(exams)).length;
    for (const sel of [await ids(Y, [10]), await ids(Y, [9, 10]), [...(await ids(X, [1])), ...(await ids(Y, [11]))]]) {
      const res = await post({ title: "Ghép lẻ", questionIds: sel });
      expect(res.status).toBe(400);
      expect((await j(res)).error).toBe("partial_group");
    }
    expect((await h.db.select().from(exams)).length).toBe(before);
  });

  it("rejects archived, unknown, duplicate, empty, over-long and malformed input with 400 invalid_body", async () => {
    const Z = await imp(TA.cookie, bundle("bk-arch2", [sa(1)]));
    const { exams } = await import("../src/db/schema");
    await h.db.update(exams).set({ status: "archived" }).where(eq(exams.id, Z));
    const [arch] = await h.db.select().from(questions).where(eq(questions.examId, Z));
    const ok = (await ids(X, [1]))[0]!;
    const bad: unknown[] = [
      { title: "x", questionIds: [arch!.id] },
      { title: "x", questionIds: [ok, "00000000-0000-4000-8000-000000000000"] },
      { title: "x", questionIds: [ok, ok] },
      { title: "x", questionIds: [] },
      { title: "", questionIds: [ok] },
      { title: "a".repeat(201), questionIds: [ok] },
      { title: "x", questionIds: ["nope"] },
      { title: "x", questionIds: Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`) },
      { questionIds: [ok] },
      "junk",
    ];
    for (const b of bad) {
      const res = await post(b);
      expect(res.status, JSON.stringify(b).slice(0, 60)).toBe(400);
      expect((await j(res)).error).toBe("invalid_body");
    }
  });

  it("students cannot compose", async () => {
    const s = await seedStudent(h.db, { password: "pw-bank-12345" });
    expect((await post({ title: "x", questionIds: [] }, await h.loginWith(s.username, s.password))).status).toBe(403);
  });
});

describe("backfillSearchText", () => {
  it("fills null search_text with questionSearchText(rowToQuestion(row)); second run returns 0", async () => {
    await h.db.update(questions).set({ searchText: null });
    const before = await h.db.select().from(questions).where(isNull(questions.searchText));
    expect(before.length).toBeGreaterThan(40);
    expect(await backfillSearchText(h.db, 7)).toBe(before.length);
    const after = await h.db.select().from(questions);
    expect(after.every((r) => r.searchText !== null)).toBe(true);
    const sample = after.find((r) => r.type === "mcq")!;
    expect(sample.searchText).toBe(questionSearchText(rowToQuestion(sample, null)));
    expect(sample.searchText).toContain("dao ham cua ham so logarit");
    expect(await backfillSearchText(h.db)).toBe(0);
  });

  it("--recompute refreshes stale search_text of all rows, idempotently, across batches", async () => {
    await h.db.update(questions).set({ searchText: "stale frac" });
    const total = (await h.db.select().from(questions)).length;
    expect(await backfillSearchText(h.db)).toBe(0); // chế độ thường không đụng câu đã có chữ
    expect(await backfillSearchText(h.db, 7, { recompute: true })).toBe(total);
    const rows = await h.db.select().from(questions);
    expect(rows.some((r) => r.searchText === "stale frac")).toBe(false);
    const sample = rows.find((r) => r.type === "mcq")!;
    expect(sample.searchText).toBe(questionSearchText(rowToQuestion(sample, null)));
    expect(await backfillSearchText(h.db, 7, { recompute: true })).toBe(total);
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    const again = (await h.db.select().from(questions)).sort(byId);
    expect(again.map((r) => r.searchText)).toEqual([...rows].sort(byId).map((r) => r.searchText));
  });

  it("does not loop forever on questions whose text is empty", async () => {
    const id = await imp(TA.cookie, bundle("bk-empty", [sa(1, { content: [] })]));
    await h.db.update(questions).set({ searchText: null }).where(eq(questions.examId, id));
    expect(await backfillSearchText(h.db)).toBe(1);
    expect(await backfillSearchText(h.db)).toBe(0);
  });
});
