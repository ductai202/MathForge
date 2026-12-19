import { unzipSync } from "fflate";
import { collectImageSrcs, validateBundle, type ExamBundle, type Issue } from "@ttc/core";

export type ZipBundle = { name: string; bundle: ExamBundle; files: Map<string, Blob> };
export type ZipError = { name: string; issues: Issue[] };
export type ZipResult = { bundles: ZipBundle[]; errors: ZipError[] };

const MIME: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

function mimeOf(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return MIME[ext] ?? "application/octet-stream";
}

function readBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

/**
 * Đọc zip chứa một hoặc nhiều đề. Mỗi `exam.json` (ở gốc hoặc trong thư mục con) là một bundle;
 * các file `images/*` cùng cấp đi kèm. Bundle được validate ngay trên trình duyệt.
 */
export async function readBundleZip(file: Blob): Promise<ZipResult> {
  const fileName = (file as File).name ?? "zip";
  let entries: Record<string, Uint8Array>;
  try {
    // Compress-Archive của Windows PowerShell ghi đường dẫn bằng dấu "\\".
    entries = Object.fromEntries(Object.entries(unzipSync(await readBytes(file))).map(([p, v]) => [p.replace(/\\/g, "/"), v]));
  } catch {
    return { bundles: [], errors: [{ name: fileName, issues: [{ path: "", message: "Không phải file zip hợp lệ" }] }] };
  }

  const paths = Object.keys(entries).filter((p) => !p.endsWith("/") && !p.startsWith("__MACOSX/"));
  const examPaths = paths.filter((p) => p === "exam.json" || p.endsWith("/exam.json"));
  if (examPaths.length === 0) {
    return { bundles: [], errors: [{ name: fileName, issues: [{ path: "exam.json", message: "Không tìm thấy exam.json trong zip" }] }] };
  }

  const bundles: ZipBundle[] = [];
  const errors: ZipError[] = [];
  const decoder = new TextDecoder("utf-8");

  for (const examPath of examPaths.sort()) {
    const dir = examPath === "exam.json" ? "" : examPath.slice(0, -"exam.json".length); // "de01/" hoặc ""
    const name = dir ? dir.replace(/\/$/, "").split("/").pop()! : fileName.replace(/\.zip$/i, "");

    let json: unknown;
    try {
      json = JSON.parse(decoder.decode(entries[examPath]).replace(/^﻿/, ""));
    } catch (e) {
      errors.push({ name, issues: [{ path: "exam.json", message: `Không đọc được JSON: ${(e as Error).message}` }] });
      continue;
    }

    const res = validateBundle(json);
    if (!res.ok) {
      errors.push({ name, issues: res.issues });
      continue;
    }

    const files = new Map<string, Blob>();
    const prefix = `${dir}images/`;
    for (const p of paths) {
      if (p.startsWith(prefix) && p.length > prefix.length) {
        const key = p.slice(dir.length);
        files.set(key, new Blob([entries[p]! as BlobPart], { type: mimeOf(p) }));
      }
    }

    const missing = [...new Set(collectImageSrcs(res.bundle))].filter((s) => !s.startsWith("asset:") && !files.has(s));
    if (missing.length) {
      errors.push({ name, issues: missing.map((m) => ({ path: m, message: "thiếu file ảnh trong zip" })) });
      continue;
    }
    bundles.push({ name, bundle: res.bundle, files });
  }
  return { bundles, errors };
}
