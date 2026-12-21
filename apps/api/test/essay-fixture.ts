import { createHarness, fakePng, type Harness } from "./harness";
import { j, seedClass, seedStudent } from "./helpers";

export type EssayFx = Awaited<ReturnType<typeof seedEssayExam>>;

/** JPEG tối thiểu hợp lệ (SOI, APP0, SOF0, SOS + dữ liệu quét, EOI ở cuối); `bytes` đệm thêm trong dữ liệu quét. */
export function jpeg(width: number, height: number, bytes = 0): Uint8Array {
  const head = [
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, (height >> 8) & 255, height & 255, (width >> 8) & 255, width & 255, 0x03,
    0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  ];
  const scan = 4;
  const out = new Uint8Array(Math.max(bytes, head.length + scan + 2));
  out.set(head);
  out.set([0xff, 0xd9], out.length - 2);
  return out;
}

const counters = new WeakMap<object, number>();

/**
 * Đề tự bịa có câu tự luận, một lớp có hai học sinh, bài giao cho lớp.
 * Câu 1 trắc nghiệm (A, 1 điểm) nếu `withMcq`; câu 2 tự luận (thang 0,75 + 0,75 + 0,5, có ảnh đề, lời giải); câu 3 tự luận (thang 1).
 */
export async function seedEssayExam(
  h: Harness,
  o: { mode?: "test" | "practice"; withMcq?: boolean; durationMinutes?: number | null } = {},
) {
  const n = (counters.get(h) ?? 0) + 1;
  counters.set(h, n);
  const sfx = n === 1 ? "" : String(n);
  const t = await h.login();
  const t2 = await h.login();
  const text = (s: string) => ({ type: "text" as const, text: s });

  const up = await h.upload({ cookie: t.cookie }, fakePng(7 + n));
  const imageAssetId = up.body.id as string;

  const questions: unknown[] = [];
  if (o.withMcq !== false) {
    questions.push({
      number: 1, type: "mcq", content: [text("Tính $1+1$")], answer: "A",
      choices: [[text("2")], [text("3")], [text("4")], [text("5")]],
    });
  }
  questions.push(
    {
      number: 2, type: "essay",
      content: [text("Chứng minh MA + MB + MC + MD = 4MO"), { type: "image", src: `asset:${imageAssetId}`, alt: "hình" }],
      rubric: [{ text: "Bước 1. Dựng điểm O", points: 0.75 }, { text: "Bước 2. Biến đổi vectơ", points: 0.75 }, { text: "Bước 3. Kết luận", points: 0.5 }],
      solution: [text("Lời giải tham khảo: cộng các vế")],
    },
    { number: 3, type: "essay", content: [text("Nêu định nghĩa vectơ")], rubric: [{ text: "Nêu đúng định nghĩa", points: 1 }] },
  );
  const code = `essay-${n}`;
  const imp = await h.req("POST", "/exams/import", {
    cookie: t.cookie,
    body: { format: "ttc-exam/v1", exam: { title: `Đề tự luận ${n}`, code, durationMinutes: 45 }, groups: [], questions },
  });
  if (imp.status !== 201 && imp.status !== 200) throw new Error(`import failed ${imp.status} ${JSON.stringify(await imp.json())}`);
  const { examId } = await j(imp);
  await h.req("POST", `/exams/${examId}/publish?force=true`, { cookie: t.cookie });

  const s = await seedStudent(h.db, { code: `hs_bimat${sfx}`, name: "Nguyễn Văn Bí Mật", phone: n === 1 ? "0912345678" : `09123456${70 + n}` });
  const s2 = await seedStudent(h.db, { code: `hs_khac${sfx}`, name: "Trần Thị Khác", phone: `09876543${10 + n}` });
  const cls = await seedClass(h.db, t.id, { code: `ESS${n}`, name: "Lớp 10A9 Bí Mật", members: [{ userId: s.id, status: "active" }, { userId: s2.id, status: "active" }] });
  const mode = o.mode ?? "test";
  const r = await h.req("POST", "/assignments", {
    cookie: t.cookie,
    body: {
      examId, mode, maxAttempts: 3, shuffleQuestions: false, shuffleChoices: false, reveal: "after_submit",
      ...(o.durationMinutes === undefined ? (mode === "test" ? { durationMinutes: 45 } : {}) : { durationMinutes: o.durationMinutes }),
      targets: { classIds: [cls.id], studentIds: [] },
    },
  });
  if (r.status !== 201) throw new Error(`assignment failed ${r.status}`);
  const assignmentId = (await j(r)).id as string;
  const cookieS = await h.loginWith(s.username, s.password);
  const cookieS2 = await h.loginWith(s2.username, s2.password);
  const sUser = { ...s, cookie: cookieS, displayName: "Nguyễn Văn Bí Mật" };
  const s2User = { ...s2, cookie: cookieS2, displayName: "Trần Thị Khác" };

  async function startAttempt(cookie: string): Promise<string> {
    const res = await h.req("POST", `/me/assignments/${assignmentId}/attempts`, { cookie });
    if (res.status !== 201 && res.status !== 200) throw new Error(`start failed ${res.status} ${JSON.stringify(await res.json())}`);
    return (await j(res)).attemptId as string;
  }
  return { t, t2, s: sUser, s2: s2User, classId: cls.id, examId: examId as string, assignmentId, imageAssetId, startAttempt, jpeg };
}

export { createHarness };
