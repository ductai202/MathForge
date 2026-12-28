// Server dev local, không cần Neon/Cloudflare/Docker: PGlite lưu ở .local/pgdata, ảnh lưu ở .local/blobs.
// Chạy: pnpm --filter @ttc/api dev   (API: http://localhost:8787, đã phục vụ luôn apps/web/dist nếu đã build)
import { PGlite } from "@electric-sql/pglite";
import { consentText, validateBundle } from "@ttc/core";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createServer } from "node:http";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app";
import { backfillSearchText } from "../src/bank/search-text";
import { createAttempt, saveAnswers, submitAttempt } from "../src/attempts/ops";
import { questionToRow } from "../src/exams/mapping";
import { upsertTeacher } from "../src/auth/teacher";
import { randomToken, sha256Hex } from "../src/auth/tokens";
import { createStudent } from "../src/classes/students";
import type { Db } from "../src/db/client";
import * as schema from "../src/db/schema";
import { lengthGuard, prefixedStream, type BlobStore } from "../src/storage";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const localDir = process.env.TTC_LOCAL_DIR ?? join(root, ".local");
const port = Number(process.env.PORT ?? 8787);
const webDist = join(root, "apps/web/dist");

function fsStore(dir: string): BlobStore {
  const file = (key: string) => join(dir, key.replace(/[^a-zA-Z0-9._-]/g, "_"));
  const metaOf = (key: string) => file(key) + ".type";
  return {
    async put(key, body, contentType) {
      await mkdir(dir, { recursive: true });
      await writeFile(file(key), new Uint8Array(body));
      await writeFile(metaOf(key), contentType);
    },
    async get(key) {
      try {
        const data = await readFile(file(key));
        const contentType = await readFile(metaOf(key), "utf8").catch(() => "application/octet-stream");
        return {
          contentType,
          body: new ReadableStream({
            start(c) {
              c.enqueue(new Uint8Array(data));
              c.close();
            },
          }),
        };
      } catch {
        return null;
      }
    },
    async has(key) {
      return stat(file(key)).then(() => true, () => false);
    },
    // Ghi từng mẩu ra file tạm rồi đổi tên: lệch độ dài (lengthGuard) hay lỗi gì cũng xoá file tạm,
    // không để lại object, giống R2.
    async putStream(key, body, length, contentType) {
      await mkdir(dir, { recursive: true });
      const tmp = `${file(key)}.part-${process.pid}-${Date.now()}`;
      const fh = await open(tmp, "w");
      try {
        const reader = body.pipeThrough(lengthGuard(length).stream).getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          await fh.write(value);
        }
        await fh.close();
        await rename(tmp, file(key));
        await writeFile(metaOf(key), contentType);
      } catch (e) {
        await fh.close().catch(() => {});
        await rm(tmp, { force: true });
        throw e;
      }
    },
    async putPeeked(key, peeked, length, contentType) {
      await this.putStream(key, prefixedStream(peeked), length, contentType);
    },
    async delete(key) {
      await rm(file(key), { force: true });
      await rm(metaOf(key), { force: true });
    },
  };
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon",
  ".mjs": "text/javascript", ".zip": "application/zip", ".md": "text/markdown; charset=utf-8",
};

async function serveStatic(pathname: string): Promise<Response | null> {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  const target = join(webDist, clean);
  if (!target.startsWith(webDist)) return null;
  for (const p of [target, join(webDist, "index.html")]) {
    try {
      if ((await stat(p)).isFile()) {
        return new Response(new Uint8Array(await readFile(p)), {
          headers: {
            "content-type": MIME[extname(p)] ?? "application/octet-stream",
            // Giống public/_headers trên Cloudflare: file trong /tai-ve luôn tải về.
            ...(p.startsWith(join(webDist, "tai-ve")) ? { "content-disposition": "attachment" } : {}),
          },
        });
      }
    } catch {
      /* thử đường dẫn tiếp theo (SPA fallback) */
    }
  }
  return null;
}

await mkdir(localDir, { recursive: true });
const client = new PGlite(join(localDir, "pgdata"));
const db = drizzle(client, { schema });
await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });

const backfilled = await backfillSearchText(db as unknown as Db);
if (backfilled) console.log(`Đã điền search_text cho ${backfilled} câu hỏi`);

const username = process.env.TTC_TEACHER_USER ?? "thaylong";
const password = process.env.TTC_TEACHER_PASSWORD ?? "ttc-demo-123";
const existing = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.username, username));
if (existing.length === 0) {
  // DB trống: tạo giáo viên + lớp và học sinh demo để thử luồng học sinh ngay.
  const t = await upsertTeacher(db as unknown as Db, { username, displayName: "Thầy Long", password });
  console.log(`Đã tạo tài khoản giáo viên: ${username} / ${password}`);
  const now = new Date();
  const [cls] = await db
    .insert(schema.classes)
    .values({ teacherId: t.id, name: "Luyện thi HSA K25", code: "HSA-K25", selfRegister: true, createdAt: now })
    .returning({ id: schema.classes.id });
  const s = await createStudent(
    db as unknown as Db,
    {
      name: "Học sinh Demo",
      phone: "0900000001",
      school: null,
      grade: null,
      password: "ttc-demo-123",
      mustChangePassword: false,
      classId: cls!.id,
      status: "active",
    },
    now,
  );
  console.log(`Đã tạo lớp demo HSA-K25 và học sinh ${s.username} (SĐT 0900000001) / ttc-demo-123`);
  await db.insert(schema.teacherSettings).values({
    teacherId: t.id,
    ctaTitle: "Tăng lên 40+ điểm trong 8 tuần?",
    ctaBody: "Thầy Long gọi tư vấn lộ trình riêng dựa trên bài làm này — miễn phí, không ràng buộc.",
    zaloUrl: process.env.ZALO_URL || null,
    updatedAt: now,
  });
}


// ---------------------------------------------------------------- dữ liệu demo P4 (toàn bộ là dữ liệu bịa)

const DEMO_EXAM_CODE = "demo-p4-thong-ke";
const txt = (text: string) => [{ type: "text" as const, text }];

/** Đề demo tự bịa (không phải đề thật): 5 câu, 3 chuyên đề, đủ 3 loại câu. */
function demoBundle() {
  return {
    format: "ttc-exam/v1",
    exam: { title: "Đề demo thống kê (dữ liệu bịa)", code: DEMO_EXAM_CODE, durationMinutes: 30, tags: ["demo"], scale: 10 },
    groups: [],
    questions: [
      { number: 1, type: "mcq", content: txt("Đạo hàm của hàm số $y = \\ln x$ là"), choices: [txt("$x$"), txt("$\\frac{1}{x}$"), txt("$e^x$"), txt("$\\ln x$")], answer: "B", tags: ["Mũ – logarit"], level: "NB" },
      { number: 2, type: "mcq", content: txt("Nghiệm của phương trình $2^x = 8$ là"), choices: [txt("$2$"), txt("$3$"), txt("$4$"), txt("$8$")], answer: "B", tags: ["Mũ – logarit"], level: "TH" },
      { number: 3, type: "true_false", content: txt("Cho hàm số $y = x^3 - 3x$. Xét các mệnh đề"), statements: [txt("Hàm số đồng biến trên $(1; +\\infty)$"), txt("Hàm số có 3 điểm cực trị"), txt("$y(0) = 0$"), txt("Đồ thị đi qua điểm $(1; 2)$")], answer: [true, false, true, false], tags: ["Hàm số"], level: "TH" },
      { number: 4, type: "short_answer", content: txt("Giá trị lớn nhất của $y = -x^2 + 4x$ là"), answer: "4", tags: ["Hàm số"], level: "VD" },
      { number: 5, type: "mcq", content: txt("Thể tích khối lập phương cạnh $2$ là"), choices: [txt("$4$"), txt("$6$"), txt("$8$"), txt("$12$")], answer: "C", tags: ["Hình học không gian"], level: "NB" },
    ],
  };
}

/**
 * Chỉ chạy khi giáo viên demo có lớp HSA-K25, chưa có đề `demo-p4-thong-ke` và DB hoàn toàn chưa có bài giao nào
 * (DB đang dùng thật thì đã có bài giao, không chèn gì). Tạo đề demo (đã xuất bản), 2 học sinh demo nữa,
 * hai bài giao đã đóng (40 và 10 ngày trước) kèm bài nộp, để màn thống kê có dữ liệu.
 */
async function seedDemoStats(db: Db, teacherUsername: string) {
  const [t] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.username, teacherUsername));
  if (!t) return;
  const [cls] = await db
    .select({ id: schema.classes.id })
    .from(schema.classes)
    .where(and(eq(schema.classes.teacherId, t.id), eq(schema.classes.code, "HSA-K25")));
  if (!cls) return;
  const [taken] = await db.select({ id: schema.exams.id }).from(schema.exams).where(eq(schema.exams.code, DEMO_EXAM_CODE));
  if (taken) return;
  // Chỉ seed khi DB chưa có bất kỳ bài giao nào (kể cả bài giao ẩn của link khách, của giáo viên khác).
  const [anyAssignment] = await db.select({ id: schema.assignments.id }).from(schema.assignments).limit(1);
  if (anyAssignment) return;

  const v = validateBundle(demoBundle());
  if (!v.ok) throw new Error(`demo bundle invalid: ${JSON.stringify(v.issues)}`);
  const now = new Date();
  const DAY = 86_400_000;
  const [exam] = await db
    .insert(schema.exams)
    .values({
      title: v.bundle.exam.title,
      code: DEMO_EXAM_CODE,
      tags: v.bundle.exam.tags ?? [],
      status: "published",
      source: "web",
      durationMinutes: v.bundle.exam.durationMinutes ?? null,
      scale: v.bundle.exam.scale ?? null,
      createdBy: t.id,
      createdAt: new Date(now.getTime() - 45 * DAY),
      publishedAt: new Date(now.getTime() - 45 * DAY),
    })
    .returning();
  await db.insert(schema.questions).values(v.bundle.questions.map((q) => questionToRow(q, exam!.id, null)));

  // Học sinh demo (tên, SĐT bịa). Học sinh Demo 0900000001 đã có từ lúc tạo DB.
  const roster: { id: string; plan: string[][] }[] = [];
  const wanted = [
    { phone: "0900000001", name: "Học sinh Demo", plan: [["A", "B", "TFTT", "3", "C"], ["B", "B", "TFTF", "4", "C"]] },
    { phone: "0900000002", name: "Học sinh Demo Hai", plan: [["B", "A", "TTTT", "4", "C"], ["B", "B", "TFTF", "", "A"]] },
    { phone: "0900000003", name: "Học sinh Demo Ba", plan: [["C", "D", "FFFF", "2", "B"], ["B", "C", "TFFF", "-4", "C"]] },
  ];
  for (const w of wanted) {
    const [u] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.phone, w.phone));
    let id = u?.id;
    if (!id) {
      id = (await createStudent(db, { name: w.name, phone: w.phone, school: null, grade: null, password: "ttc-demo-123", mustChangePassword: false, classId: cls.id, status: "active" }, now)).id;
    } else {
      await db.insert(schema.classMembers).values({ classId: cls.id, userId: id, status: "active", requestedAt: now, decidedAt: now }).onConflictDoNothing();
    }
    roster.push({ id, plan: w.plan });
  }

  const rand = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
  for (const [k, daysAgo] of [40, 10].entries()) {
    const opensAt = new Date(now.getTime() - daysAgo * DAY);
    const [asg] = await db
      .insert(schema.assignments)
      .values({
        examId: exam!.id,
        teacherId: t.id,
        mode: "test",
        durationMinutes: 30,
        opensAt,
        dueAt: new Date(opensAt.getTime() + 3 * DAY),
        maxAttempts: 1,
        reveal: "after_due",
        createdAt: opensAt,
      })
      .returning();
    await db.insert(schema.assignmentTargets).values({ assignmentId: asg!.id, classId: cls.id });
    for (const [i, r] of roster.entries()) {
      const p = r.plan[k]!;
      const startedAt = new Date(opensAt.getTime() + (60 + i * 7) * 60_000);
      const attemptId = await createAttempt(db, asg!, { studentId: r.id }, 1, startedAt, rand);
      const tf = (s: string) => [...s].map((ch) => ch === "T");
      const answers = [
        { number: 1, response: { choice: p[0] } },
        { number: 2, response: { choice: p[1] } },
        { number: 3, response: { tf: tf(p[2]!) } },
        ...(p[3] ? [{ number: 4, response: { text: p[3] } }] : []),
        { number: 5, response: { choice: p[4] } },
      ];
      const [a] = await db.select().from(schema.attempts).where(eq(schema.attempts.id, attemptId));
      const saved = await saveAnswers(db, a!, { answers }, startedAt);
      if (!("ok" in saved)) throw new Error(`demo answers rejected: ${JSON.stringify(saved)}`);
      const [a2] = await db.select().from(schema.attempts).where(eq(schema.attempts.id, attemptId));
      await submitAttempt(db, a2!, new Date(startedAt.getTime() + 18 * 60_000));
    }
  }
  console.log(`Đã tạo đề demo "${exam!.title}" và 6 bài nộp demo (thống kê có dữ liệu)`);
}

/** PDF 1 trang hợp lệ (bảng xref tính đúng offset), chữ ASCII; dùng làm tài liệu demo. */
function demoPdf(text: string): Uint8Array {
  const esc = text.replace(/[\\()]/g, (c) => `\\${c}`);
  const stream = `BT /F1 20 Tf 60 760 Td (${esc}) Tj 0 -30 Td /F1 12 Tf (TTC - tai lieu demo, du lieu bia) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out); // toàn ASCII: độ dài chuỗi = số byte
}

/** Khi DB chưa có tài liệu nào: 1 PDF demo cho lớp HSA-K25 (hoặc "Mọi học sinh" nếu không có lớp) và 1 video công khai. */
async function seedDemoDocuments(db: Db, store: BlobStore, teacherUsername: string) {
  const [any] = await db.select({ id: schema.documents.id }).from(schema.documents).limit(1);
  if (any) return;
  const [t] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.username, teacherUsername));
  if (!t) return;
  const [cls] = await db
    .select({ id: schema.classes.id })
    .from(schema.classes)
    .where(and(eq(schema.classes.teacherId, t.id), eq(schema.classes.code, "HSA-K25")));
  const now = new Date();
  const pdf = demoPdf("Tong hop cong thuc mu - logarit");
  const key = `documents/${crypto.randomUUID()}.pdf`;
  await store.put(key, pdf.buffer as ArrayBuffer, "application/pdf");
  const [pdfDoc] = await db
    .insert(schema.documents)
    .values({
      teacherId: t.id,
      title: "Tổng hợp công thức mũ – logarit",
      category: "Công thức",
      kind: "pdf",
      r2Key: key,
      bytes: pdf.length,
      pageCount: 1,
      visibility: cls ? "class" : "students",
      classId: null,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.documents.id });
  if (cls && pdfDoc) {
    await db.insert(schema.documentClasses).values({ documentId: pdfDoc.id, classId: cls.id }).onConflictDoNothing();
  }
  await db.insert(schema.documents).values({
    teacherId: t.id,
    title: "Bài giảng: Thể tích khối chóp",
    category: "Lý thuyết",
    kind: "video",
    videoUrl: "https://youtu.be/demo",
    videoMinutes: 32,
    visibility: "public",
    classId: null,
    createdAt: now,
    updatedAt: now,
  });
  console.log("Đã tạo 2 tài liệu demo (1 PDF cho lớp HSA-K25, 1 video công khai)");
}

/**
 * Mỗi lần khởi động: giáo viên demo có đề đã xuất bản (có thời gian làm) mà chưa có link khách nào
 * thì tạo link công khai "Link demo" (mã `demo-khach`, hết hạn sau 30 ngày) kèm 2 khách demo (dữ liệu bịa).
 */
async function seedDemoGuestLink(db: Db, teacherUsername: string) {
  const [t] = await db
    .select({ id: schema.users.id, displayName: schema.users.displayName })
    .from(schema.users)
    .where(eq(schema.users.username, teacherUsername));
  if (!t) return;
  const [anyLink] = await db.select({ id: schema.guestLinks.id }).from(schema.guestLinks).where(eq(schema.guestLinks.teacherId, t.id)).limit(1);
  if (anyLink) return;
  const [exam] = await db
    .select()
    .from(schema.exams)
    .where(and(eq(schema.exams.createdBy, t.id), eq(schema.exams.status, "published"), isNotNull(schema.exams.durationMinutes)))
    .orderBy(desc(schema.exams.createdAt))
    .limit(1);
  if (!exam) return;
  const [taken] = await db.select({ id: schema.guestLinks.id }).from(schema.guestLinks).where(eq(schema.guestLinks.code, "demo-khach")).limit(1);
  if (taken) return;

  const now = new Date();
  const rand = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
  const [asg] = await db
    .insert(schema.assignments)
    .values({
      examId: exam.id,
      teacherId: t.id,
      mode: "test",
      durationMinutes: exam.durationMinutes,
      opensAt: now,
      dueAt: null,
      maxAttempts: null,
      shuffleQuestions: true,
      shuffleChoices: true,
      reveal: "never",
      audience: "guests",
    })
    .returning();
  const [link] = await db
    .insert(schema.guestLinks)
    .values({
      teacherId: t.id,
      assignmentId: asg!.id,
      name: "Link demo",
      code: "demo-khach",
      kind: "public",
      showAnswers: false,
      expiresAt: new Date(now.getTime() + 30 * 86_400_000),
      createdAt: now,
    })
    .returning({ id: schema.guestLinks.id });

  // Hai khách demo (tên, SĐT bịa): một người đã nộp và muốn tư vấn, một người mới bắt đầu.
  const demo = [
    { name: "Khách Demo Một", phone: "0900000101", grade: "12", school: "THPT Demo", src: "fb", submit: true },
    { name: "Khách Demo Hai", phone: "0900000102", grade: "11", school: null, src: null, submit: false },
  ];
  for (const d of demo) {
    const [g] = await db
      .insert(schema.guests)
      .values({
        linkId: link!.id,
        teacherId: t.id,
        name: d.name,
        phone: d.phone,
        grade: d.grade,
        school: d.school,
        src: d.src,
        consentAt: now,
        consentText: consentText(t.displayName),
        status: d.submit ? "wants_callback" : "new",
        callbackRequestedAt: d.submit ? now : null,
        resumeTokenHash: await sha256Hex(randomToken(32)),
        createdAt: now,
      })
      .returning({ id: schema.guests.id });
    const attemptId = await createAttempt(db, asg!, { guestId: g!.id }, 1, now, rand);
    if (d.submit) {
      const [a] = await db.select().from(schema.attempts).where(eq(schema.attempts.id, attemptId));
      await submitAttempt(db, a!, now);
    }
  }
  console.log(`Đã tạo link khách demo (đề "${exam.title}") và 2 khách demo: http://localhost:${port}/k/demo-khach`);
}

const blobs = fsStore(join(localDir, "blobs"));
await seedDemoStats(db as unknown as Db, username);
await seedDemoDocuments(db as unknown as Db, blobs, username);
await seedDemoGuestLink(db as unknown as Db, username);

const app = createApp({
  db: db as unknown as Db,
  blobs,
  config: {
    zaloUrl: process.env.ZALO_URL || null,
    // Thử Turnstile ở local bằng khoá thử công khai của Cloudflare; bỏ trống thì tắt.
    turnstile:
      process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET
        ? { siteKey: process.env.TURNSTILE_SITE_KEY, secret: process.env.TURNSTILE_SECRET }
        : null,
  },
  ai: {
    keysSecret: process.env.AI_KEYS_SECRET ?? null,
    publicOrigin: process.env.PUBLIC_ORIGIN ?? null,
    fetch: (i, n) => globalThis.fetch(i, n),
  },
});

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const hasBody = !["GET", "HEAD"].includes(req.method ?? "GET");
    const request = new Request(url, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: hasBody && chunks.length ? Buffer.concat(chunks) : undefined,
    });
    const response = url.pathname.startsWith("/api/")
      ? await app.fetch(request)
      : ((await serveStatic(url.pathname)) ??
        new Response("Chưa build web. Chạy: pnpm --filter @ttc/web build (hoặc pnpm dev để dùng Vite).", { status: 404 }));
    const headers: Record<string, string | string[]> = {};
    response.headers.forEach((v, k) => {
      if (k !== "set-cookie") headers[k] = v;
    });
    // Server dev chỉ chạy HTTP: bỏ cờ Secure để điện thoại mở bằng http://<IP LAN> vẫn giữ được phiên
    // (trình duyệt chỉ miễn Secure cho localhost). Worker thật vẫn đặt Secure.
    const cookies = response.headers.getSetCookie().map((c) => c.replace(/;\s*Secure/gi, ""));
    if (cookies.length) headers["set-cookie"] = cookies;
    res.writeHead(response.status, headers);
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "internal_error" }));
  }
}).listen(port, () => {
  console.log(`TTC local: http://localhost:${port}  (dữ liệu: ${localDir})`);
});
