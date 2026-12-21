import { ESSAY_TEXT_MAX, type AnswerResponse } from "@ttc/core";
import { ApiError } from "./api";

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

const LETTERS = new Set(["A", "B", "C", "D"]);

function validResponse(r: unknown): r is AnswerResponse {
  if (!r || typeof r !== "object") return false;
  const o = r as Record<string, unknown>;
  if (Object.keys(o).length !== 1) return false;
  if ("choice" in o) return typeof o.choice === "string" && LETTERS.has(o.choice);
  if ("tf" in o) return Array.isArray(o.tf) && o.tf.length === 4 && o.tf.every((x) => x === null || typeof x === "boolean");
  if ("text" in o) return typeof o.text === "string" && o.text.length <= 200;
  if ("essay" in o) return typeof o.essay === "string" && o.essay.length <= ESSAY_TEXT_MAX;
  return false;
}

/** Kiểm tra chặt một thay đổi đọc từ storage; trả bản sạch (chỉ các khoá hợp lệ) hoặc null. */
function cleanPatch(x: unknown): AnswerPatch | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.number !== "number" || !Number.isInteger(o.number) || o.number < 1) return null;
  const out: AnswerPatch = { number: o.number };
  if ("response" in o) {
    if (o.response !== null && !validResponse(o.response)) return null;
    out.response = o.response as AnswerResponse | null;
  }
  if ("flagged" in o) {
    if (typeof o.flagged !== "boolean") return null;
    out.flagged = o.flagged;
  }
  return "response" in out || "flagged" in out ? out : null;
}

/** Đọc các thay đổi chưa gửi từ storage, bỏ mục không hợp lệ. */
export function readPendingPatches(storage: Storage, attemptId: string): AnswerPatch[] {
  try {
    const raw = storage.getItem(pendingKey(attemptId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    const out: AnswerPatch[] = [];
    for (const x of list) {
      const p = cleanPatch(x);
      if (p) out.push(p);
    }
    return out;
  } catch {
    return [];
  }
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
    // Saver đã dispose không được đụng storage: có thể đã có saver mới giữ dữ liệu mới hơn.
    if (disposed) return;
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
      // Chỉ xoá đúng mục đã gửi mà chưa bị sửa lại trong lúc gửi.
      const settle = (n: number) => {
        if ((version.get(n) ?? 0) === sentVersions.get(n)) pending.delete(n);
      };
      // 400 (dữ liệu sai) và 409 already_checked (câu ôn tập đã kiểm tra) là bị từ chối vĩnh viễn: bỏ mục đó, không thử lại.
      const is400 = (e: unknown) => e instanceof ApiError && (e.status === 400 || (e.status === 409 && e.code === "already_checked"));
      try {
        try {
          // Qua một microtask để `inflight` luôn được gán trước khi lượt gửi kết thúc (kể cả khi send throw đồng bộ).
          await Promise.resolve().then(() => o.send(batch));
          for (const p of batch) settle(p.number);
        } catch (e) {
          if (!is400(e)) throw e;
          // Máy chủ kiểm tra cả lô (được hoặc bị từ chối hết). Gửi từng câu để chỉ bỏ câu bị từ chối thật sự.
          if (batch.length === 1) settle(batch[0]!.number);
          else {
            for (const p of batch) {
              try {
                await o.send([{ ...p }]);
                settle(p.number);
              } catch (e2) {
                if (is400(e2)) settle(p.number);
                else throw e2;
              }
            }
          }
        }
      } catch (e) {
        persist(); // giữ tiến độ đã xong
        if (!disposed) {
          failed = true;
          status("error");
          if (!retry) retry = setTimeout(trigger, RETRY_MS);
        }
        throw e;
      } finally {
        inflight = null;
      }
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
  for (const p of readPendingPatches(o.storage, o.attemptId)) pending.set(p.number, p);
  if (pending.size) persist(); // ghi lại bản đã làm sạch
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

/** Gửi ngay những gì còn chờ, không đợi kết quả (dùng khi rời trang). Lỗi vẫn được giữ trong storage. */
export function bestEffortFlush(s: Autosaver): void {
  void s.flush().catch(() => {});
}

/** Khi tab bị ẩn hoặc trang sắp đóng thì gửi ngay; trả hàm gỡ listener. */
export function attachLeaveFlush(s: Autosaver): () => void {
  if (typeof window === "undefined") return () => {};
  const onHide = () => bestEffortFlush(s);
  const onVisibility = () => {
    if (document.visibilityState === "hidden") bestEffortFlush(s);
  };
  window.addEventListener("pagehide", onHide);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    window.removeEventListener("pagehide", onHide);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
