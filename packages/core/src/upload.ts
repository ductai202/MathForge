import { collectImageSrcs, type ExamBundle } from "./format";

export class UploadError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
    message?: string,
  ) {
    super(message ?? `upload failed (${status}): ${typeof body === "string" ? body : JSON.stringify(body)}`);
    this.name = "UploadError";
  }
}

export type UploadOptions = {
  apiUrl: string;
  auth: { apiKey: string } | { cookie: "include" };
  replace?: boolean;
  source?: "cli" | "web";
  fetch?: typeof fetch;
  onProgress?: (done: number, total: number) => void;
};

export type UploadResult = { examId: string; questionCount: number; status?: string };

const MAX_PARALLEL = 4;

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => "");
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function rewriteSrcs<T>(v: T, map: Map<string, string>): T {
  if (Array.isArray(v)) return v.map((x) => rewriteSrcs(x, map)) as T;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(o)) out[k] = rewriteSrcs(val, map);
    if (o.type === "image" && typeof o.src === "string" && map.has(o.src)) out.src = `asset:${map.get(o.src)}`;
    return out as T;
  }
  return v;
}

export async function uploadBundle(
  bundle: ExamBundle,
  files: Map<string, Blob>,
  o: UploadOptions,
): Promise<UploadResult> {
  const doFetch = o.fetch ?? globalThis.fetch.bind(globalThis);
  const base = o.apiUrl.replace(/\/+$/, "");

  const srcs = [...new Set(collectImageSrcs(bundle))].filter((s) => !s.startsWith("asset:"));
  const missing = srcs.filter((s) => !files.has(s));
  if (missing.length) throw new Error(`thiếu file ảnh: ${missing.join(", ")}`);

  const baseHeaders: Record<string, string> = { "X-TTC-Source": o.source ?? "cli" };
  const init: RequestInit = {};
  if ("apiKey" in o.auth) baseHeaders.Authorization = `Bearer ${o.auth.apiKey}`;
  else init.credentials = "include";

  const ids = new Map<string, string>();
  let done = 0;
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < srcs.length) {
      const src = srcs[next++]!;
      const blob = files.get(src)!;
      try {
        const res = await doFetch(`${base}/api/v1/assets`, {
          ...init,
          method: "PUT",
          headers: { ...baseHeaders, "Content-Type": blob.type || "application/octet-stream" },
          body: blob,
        });
        if (!res.ok) throw new UploadError(res.status, await readBody(res));
        const json = (await res.json()) as { id: string };
        ids.set(src, json.id);
        o.onProgress?.(++done, srcs.length);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, srcs.length) }, worker));

  const payload = rewriteSrcs(bundle, ids);
  const res = await doFetch(`${base}/api/v1/exams/import${o.replace ? "?replace=true" : ""}`, {
    ...init,
    method: "POST",
    headers: { ...baseHeaders, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new UploadError(res.status, await readBody(res));
  return (await res.json()) as UploadResult;
}
