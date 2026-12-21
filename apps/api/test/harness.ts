import { createApp, type AppDeps } from "../src/app";
import type { Db } from "../src/db/client";
import { memoryStore } from "../src/storage";
import { createTestDb, j, seedUser } from "./helpers";

export type Opts = {
  cookie?: string;
  key?: string;
  body?: unknown;
  raw?: BodyInit;
  type?: string;
  headers?: Record<string, string>;
};

export async function createHarness(deps: { config?: AppDeps["config"]; rand?: AppDeps["rand"]; ai?: AppDeps["ai"] } = {}) {
  const db = await createTestDb();
  const blobs = memoryStore();
  const clock = { now: new Date("2026-12-16T10:00:00Z") };
  const app = createApp({ db, blobs, now: () => clock.now, config: deps.config, rand: deps.rand, ai: deps.ai });

  const req = (method: string, path: string, o: Opts = {}) => {
    const headers: Record<string, string> = { ...o.headers };
    if (o.cookie) headers.cookie = o.cookie;
    if (o.key) headers.authorization = `Bearer ${o.key}`;
    let body: BodyInit | undefined;
    if (o.raw !== undefined) {
      body = o.raw;
      if (o.type) headers["content-type"] = o.type;
    } else if (o.body !== undefined) {
      body = JSON.stringify(o.body);
      headers["content-type"] = "application/json";
    }
    return app.request(`/api/v1${path}`, { method, headers, body });
  };

  async function login(opts: Parameters<typeof seedUser>[1] = {}) {
    const u = await seedUser(db, opts);
    const res = await req("POST", "/auth/login", { body: { username: u.username, password: u.password } });
    const token = /ttc_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")![1]!;
    return { ...u, cookie: `ttc_session=${token}` };
  }

  async function loginWith(username: string, password: string) {
    const res = await req("POST", "/auth/login", { body: { username, password } });
    const token = /ttc_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")![1]!;
    return `ttc_session=${token}`;
  }

  async function makeKey(cookie: string, name = "test") {
    return (await j(await req("POST", "/api-keys", { cookie, body: { name } }))).key as string;
  }

  async function upload(o: { cookie?: string; key?: string }, bytes: Uint8Array, type = "image/png") {
    const res = await req("PUT", "/assets", { ...o, raw: bytes as BodyInit, type });
    return { res, body: await j(res) };
  }

  return { db, blobs, clock, app, req, login, loginWith, makeKey, upload };
}
export type Harness = Awaited<ReturnType<typeof createHarness>>;

/** Cookie `ttc_guest=…` (dạng gửi lại trong header `cookie`) lấy từ `set-cookie` của response. */
export function guestCookie(res: Response): string {
  const m = /ttc_guest=([^;]+)/.exec(res.headers.get("set-cookie") ?? "");
  if (!m) throw new Error("no ttc_guest cookie in response");
  return `ttc_guest=${m[1]}`;
}

/** Mọi tên khoá có trong một giá trị JSON (duyệt đệ quy). */
export function deepKeys(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) for (const x of v) deepKeys(x, out);
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      deepKeys(x, out);
    }
  }
  return out;
}

/** PNG giả nhưng khác nhau theo `seed` (nội dung byte khác -> sha256 khác). */
export function fakePng(seed = 1): Uint8Array {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed & 255, (seed >> 8) & 255, 1, 2, 3]);
}

const text = (t: string) => ({ type: "text" as const, text: t });

/** Bundle hợp lệ: 1 mcq (có nhóm + ảnh), 1 true_false, 1 short_answer. */
export function makeBundle(code: string, imageId?: string, extra: Record<string, unknown> = {}) {
  const img = imageId ? [{ type: "image" as const, src: `asset:${imageId}`, alt: "hình" }] : [];
  return {
    format: "ttc-exam/v1",
    exam: { title: `Đề ${code}`, code, durationMinutes: 90, tags: ["hsa"], description: "mô tả", scale: 10, ...extra },
    groups: [{ id: "g1", content: [text("Đọc đoạn sau"), ...img] }],
    questions: [
      {
        number: 1,
        type: "mcq",
        groupId: "g1",
        content: [text("Tính $1+1$"), ...img],
        choices: [[text("$1$")], [text("$2$")], [text("$3$")], [text("$4$")]],
        answer: "B",
        solution: [text("Cộng hai số")],
        tags: ["dai-so"],
        level: "NB",
        points: 1,
      },
      {
        number: 2,
        type: "true_false",
        content: [text("Xét các mệnh đề")],
        statements: [[text("a")], [text("b")], [text("c")], [text("d")]],
        answer: [true, false, true, false],
        tags: [],
      },
      { number: 3, type: "short_answer", content: [text("Tìm $x$")], answer: "-3", accept: ["−3"], videoUrl: "https://youtu.be/x", tags: ["can-kiem-tra"] },
    ],
  };
}
