export interface BlobStore {
  put(key: string, body: ArrayBuffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream; contentType: string } | null>;
  has(key: string): Promise<boolean>;
}

export function r2Store(bucket: R2Bucket): BlobStore {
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
  };
}

export function memoryStore(): BlobStore & { size(): number; delete(key: string): void } {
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
    size: () => m.size,
    delete: (key) => void m.delete(key),
  };
}
