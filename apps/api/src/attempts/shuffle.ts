import type { Letter } from "@ttc/core";

const LETTERS: Letter[] = ["A", "B", "C", "D"];

/** Số ngẫu nhiên trong [0, 1) từ `crypto.getRandomValues`. */
export function cryptoRand(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]! / 4294967296;
}

function fisherYates<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rand() * (i + 1)));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Thứ tự câu của một attempt. Mỗi đơn vị là một nhóm (các câu xếp theo `number`) hoặc một câu lẻ;
 * nhóm không bao giờ bị tách. Không trộn thì đơn vị xếp theo `number` nhỏ nhất.
 */
export function buildQuestionOrder(
  qs: { number: number; groupKey: string | null }[],
  shuffle: boolean,
  rand: () => number,
): number[] {
  const groups = new Map<string, number[]>();
  const units: number[][] = [];
  for (const q of [...qs].sort((a, b) => a.number - b.number)) {
    if (q.groupKey == null) {
      units.push([q.number]);
      continue;
    }
    let g = groups.get(q.groupKey);
    if (!g) {
      g = [];
      groups.set(q.groupKey, g);
      units.push(g);
    }
    g.push(q.number);
  }
  return (shuffle ? fisherYates(units, rand) : units).flat();
}

/** Thứ tự phương án cho từng câu mcq (khoá là số câu dạng chuỗi), hoặc `null` khi không trộn. */
export function buildChoiceOrders(
  mcqNumbers: number[],
  shuffle: boolean,
  rand: () => number,
): Record<string, Letter[]> | null {
  if (!shuffle) return null;
  const out: Record<string, Letter[]> = {};
  for (const n of mcqNumbers) out[String(n)] = fisherYates(LETTERS, rand);
  return out;
}
