export interface BlobStore {
  put(key: string, body: ArrayBuffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream; contentType: string } | null>;
  has(key: string): Promise<boolean>;
  /**
   * Ghi một stream có độ dài khai báo trước, không đọc hết vào bộ nhớ (R2). Stream ngắn hoặc dài hơn
   * `length` thì ném `Error("length_mismatch")`. Lỗi gì cũng không để lại object.
   */
  putStream(key: string, body: ReadableStream<Uint8Array>, length: number, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export const LENGTH_MISMATCH = "length_mismatch";

/**
 * TransformStream đếm byte đi qua: vượt `length` thì lỗi ngay ở mẩu vượt, thiếu thì lỗi khi đóng.
 * `tripped()` cho biết lỗi (nếu có) là do lệch độ dài, để phân biệt với lỗi mạng/R2.
 */
export function lengthGuard(length: number): { stream: TransformStream<Uint8Array, Uint8Array>; tripped: () => boolean } {
  let seen = 0;
  let bad = false;
  const stream = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) {
      seen += chunk.byteLength;
      if (seen > length) {
        bad = true;
        c.error(new Error(LENGTH_MISMATCH));
        return;
      }
      c.enqueue(chunk);
    },
    flush(c) {
      if (seen !== length) {
        bad = true;
        c.error(new Error(LENGTH_MISMATCH));
      }
    },
  });
  return { stream, tripped: () => bad };
}

/** Tầng báo độ dài cho R2. Trên Worker là `FixedLengthStream` (chỉ có trong runtime Workers). */
export type FixedLengthFactory = (length: number) => TransformStream<Uint8Array, Uint8Array>;
const workersFixedLength: FixedLengthFactory = (length) =>
  new FixedLengthStream(length) as unknown as TransformStream<Uint8Array, Uint8Array>;

/**
 * `fixedLength` chỉ để test trên Node (thay bằng TransformStream thường); mặc định dùng
 * `FixedLengthStream` để R2 nhận stream có độ dài biết trước mà không cần đệm cả file.
 */
export function r2Store(bucket: R2Bucket, fixedLength: FixedLengthFactory = workersFixedLength): BlobStore {
  return {
    async put(key, body, contentType) {
      await bucket.put(key, body, { httpMetadata: { contentType } });
    },
    async get(key) {
      const obj = await bucket.get(key);
      if (!obj) return null;
      return {
        body: obj.body,
        contentType: obj.httpMetadata?.contentType ?? "application/octet-stream",
      };
    },
    async has(key) {
      return (await bucket.head(key)) !== null;
    },
    async putStream(key, body, length, contentType) {
      const guard = lengthGuard(length);
      const sized = body.pipeThrough(guard.stream).pipeThrough(fixedLength(length));
      try {
        await bucket.put(key, sized as unknown as ReadableStream, { httpMetadata: { contentType } });
      } catch (e) {
        // R2 không tạo object khi stream lỗi, nhưng vẫn xoá cho chắc (không để blob mồ côi).
        await bucket.delete(key).catch(() => {});
        if (guard.tripped()) throw new Error(LENGTH_MISMATCH);
        throw e;
      }
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}

/** Đọc hết stream qua `lengthGuard` (dùng cho store không có ghi dạng stream). */
export async function collectExact(body: ReadableStream<Uint8Array>, length: number): Promise<Uint8Array> {
  const guard = lengthGuard(length);
  const reader = body.pipeThrough(guard.stream).getReader();
  const out = new Uint8Array(length);
  let off = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, off);
    off += value.byteLength;
  }
  return out;
}

export function memoryStore(): BlobStore & { size(): number; keys(): IterableIterator<string> } {
  const m = new Map<string, { data: ArrayBuffer; contentType: string }>();
  return {
    async put(key, body, contentType) {
      m.set(key, { data: body.slice(0), contentType });
    },
    async get(key) {
      const e = m.get(key);
      if (!e) return null;
      const data = e.data.slice(0);
      return {
        body: new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(data));
            c.close();
          },
        }),
        contentType: e.contentType,
      };
    },
    async has(key) {
      return m.has(key);
    },
    async putStream(key, body, length, contentType) {
      const data = await collectExact(body, length);
      m.set(key, { data: data.buffer as ArrayBuffer, contentType });
    },
    async delete(key) {
      m.delete(key);
    },
    size: () => m.size,
    keys: () => m.keys(),
  };
}
