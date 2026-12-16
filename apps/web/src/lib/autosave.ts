import type { AnswerResponse } from "@ttc/core";

export type AnswerPatch = { number: number; response?: AnswerResponse | null; flagged?: boolean };
export type SaveStatus = "saved" | "saving" | "error";

export type Autosaver = {
  /** Ghi một thay đổi; ghi xuống storage ngay, gửi sau `delayMs`. */
  set(p: AnswerPatch): void;
  /** Gửi ngay mọi thay đổi còn chờ (đợi lượt đang gửi nếu có). Reject nếu gửi lỗi; thay đổi vẫn được giữ. */
  flush(): Promise<void>;
  pending(): AnswerPatch[];
  dispose(): void;
};

export const pendingKey = (attemptId: string) => `ttc:pending:${attemptId}`;
const RETRY_MS = 5000;

function isPatch(x: unknown): x is AnswerPatch {
  return !!x && typeof x === "object" && typeof (x as { number?: unknown }).number === "number";
}

/**
 * Tự lưu câu trả lời. Phản mục tiêu: học sinh mất bài. Vì vậy:
 * - mọi thay đổi nằm trong storage cho tới khi máy chủ nhận;
 * - thay đổi sửa trong lúc đang gửi không bị xoá khi lượt gửi đó xong;
 * - gửi lỗi thì thử lại sau 5 giây và ngay khi có mạng lại (`online`).
 */
export function createAutosaver(o: {
  attemptId: string;
  send: (answers: AnswerPatch[]) => Promise<void>;
  storage: Storage;
  delayMs?: number;
  onStatus?: (s: SaveStatus) => void;
}): Autosaver {
  const key = pendingKey(o.attemptId);
  const delay = o.delayMs ?? 1500;
  const pending = new Map<number, AnswerPatch>();
  const version = new Map<number, number>();
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;
  let again = false;
  let failed = false;
  let disposed = false;
  let lastStatus: SaveStatus | null = null;

  const status = (s: SaveStatus) => {
    if (disposed || s === lastStatus) return;
    lastStatus = s;
    o.onStatus?.(s);
  };
  const currentStatus = (): SaveStatus => (failed ? "error" : pending.size || inflight ? "saving" : "saved");

  const persist = () => {
    try {
      if (pending.size) o.storage.setItem(key, JSON.stringify([...pending.values()]));
      else o.storage.removeItem(key);
    } catch {
      /* storage đầy hoặc bị chặn: vẫn giữ trong bộ nhớ */
    }
  };

  const bump = (n: number) => version.set(n, (version.get(n) ?? 0) + 1);

  const clearDebounce = () => {
    if (debounce) clearTimeout(debounce);
    debounce = null;
  };
  const clearRetry = () => {
    if (retry) clearTimeout(retry);
    retry = null;
  };

  /** Một lượt gửi mọi thứ đang chờ. Lỗi thì lên lịch thử lại rồi throw. */
  const sendOnce = (): Promise<void> => {
    const batch = [...pending.values()].map((p) => ({ ...p }));
    const sentVersions = new Map(batch.map((p) => [p.number, version.get(p.number) ?? 0]));
    status("saving");
    const p = (async () => {
      try {
        // Qua một microtask để `inflight` luôn được gán trước khi lượt gửi kết thúc (kể cả khi send throw đồng bộ).
        await Promise.resolve().then(() => o.send(batch));
      } catch (e) {
        if (!disposed) {
          failed = true;
          status("error");
          if (!retry) retry = setTimeout(trigger, RETRY_MS);
        }
        throw e;
      } finally {
        inflight = null;
      }
      // Chỉ xoá đúng các mục đã gửi mà chưa bị sửa lại trong lúc gửi.
      for (const [n, v] of sentVersions) if ((version.get(n) ?? 0) === v) pending.delete(n);
      persist();
      failed = false;
      clearRetry();
      if (disposed) return;
      if (again) {
        again = false;
        if (pending.size) trigger();
      }
      status(currentStatus());
    })();
    inflight = p;
    return p;
  };

  function trigger() {
    clearDebounce();
    clearRetry();
    if (disposed) return;
    if (inflight) {
      again = true;
      return;
    }
    if (!pending.size) {
      status(currentStatus());
      return;
    }
    sendOnce().catch(() => {});
  }

  const onOnline = () => trigger();
  if (typeof window !== "undefined") window.addEventListener("online", onOnline);

  // Khôi phục thay đổi chưa gửi của lần trước và gửi ngay.
  try {
    const raw = o.storage.getItem(key);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) for (const p of list) if (isPatch(p)) pending.set(p.number, p);
  } catch {
    /* dữ liệu hỏng: bỏ qua */
  }
  if (pending.size) trigger();

  return {
    set(p) {
      if (disposed) return;
      const cur: AnswerPatch = { ...(pending.get(p.number) ?? { number: p.number }) };
      if ("response" in p) cur.response = p.response;
      if ("flagged" in p) cur.flagged = p.flagged;
      pending.set(p.number, cur);
      bump(p.number);
      persist();
      if (!failed) status("saving");
      clearDebounce();
      debounce = setTimeout(trigger, delay);
    },
    async flush() {
      clearDebounce();
      clearRetry();
      for (;;) {
        if (inflight) {
          try {
            await inflight;
          } catch {
            /* thử lại ngay bên dưới */
          }
          continue;
        }
        if (!pending.size) return;
        await sendOnce();
      }
    },
    pending: () => [...pending.values()].map((p) => ({ ...p })),
    dispose() {
      disposed = true;
      clearDebounce();
      clearRetry();
      if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
    },
  };
}
