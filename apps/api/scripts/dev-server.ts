// Server dev local, không cần Neon/Cloudflare/Docker: PGlite lưu ở .local/pgdata, ảnh lưu ở .local/blobs.
// Chạy: pnpm --filter @ttc/api dev   (API: http://localhost:8787, đã phục vụ luôn apps/web/dist nếu đã build)
import { PGlite } from "@electric-sql/pglite";
import { consentText } from "@ttc/core";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createServer } from "node:http";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app";
import { backfillSearchText } from "../src/bank/search-text";
import { createAttempt, submitAttempt } from "../src/attempts/ops";
import { upsertTeacher } from "../src/auth/teacher";
import { randomToken, sha256Hex } from "../src/auth/tokens";
import { createStudent } from "../src/classes/students";
import type { Db } from "../src/db/client";
import * as schema from "../src/db/schema";
import { lengthGuard, type BlobStore } from "../src/storage";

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
    async delete(key) {
      await rm(file(key), { force: true });
      await rm(metaOf(key), { force: true });
    },
  };
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon",
};

async function serveStatic(pathname: string): Promise<Response | null> {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  const target = join(webDist, clean);
  if (!target.startsWith(webDist)) return null;
  for (const p of [target, join(webDist, "index.html")]) {
    try {
      if ((await stat(p)).isFile()) {
        return new Response(new Uint8Array(await readFile(p)), {
          headers: { "content-type": MIME[extname(p)] ?? "application/octet-stream" },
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

await seedDemoGuestLink(db as unknown as Db, username);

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

const app = createApp({
  db: db as unknown as Db,
  blobs: fsStore(join(localDir, "blobs")),
  config: { zaloUrl: process.env.ZALO_URL || null },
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
      body: hasBody ? Buffer.concat(chunks) : undefined,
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
