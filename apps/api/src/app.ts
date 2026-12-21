import { Hono } from "hono";
import type { TurnstileConfig } from "./auth/turnstile";
import type { AppEnv } from "./auth/middleware";
import type { Db } from "./db/client";
import { cryptoRand } from "./attempts/shuffle";
import { bankRoutes } from "./routes/bank";
import { attemptRoutes } from "./routes/attempts";
import { assignmentRoutes } from "./routes/assignments";
import { apiKeyRoutes } from "./routes/api-keys";
import { assetRoutes } from "./routes/assets";
import { authRoutes } from "./routes/auth";
import { catalogRoutes } from "./routes/catalog";
import { classRoutes } from "./routes/classes";
import { documentRoutes } from "./routes/documents";
import { essayRoutes } from "./routes/essays";
import { essayImageRoutes } from "./routes/essay-images";
import { meRoutes } from "./routes/me";
import { publicRoutes } from "./routes/public";
import { aiSettingsRoutes } from "./routes/ai-settings";
import { teacherRoutes } from "./routes/teacher";
import { studentRoutes } from "./routes/students";
import { examRoutes } from "./routes/exams";
import { formatRoutes } from "./routes/format";
import { guestLinkRoutes } from "./routes/guest-links";
import { guestPublicRoutes } from "./routes/guest-public";
import { settingsRoutes } from "./routes/settings";
import { guestRoutes } from "./routes/guests";
import { requestGuard, rejectNul, securityHeaders } from "./guards";
import { aiSecrets, type AiContext } from "./grading/secrets";
import type { BlobStore } from "./storage";
import { isInvalidInputError } from "./util";

export type AppDeps = {
  db: Db;
  blobs: BlobStore;
  now?: () => Date;
  /** Mặc định lấy từ `crypto.getRandomValues`; test tiêm vào để cố định kết quả trộn. */
  rand?: () => number;
  config?: { zaloUrl?: string | null; turnstile?: TurnstileConfig | null };
  /** AI chấm bài tự luận. Thiếu `keysSecret` (hoặc < 32 ký tự) thì AI và URL ảnh ký tắt hẳn, chấm tay vẫn chạy. */
  ai?: { keysSecret: string | null; publicOrigin: string | null; fetch?: typeof fetch; maxRetries?: number };
};

let warnedNoAiSecret = false;

function aiContext(ai: AppDeps["ai"]): AiContext {
  const secrets = aiSecrets(ai?.keysSecret);
  if (ai && !secrets && !warnedNoAiSecret) {
    warnedNoAiSecret = true;
    console.warn("ai_secret_missing");
  }
  return {
    secrets,
    publicOrigin: ai?.publicOrigin ?? null,
    // Không có fetch tiêm vào thì không gọi mạng được (test không bao giờ chạm mạng); `index.ts` truyền `globalThis.fetch`.
    fetch: ai?.fetch ?? (() => Promise.reject(new TypeError("ai fetch not configured"))),
    maxRetries: ai?.maxRetries ?? 1,
  };
}

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>().basePath("/api/v1");
  const now = deps.now ?? (() => new Date());
  const rand = deps.rand ?? cryptoRand;
  const ai = aiContext(deps.ai);

  app.use("*", securityHeaders);
  app.use("*", rejectNul);
  app.use("*", requestGuard);
  app.use("*", async (c, next) => {
    c.set("db", deps.db);
    c.set("blobs", deps.blobs);
    c.set("now", now);
    c.set("rand", rand);
    c.set("ai", ai);
    c.set("config", { zaloUrl: deps.config?.zaloUrl ?? null, turnstile: deps.config?.turnstile ?? null });
    await next();
  });

  app.route("/auth", authRoutes);
  app.route("/api-keys", apiKeyRoutes);
  app.route("/assets", assetRoutes);
  app.route("/format", formatRoutes);
  app.route("/exams", examRoutes);
  app.route("/classes", classRoutes);
  app.route("/catalog", catalogRoutes);
  app.route("/assignments", assignmentRoutes);
  app.route("/bank", bankRoutes);
  app.route("/documents", documentRoutes);
  app.route("/students", studentRoutes);
  app.route("/public/k", guestPublicRoutes);
  app.route("/public", publicRoutes);
  app.route("/me", meRoutes);
  app.route("/attempts", attemptRoutes);
  app.route("/essay-images", essayImageRoutes);
  app.route("/teacher/guests", guestRoutes);
  app.route("/teacher/essays", essayRoutes);
  app.route("/teacher/ai", aiSettingsRoutes);
  app.route("/teacher/settings", settingsRoutes);
  app.route("/teacher", teacherRoutes);
  app.route("/guest-links", guestLinkRoutes);

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((err, c) => {
    // Dữ liệu người dùng làm Postgres từ chối (NUL, tràn số, ngày sai...) là lỗi 400, không phải 500.
    if (isInvalidInputError(err)) {
      console.warn("invalid_input", c.req.method, c.req.path, err); // có thể là lỗi của server (vd. chuỗi không phải uuid vào cột uuid)
      return c.json({ error: "invalid_input" }, 400);
    }
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  });
  return app;
}

export type App = ReturnType<typeof createApp>;
