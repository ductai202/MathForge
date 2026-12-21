import { createApp, type AppDeps } from "./app";
import { finalizeExpired } from "./attempts/finalize";
import { readWakeSchedule, saveWakeSchedule, shouldWake, warmDb } from "./cron";
import type { DbHandle } from "./db/client";
import type { BlobStore } from "./storage";

export type WorkerDeps<E> = {
  connect: (env: E) => DbHandle;
  store: (env: E) => BlobStore;
  /** Cấu hình công khai (vd link Zalo) lấy từ env. */
  config?: (env: E) => NonNullable<AppDeps["config"]>;
  ai?: (env: E) => NonNullable<AppDeps["ai"]>;
  warm?: typeof warmDb;
  now?: () => Date;
};

/** Số lượt quá hạn tối đa mà một lần cron (đã đánh thức DB) chốt. */
export const CRON_FINALIZE_BATCH = 100;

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
        const app = createApp({ db: handle.db, blobs: deps.store(env), config: deps.config?.(env), ai: deps.ai?.(env) });
        return await app.fetch(req);
      } finally {
        ctx.waitUntil(handle.close().catch(() => {}));
      }
    },

    // `await` giữ lượt cron sống đến khi xong (runScheduled không bao giờ ném), nên không cần `ctx.waitUntil`.
    async scheduled(evt: { scheduledTime?: number }, env: E, _ctx?: Ctx): Promise<void> {
      await runScheduled();

      /** Không bao giờ ném lỗi: lỗi chỉ được ghi log để cron không lặp lại vô ích. */
      async function runScheduled(): Promise<void> {
        let handle: DbHandle | null = null;
        try {
          const now = evt?.scheduledTime ? new Date(evt.scheduledTime) : (deps.now ?? (() => new Date()))();
          // Đọc lịch từ R2 trước; chưa cần thì không mở kết nối DB.
          const blobs = deps.store(env);
          const kind = shouldWake(now, await readWakeSchedule(blobs));
          if (!kind) return;
          handle = deps.connect(env);
          await (deps.warm ?? warmDb)(handle.db);
          if (kind === "evening") await saveWakeSchedule(handle.db, blobs, now); // tự chữa lịch
          // DB đã thức vì cron này: tiện thể chốt các bài quá hạn mà học sinh không nộp (tối đa 100 lượt, không thêm lần đánh thức nào).
          await finalizeExpired(handle.db, {}, now, CRON_FINALIZE_BATCH);
        } catch (e) {
          console.error("scheduled failed", e);
        } finally {
          await handle?.close().catch(() => {});
        }
      }
    },
  };
}
