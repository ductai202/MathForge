import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "fflate";

const LIMIT = 3 * 1024 * 1024;
const dir = process.argv[2];
if (!dir) {
  console.error("usage: tsx scripts/check-bundle-size.ts <outdir>");
  process.exit(2);
}

function walk(d: string): string[] {
  return readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

let total = 0;
for (const f of walk(dir).filter((p) => /\.(js|mjs|wasm)$/.test(p))) {
  const gz = gzipSync(readFileSync(f), { level: 9 }).length;
  console.log(`${(gz / 1024).toFixed(1).padStart(9)} KB gzip  ${f}`);
  total += gz;
}
console.log(`TOTAL ${(total / 1024 / 1024).toFixed(3)} MB gzip (limit 3 MB)`);
if (total >= LIMIT) process.exit(1);
