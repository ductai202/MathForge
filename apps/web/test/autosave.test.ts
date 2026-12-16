import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/lib/api";
import { createAutosaver, type AnswerPatch } from "../src/lib/autosave";

const KEY = "ttc:pending:at1";
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? "[]") as AnswerPatch[];

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("autosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("debounces and batches changes into one send", async () => {
    const send = vi.fn(async (_: AnswerPatch[]) => {});
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    expect(stored()).toEqual([{ number: 1, response: { choice: "A" } }]);
    await vi.advanceTimersByTimeAsync(1000);
    s.set({ number: 2, response: { choice: "B" } });
    s.set({ number: 1, response: { choice: "C" } });
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toHaveLength(2);
    expect(send.mock.calls[0]![0]).toContainEqual({ number: 1, response: { choice: "C" } });
    expect(send.mock.calls[0]![0]).toContainEqual({ number: 2, response: { choice: "B" } });
    expect(s.pending()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
    s.dispose();
  });

  it("merges response and flag for the same question", async () => {
    const send = vi.fn(async (_: AnswerPatch[]) => {});
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    s.set({ number: 1, flagged: true });
    expect(s.pending()).toEqual([{ number: 1, response: { choice: "A" }, flagged: true }]);
    s.dispose();
  });

  it("keeps pending in storage when send fails and retries after 5s", async () => {
    const send = vi.fn(async (_: AnswerPatch[]) => {
      throw new TypeError("Failed to fetch");
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    s.set({ number: 2, response: { choice: "B" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(send).toHaveBeenCalledTimes(1);
    expect(stored()).toHaveLength(2);
    expect(s.pending()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(4900);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(send).toHaveBeenCalledTimes(2);
    s.dispose();
  });

  it("retries on the window online event", async () => {
    let fail = true;
    const send = vi.fn(async (_: AnswerPatch[]) => {
      if (fail) throw new TypeError("Failed to fetch");
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(send).toHaveBeenCalledTimes(1);
    fail = false;
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(2);
    expect(s.pending()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
    s.dispose();
  });

  it("sends restored pending immediately on creation", async () => {
    localStorage.setItem(KEY, JSON.stringify([{ number: 3, response: { choice: "D" } }]));
    const send = vi.fn(async (_: AnswerPatch[]) => {});
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    expect(s.pending()).toEqual([{ number: 3, response: { choice: "D" } }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toEqual([{ number: 3, response: { choice: "D" } }]);
    s.dispose();
  });

  it("ignores corrupt storage", () => {
    localStorage.setItem(KEY, "{not json");
    const send = vi.fn(async (_: AnswerPatch[]) => {});
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    expect(s.pending()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    s.dispose();
  });

  it("keeps a change made while a send is in flight", async () => {
    const d = deferred();
    const send = vi.fn((_: AnswerPatch[]) => d.promise);
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    s.set({ number: 2, response: { choice: "B" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(send).toHaveBeenCalledTimes(1);
    s.set({ number: 1, response: { choice: "C" } });
    d.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.pending()).toEqual([{ number: 1, response: { choice: "C" } }]);
    expect(stored()).toEqual([{ number: 1, response: { choice: "C" } }]);
    // và lượt sau sẽ gửi nó
    send.mockImplementation(async () => {});
    await vi.advanceTimersByTimeAsync(1500);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toEqual([{ number: 1, response: { choice: "C" } }]);
    expect(s.pending()).toEqual([]);
    s.dispose();
  });

  it("flush sends now, waits for an in-flight send, and rejects on failure", async () => {
    const d = deferred();
    const send = vi.fn((_: AnswerPatch[]) => d.promise);
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    await vi.advanceTimersByTimeAsync(1500);
    s.set({ number: 2, response: { choice: "B" } });
    send.mockImplementation(async () => {});
    const f = s.flush();
    d.resolve();
    await f;
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toEqual([{ number: 2, response: { choice: "B" } }]);
    expect(s.pending()).toEqual([]);

    send.mockImplementation(async () => {
      throw new TypeError("offline");
    });
    s.set({ number: 3, response: { text: "1" } });
    await expect(s.flush()).rejects.toThrow("offline");
    expect(s.pending()).toHaveLength(1);
    s.dispose();
  });

  it("reports status", async () => {
    const statuses: string[] = [];
    let fail = false;
    const send = vi.fn(async (_: AnswerPatch[]) => {
      if (fail) throw new TypeError("x");
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage, onStatus: (st) => statuses.push(st) });
    s.set({ number: 1, response: { choice: "A" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(statuses.at(-1)).toBe("saved");
    expect(statuses).toContain("saving");
    fail = true;
    s.set({ number: 1, response: { choice: "B" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(statuses.at(-1)).toBe("error");
    s.dispose();
  });

  it("dispose stops retries", async () => {
    const send = vi.fn(async (_: AnswerPatch[]) => {
      throw new TypeError("x");
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    await vi.advanceTimersByTimeAsync(1500);
    s.dispose();
    await vi.advanceTimersByTimeAsync(20_000);
    window.dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(stored()).toHaveLength(1);
  });
  it("a disposed saver never touches storage when its in-flight send finishes", async () => {
    const d = deferred();
    const a = createAutosaver({ attemptId: "at1", send: vi.fn((_: AnswerPatch[]) => d.promise), storage: localStorage });
    a.set({ number: 1, response: { choice: "A" } });
    await vi.advanceTimersByTimeAsync(1500);
    a.dispose();
    const b = createAutosaver({ attemptId: "at1", send: vi.fn(() => new Promise<void>(() => {})), storage: localStorage });
    b.set({ number: 1, response: { choice: "B" } });
    d.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(stored()).toEqual([{ number: 1, response: { choice: "B" } }]);
    b.dispose();
  });

  it("drops invalid restored patches and keeps valid ones", async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify([
        { number: 1.5, response: { choice: "A" } },
        { number: 2, response: { choice: "Z" } },
        { number: 3, response: { tf: [true, false] } },
        { number: 4, response: { text: 5 } },
        { number: 5, flagged: "yes" },
        { number: 6 },
        null,
        "x",
        { number: 7, response: { choice: "D" }, flagged: true },
        { number: 8, response: null },
        { number: 9, response: { tf: [true, null, false, true] } },
      ]),
    );
    const send = vi.fn(async (_: AnswerPatch[]) => {});
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    expect(s.pending().map((p) => p.number).sort()).toEqual([7, 8, 9]);
    s.dispose();
  });

  it("drops a batch the server rejects with 400 and does not retry it", async () => {
    const send = vi.fn(async (_: AnswerPatch[]) => {
      throw new ApiError(400, "invalid_body");
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(send).toHaveBeenCalledTimes(1);
    expect(s.pending()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
    await vi.advanceTimersByTimeAsync(20000);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(s.flush()).resolves.toBeUndefined();
    s.dispose();
  });

  it("keeps retrying on 5xx", async () => {
    const send = vi.fn(async (_: AnswerPatch[]) => {
      throw new ApiError(503, "unavailable");
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    await vi.advanceTimersByTimeAsync(1500);
    await vi.advanceTimersByTimeAsync(5000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(stored()).toHaveLength(1);
    s.dispose();
  });

  it("on a 400 batch resends entries one by one: valid delivered, invalid dropped", async () => {
    const delivered: AnswerPatch[][] = [];
    const send = vi.fn(async (list: AnswerPatch[]) => {
      if (list.some((p) => p.number === 2)) throw new ApiError(400, "invalid_body");
      delivered.push(list);
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    s.set({ number: 2, response: { choice: "B" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(delivered).toEqual([[{ number: 1, response: { choice: "A" } }]]);
    expect(s.pending()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
    await vi.advanceTimersByTimeAsync(20000);
    expect(delivered).toHaveLength(1);
    s.dispose();
  });

  it("drops a practice entry the server rejects with 409 already_checked and does not retry forever", async () => {
    const delivered: AnswerPatch[][] = [];
    const send = vi.fn(async (list: AnswerPatch[]) => {
      if (list.some((p) => p.number === 2)) throw new ApiError(409, "already_checked");
      delivered.push(list);
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    s.set({ number: 2, response: { choice: "B" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(delivered).toEqual([[{ number: 1, response: { choice: "A" } }]]);
    expect(s.pending()).toEqual([]);
    await vi.advanceTimersByTimeAsync(20000);
    expect(send).toHaveBeenCalledTimes(3);
    await expect(s.flush()).resolves.toBeUndefined();
    s.dispose();
  });

  it("keeps entries pending when a per-entry resend hits 5xx", async () => {
    let phase = 0;
    const send = vi.fn(async (list: AnswerPatch[]) => {
      if (list.length > 1) throw new ApiError(400, "invalid_body");
      if (phase === 0 && list[0]!.number === 2) {
        phase = 1;
        throw new ApiError(503, "x");
      }
    });
    const s = createAutosaver({ attemptId: "at1", send, storage: localStorage });
    s.set({ number: 1, response: { choice: "A" } });
    s.set({ number: 2, response: { choice: "B" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(s.pending()).toEqual([{ number: 2, response: { choice: "B" } }]);
    expect(stored()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.pending()).toEqual([]);
    s.dispose();
  });

  it("rejects restored patches that break server rules", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify([
        { number: 1, response: { text: "x".repeat(201) } },
        { number: 2, response: { choice: "A", text: "x" } },
        { number: 3, response: { text: "x".repeat(200) } },
      ]),
    );
    const s = createAutosaver({ attemptId: "at1", send: vi.fn(() => new Promise<void>(() => {})), storage: localStorage });
    expect(s.pending().map((p) => p.number)).toEqual([3]);
    s.dispose();
  });
});
