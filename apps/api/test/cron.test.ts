import { describe, expect, it, vi } from "vitest";
import { warmDb } from "../src/cron";
import { memoryStore } from "../src/storage";
import { createWorker } from "../src/worker";
import { createTestDb } from "./helpers";

const ctx = () => {
  const pending: Promise<unknown>[] = [];
  return { waitUntil: (p: Promise<unknown>) => void pending.push(p), settle: () => Promise.all(pending) };
};

describe("warmDb", () => {
  it("runs select 1 without throwing", async () => {
    await expect(warmDb(await createTestDb())).resolves.toBeUndefined();
  });
});

describe("worker", () => {
  async function setup(over: { warm?: () => Promise<void> } = {}) {
    const db = await createTestDb();
    const close = vi.fn(async () => {});
    const connect = vi.fn(() => ({ db, close }));
    const worker = createWorker<{}>({ connect, store: () => memoryStore(), warm: over.warm as never });
    return { worker, connect, close };
  }

  it("scheduled warms the db exactly once and closes the connection", async () => {
    const warm = vi.fn(async () => {});
    const { worker, connect, close } = await setup({ warm });
    const c = ctx();
    await worker.scheduled({}, {}, c);
    await c.settle();
    expect(warm).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("scheduled swallows a failing warm-up but still closes", async () => {
    const warm = vi.fn(async () => {
      throw new Error("neon asleep");
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { worker, close } = await setup({ warm });
    const c = ctx();
    await worker.scheduled({}, {}, c);
    await expect(c.settle()).resolves.toBeDefined();
    expect(close).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("routes /api/* through the app and closes the connection after", async () => {
    const { worker, close } = await setup();
    const c = ctx();
    const res = await worker.fetch(new Request("https://x.test/api/v1/format/schema"), {}, c);
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain("ttc-exam/v1");
    await c.settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("returns json 404 for non-api paths without opening a connection", async () => {
    const { worker, connect } = await setup();
    const res = await worker.fetch(new Request("https://x.test/teacher/exams"), {}, ctx());
    expect(res.status).toBe(404);
    expect(connect).not.toHaveBeenCalled();
  });

  it("closes the connection even when the app throws", async () => {
    const { worker, close } = await setup();
    const c = ctx();
    const res = await worker.fetch(new Request("https://x.test/api/v1/exams/not-a-uuid"), {}, c);
    expect([401, 404]).toContain(res.status);
    await c.settle();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
