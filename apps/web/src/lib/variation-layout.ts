import { variationArrows, type VariationBlock, type VariationLevel } from "@ttc/core";

export const LABEL_W = 52;
export const GAP = 36;
export const ROW_X = 36;
export const ROW_D = 36;
export const ROW_F = 120;
const BAR_GAP = 8;

const LEVEL_Y: Record<VariationLevel, number> = {
  high: ROW_X + ROW_D + 20,
  mid: ROW_X + ROW_D + 60,
  low: ROW_X + ROW_D + 100,
};

export type VariationLayout = {
  width: number;
  height: number;
  cols: { x: number; w: number }[];
  values: { x: number; y: number; text: string }[];
  arrows: { x1: number; y1: number; x2: number; y2: number }[];
  bars: { x: number; row: "d" | "f" }[];
};

function textWidth(text: string): number {
  const stripped = text.replace(/\\[a-zA-Z]+/g, "X").replace(/[${}^_\s]/g, "");
  return Math.max(40, 8 * stripped.length + 12);
}

export function layoutVariation(b: VariationBlock): VariationLayout {
  const height = ROW_X + ROW_D + ROW_F;
  const cols: { x: number; w: number }[] = [];
  const values: { x: number; y: number; text: string }[] = [];
  const bars: { x: number; row: "d" | "f" }[] = [];

  let cursor = LABEL_W;
  for (let i = 0; i < b.points.length; i++) {
    const p = b.points[i]!;
    const xW = textWidth(p.x);
    const hasSplit = p.left !== undefined || p.right !== undefined;

    let w: number;
    if (hasSplit) {
      const leftW = p.left ? textWidth(p.left.text) : 0;
      const rightW = p.right ? textWidth(p.right.text) : 0;
      w = Math.max(xW, leftW + rightW + BAR_GAP);
    } else if (p.f) {
      w = Math.max(xW, textWidth(p.f.text));
    } else {
      w = xW;
    }

    const colLeft = cursor;
    const cx = colLeft + w / 2;
    cols.push({ x: cx, w });

    if (hasSplit) {
      const leftW = p.left ? textWidth(p.left.text) : 0;
      const rightW = p.right ? textWidth(p.right.text) : 0;
      const fW = leftW + rightW + BAR_GAP;
      const start = colLeft + (w - fW) / 2;
      const barX = start + leftW + BAR_GAP / 2;

      if (p.d === "||") bars.push({ x: barX, row: "d" });
      bars.push({ x: barX, row: "f" });

      if (p.left) {
        values.push({ x: start + leftW / 2, y: LEVEL_Y[p.left.at], text: p.left.text });
      }
      if (p.right) {
        values.push({
          x: start + leftW + BAR_GAP + rightW / 2,
          y: LEVEL_Y[p.right.at],
          text: p.right.text,
        });
      }
    } else {
      if (p.d === "||") bars.push({ x: cx, row: "d" });
      if (p.f) {
        values.push({ x: cx, y: LEVEL_Y[p.f.at], text: p.f.text });
      }
    }

    cursor += w + (i < b.points.length - 1 ? GAP : 0);
  }

  const arrows: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const a of variationArrows(b)) {
    const fromPt = b.points[a.from]!;
    const toPt = b.points[a.to]!;
    const startVal = fromPt.right ?? fromPt.f;
    const endVal = toPt.left ?? toPt.f;
    if (!startVal || !endVal) continue;
    const fromCol = cols[a.from]!;
    const toCol = cols[a.to]!;
    arrows.push({
      x1: fromCol.x + fromCol.w / 2,
      y1: LEVEL_Y[startVal.at],
      x2: toCol.x - toCol.w / 2,
      y2: LEVEL_Y[endVal.at],
    });
  }

  return { width: cursor, height, cols, values, arrows, bars };
}
