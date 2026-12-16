import { Hono } from "hono";
import type { AppEnv } from "./auth/middleware";
import type { Db } from "./db/client";
import { apiKeyRoutes } from "./routes/api-keys";
import { assetRoutes } from "./routes/assets";
import { authRoutes } from "./routes/auth";
import { examRoutes } from "./routes/exams";
import { formatRoutes } from "./routes/format";
import type { BlobStore } from "./storage";

export type AppDeps = { db: Db; blobs: BlobStore; now?: () => Date };

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>().basePath("/api/v1");
  const now = deps.now ?? (() => new Date());

  app.use("*", async (c, next) => {
    c.set("db", deps.db);
    c.set("blobs", deps.blobs);
    c.set("now", now);
    await next();
  });

  app.route("/auth", authRoutes);
  app.route("/api-keys", apiKeyRoutes);
  app.route("/assets", assetRoutes);
  app.route("/format", formatRoutes);
  app.route("/exams", examRoutes);

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  });
  return app;
}

export type App = ReturnType<typeof createApp>;
