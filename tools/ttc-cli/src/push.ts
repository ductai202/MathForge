import { readdir, readFile, stat } from "node:fs/promises";
import { join, basename, resolve } from "node:path";
import { UploadError, uploadBundle, validateBundle, type Issue } from "@ttc/core";

export type PushOptions = {
  apiUrl: string;
  apiKey: string;
  replace?: boolean;
  fetch?: typeof fetch;
  log?: (line: string) => void;
};

export type PushResult =
  | { dir: string; ok: true; examId: string; questionCount: number }
  | { dir: string; ok: false; reason: string; issues?: Issue[] };

const MIME: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
};

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

/**
 * Mỗi đường dẫn là một thư mục bundle (có exam.json) hoặc thư mục cha chứa nhiều bundle (như bundle-out).
 */
export async function findBundleDirs(paths: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) {
    const dir = resolve(p);
    if (await isFile(join(dir, "exam.json"))) {
      out.push(dir);
      continue;
    }
    let entries: string[] = [];
    try {
      entries = (await readdir(dir)).sort();
    } catch {
      continue;
    }
    for (const e of entries) {
      if (await isFile(join(dir, e, "exam.json"))) out.push(join(dir, e));
    }
  }
  return out;
}

async function loadFiles(dir: string): Promise<Map<string, Blob>> {
  const files = new Map<string, Blob>();
  let names: string[] = [];
  try {
    names = await readdir(join(dir, "images"));
  } catch {
    return files;
  }
  for (const n of names) {
    const ext = n.split(".").pop()?.toLowerCase() ?? "";
    const buf = await readFile(join(dir, "images", n));
    files.set(`images/${n}`, new Blob([new Uint8Array(buf)], { type: MIME[ext] ?? "application/octet-stream" }));
  }
  return files;
}

export async function pushBundles(paths: string[], o: PushOptions): Promise<PushResult[]> {
  const log = o.log ?? (() => {});
  const dirs = await findBundleDirs(paths);
  const results: PushResult[] = [];
  if (dirs.length === 0) {
    log("Không tìm thấy thư mục bundle nào (cần có exam.json).");
    return results;
  }
  for (const dir of dirs) {
    const name = basename(dir);
    let raw: unknown;
    try {
      raw = JSON.parse((await readFile(join(dir, "exam.json"), "utf8")).replace(/^\uFEFF/, ""));
    } catch (e) {
      const reason = `exam.json không đọc được: ${(e as Error).message}`;
      log(`✗ ${name}: ${reason}`);
      results.push({ dir, ok: false, reason });
      continue;
    }
    const v = validateBundle(raw);
    if (!v.ok) {
      log(`✗ ${name}: bundle không hợp lệ`);
      for (const i of v.issues) log(`    ${i.path}: ${i.message}`);
      results.push({ dir, ok: false, reason: "invalid_bundle", issues: v.issues });
      continue;
    }
    try {
      const r = await uploadBundle(v.bundle, await loadFiles(dir), {
        apiUrl: o.apiUrl,
        auth: { apiKey: o.apiKey },
        replace: o.replace,
        source: "cli",
        fetch: o.fetch,
      });
      log(`✓ ${name}: ${r.questionCount} câu, đề nháp ${r.examId}`);
      results.push({ dir, ok: true, examId: r.examId, questionCount: r.questionCount });
    } catch (e) {
      if (e instanceof UploadError) {
        const body = e.body as { error?: string; issues?: Issue[] } | string;
        const code = typeof body === "object" && body ? body.error ?? String(e.status) : String(e.status);
        log(`✗ ${name}: ${code} (HTTP ${e.status})`);
        const issues = typeof body === "object" && body ? body.issues : undefined;
        for (const i of issues ?? []) log(`    ${i.path}: ${i.message}`);
        results.push({ dir, ok: false, reason: code, issues });
      } else {
        const reason = (e as Error).message;
        log(`✗ ${name}: ${reason}`);
        results.push({ dir, ok: false, reason });
      }
    }
  }
  return results;
}
