// Server dev local, không cần Neon/Cloudflare/Docker: PGlite lưu ở .local/pgdata, ảnh lưu ở .local/blobs.
// Chạy: pnpm --filter @ttc/api dev   (API: http://localhost:8787, đã phục vụ luôn apps/web/dist nếu đã build)
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createServer } from "node:http";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app";
import { upsertTeacher } from "../src/auth/teacher";
import { createStudent } from "../src/classes/students";
import type { Db } from "../src/db/client";
import * as schema from "../src/db/schema";
import type { BlobStore } from "../src/storage";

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
