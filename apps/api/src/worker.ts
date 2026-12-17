import { createApp } from "./app";
import { warmDb } from "./cron";
import type { DbHandle } from "./db/client";
import type { BlobStore } from "./storage";

export type WorkerDeps<E> = {
  connect: (env: E) => DbHandle;
  store: (env: E) => BlobStore;
  /** Cấu hình công khai (vd link Zalo) lấy từ env. */
  config?: (env: E) => { zaloUrl?: string | null };
  warm?: typeof warmDb;
};

type Ctx = { waitUntil(p: Promise<unknown>): void };

/**
 * Worker: chỉ các request `/api/*` đi qua Hono. Các đường dẫn khác do static assets xử lý
 * (xem `run_worker_first` trong wrangler.jsonc); nếu lọt tới đây thì trả 404.
 */
export function createWorker<E>(deps: WorkerDeps<E>) {
  return {
    async fetch(req: Request, env: E, ctx: Ctx): Promise<Response> {
      const url = new URL(req.url);
      if (!url.pathname.startsWith("/api/")) {
        return new Response(JSON.stringify({ error: "not_found" }), {
          status: 404,
          headers: { "content-type": "application/json" },
        });
      }
      const handle = deps.connect(env);
      try {
        const app = createApp({ db: handle.db, blobs: deps.store(env), config: deps.config?.(env) });
        return await app.fetch(req);
      } finally {
        ctx.waitUntil(handle.close().catch(() => {}));
      }
    },

    async scheduled(_evt: unknown, env: E, ctx: Ctx): Promise<void> {
      const handle = deps.connect(env);
      const warm = deps.warm ?? warmDb;
      ctx.waitUntil(
        warm(handle.db)
          .catch((e) => console.error("warm-up failed", e))
          .finally(() => handle.close().catch(() => {})),
      );
    },
  };
}
