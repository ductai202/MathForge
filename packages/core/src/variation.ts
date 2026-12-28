import { z } from "zod";
import type { TableBlock } from "./content";

export type VariationLevel = "low" | "mid" | "high";
export type VariationValue = { text: string; at: VariationLevel };
export type VariationPoint = {
  x: string;
  d?: "0" | "||";
  f?: VariationValue;
  left?: VariationValue;
  right?: VariationValue;
};
export type VariationBlock = {
  type: "variation";
  labels?: { x?: string; d?: string; f?: string };
  points: VariationPoint[];
  signs: ("+" | "-" | "")[];
};
export type VariationArrow = { from: number; to: number; dir: "up" | "down" | "flat" };

const VariationLevelSchema = z.enum(["low", "mid", "high"]);

const VariationValueSchema = z.object({
  text: z.string().min(1),
  at: VariationLevelSchema,
});

const VariationPointSchema = z.object({
  x: z.string().min(1),
  d: z.enum(["0", "||"]).optional(),
  f: VariationValueSchema.optional(),
  left: VariationValueSchema.optional(),
  right: VariationValueSchema.optional(),
});

const VariationLabelsSchema = z.object({
  x: z.string().optional(),
  d: z.string().optional(),
  f: z.string().optional(),
});

const LEVEL_RANK: Record<VariationLevel, number> = { low: 0, mid: 1, high: 2 };

function hasPointValue(p: VariationPoint): boolean {
  return p.f !== undefined || p.left !== undefined || p.right !== undefined;
}

export function variationArrows(b: VariationBlock): VariationArrow[] {
  const valued: number[] = [];
  for (let i = 0; i < b.points.length; i++) {
    if (hasPointValue(b.points[i]!)) valued.push(i);
  }
  const arrows: VariationArrow[] = [];
  for (let k = 0; k < valued.length - 1; k++) {
    const from = valued[k]!;
    const to = valued[k + 1]!;
    const start = b.points[from]!.right ?? b.points[from]!.f;
    const end = b.points[to]!.left ?? b.points[to]!.f;
    if (!start || !end) continue;
    const diff = LEVEL_RANK[end.at] - LEVEL_RANK[start.at];
    const dir: VariationArrow["dir"] = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
    arrows.push({ from, to, dir });
  }
  return arrows;
}

export const VariationBlockSchema = z
  .object({
    type: z.literal("variation"),
    labels: VariationLabelsSchema.optional(),
    points: z.array(VariationPointSchema).min(2).max(9),
    signs: z.array(z.enum(["+", "-", ""])),
  })
  .superRefine((b, ctx) => {
    const n = b.points.length;
    if (b.signs.length !== n - 1) {
      ctx.addIssue({
        code: "custom",
        path: ["signs"],
        message: `Số ô dấu phải là ${n - 1} (hiện có ${b.signs.length}).`,
      });
      return;
    }

    let hasPointIssue = false;
    for (let i = 0; i < n; i++) {
      const p = b.points[i]!;
      const hasF = p.f !== undefined;
      const hasLeft = p.left !== undefined;
      const hasRight = p.right !== undefined;
      if (hasF && (hasLeft || hasRight)) {
        ctx.addIssue({
          code: "custom",
          path: ["points", i],
          message: "Một điểm không thể có đồng thời giá trị liên tục và giới hạn trái/phải.",
        });
        hasPointIssue = true;
      } else if (i > 0 && i < n - 1 && hasLeft !== hasRight) {
        ctx.addIssue({
          code: "custom",
          path: ["points", i],
          message: "Điểm giữa phải có đủ cả giới hạn trái và giới hạn phải.",
        });
        hasPointIssue = true;
      } else if (i === 0 && !hasF && !hasRight) {
        ctx.addIssue({
          code: "custom",
          path: ["points", i],
          message: "Điểm đầu phải có giá trị hoặc giới hạn phải.",
        });
        hasPointIssue = true;
      } else if (i === n - 1 && !hasF && !hasLeft) {
        ctx.addIssue({
          code: "custom",
          path: ["points", i],
          message: "Điểm cuối phải có giá trị hoặc giới hạn trái.",
        });
        hasPointIssue = true;
      }
    }
    if (hasPointIssue) return;

    for (const arrow of variationArrows(b)) {
      for (let i = arrow.from; i < arrow.to; i++) {
        const s = b.signs[i];
        if (s === "+" && arrow.dir !== "up") {
          ctx.addIssue({
            code: "custom",
            path: ["signs", i],
            message: "Dấu + mâu thuẫn với chiều biến thiên của hàm số.",
          });
          break;
        }
        if (s === "-" && arrow.dir !== "down") {
          ctx.addIssue({
            code: "custom",
            path: ["signs", i],
            message: "Dấu - mâu thuẫn với chiều biến thiên của hàm số.",
          });
          break;
        }
      }
    }
  });

export function variationLabels(b: VariationBlock): { x: string; d: string; f: string } {
  return {
    x: b.labels?.x || "$x$",
    d: b.labels?.d || "$f'(x)$",
    f: b.labels?.f || "$f(x)$",
  };
}

const ARROW_CHAR: Record<VariationArrow["dir"], string> = {
  up: "↗",
  down: "↘",
  flat: "→",
};

function pointValueTokens(p: VariationPoint): string[] {
  if (p.f) return [p.f.text];
  if (p.left && p.right) return [p.left.text, "‖", p.right.text];
  if (p.right) return ["‖", p.right.text];
  if (p.left) return [p.left.text, "‖"];
  return [];
}

export function variationText(b: VariationBlock): string {
  const labels = variationLabels(b);
  const xPart = b.points.map((p) => p.x).join(" | ");

  const dTokens: string[] = [];
  for (let i = 0; i < b.points.length; i++) {
    const d = b.points[i]!.d;
    if (d === "0") dTokens.push("0");
    else if (d === "||") dTokens.push("‖");
    const sign = b.signs[i];
    if (sign) dTokens.push(sign);
  }
  const dPart = dTokens.join(" ");

  const arrows = variationArrows(b);
  const arrowFrom = new Map<number, VariationArrow>(arrows.map((a) => [a.from, a]));
  const fTokens: string[] = [];
  for (let i = 0; i < b.points.length; i++) {
    const p = b.points[i]!;
    if (!hasPointValue(p)) continue;
    fTokens.push(...pointValueTokens(p));
    const arrow = arrowFrom.get(i);
    if (arrow) fTokens.push(ARROW_CHAR[arrow.dir]);
  }
  const fPart = fTokens.join(" ");

  return `Bảng biến thiên. ${labels.x}: ${xPart}. ${labels.d}: ${dPart}. ${labels.f}: ${fPart}`;
}

const VARIATION_ARROW_RE = /\\nearrow|\\searrow|↗|↘/;

export function hasVariationArrows(t: TableBlock): boolean {
  return t.rows.some((row) => row.some((cell) => VARIATION_ARROW_RE.test(cell.text)));
}

function expandGrid(t: TableBlock): string[][] {
  const grid: (string | undefined)[][] = [];
  let maxCols = 0;
  for (let r = 0; r < t.rows.length; r++) {
    if (!grid[r]) grid[r] = [];
    let c = 0;
    for (const cell of t.rows[r]!) {
      while (grid[r]![c] !== undefined) c++;
      const cs = cell.colSpan ?? 1;
      const rs = cell.rowSpan ?? 1;
      for (let dr = 0; dr < rs; dr++) {
        if (!grid[r + dr]) grid[r + dr] = [];
        for (let dc = 0; dc < cs; dc++) {
          if (grid[r + dr]![c + dc] === undefined) {
            grid[r + dr]![c + dc] = dr === 0 && dc === 0 ? cell.text : "";
          }
        }
      }
      c += cs;
      if (c > maxCols) maxCols = c;
    }
  }
  return grid.map((row) => Array.from({ length: maxCols }, (_, c) => row[c] ?? ""));
}

const stripMathSpace = (s: string) => s.replace(/[$\s]/g, "");

export function variationFromTable(t: TableBlock): VariationBlock | null {
  if (!hasVariationArrows(t)) return null;

  const grid = expandGrid(t);
  if (grid.length < 3) return null;

  const row0 = grid[0]!;
  const row1 = grid[1]!;
  const fRows = grid.slice(2);
  const numCols = row0.length;
  if (numCols < 4) return null;

  const xLabel = row0[0]!.trim();
  const xNorm = stripMathSpace(xLabel);
  if (xNorm !== "x" && xNorm !== "t") return null;

  const dLabel = row1[0]!.trim();
  if (!dLabel.includes("'")) return null;

  const fLabelCells = fRows.map((r) => r[0]!.trim()).filter(Boolean);
  if (fLabelCells.length > 1) return null;
  const fLabel = fLabelCells[0];

  const pointCols: number[] = [];
  for (let c = 1; c < numCols; c++) {
    if (row0[c]!.trim() !== "") pointCols.push(c);
  }
  if (pointCols.length < 2 || pointCols.length > 9) return null;
  for (let i = 0; i < pointCols.length - 1; i++) {
    if (pointCols[i + 1]! - pointCols[i]! !== 2) return null;
  }

  // Không bỏ sót dữ liệu ngoài khoảng các điểm.
  const firstCol = pointCols[0]!;
  const lastCol = pointCols[pointCols.length - 1]!;
  for (let c = 1; c < numCols; c++) {
    if (c >= firstCol && c <= lastCol) continue;
    if (row1[c]!.trim() !== "" || fRows.some((r) => r[c]!.trim() !== "")) return null;
  }

  const dMarks: (VariationPoint["d"])[] = [];
  for (const c of pointCols) {
    const raw = stripMathSpace(row1[c]!).replace(/−/g, "-");
    if (raw === "") dMarks.push(undefined);
    else if (raw === "0") dMarks.push("0");
    else if (raw === "||" || raw === "\\|" || raw === "‖") dMarks.push("||");
    else return null;
  }

  const signs: ("+" | "-" | "")[] = [];
  const intervalDirs: ("up" | "down")[] = [];
  for (let i = 0; i < pointCols.length - 1; i++) {
    const c = pointCols[i]! + 1;
    const rawSign = stripMathSpace(row1[c]!).replace(/−/g, "-");
    if (rawSign === "+" || rawSign === "-" || rawSign === "") signs.push(rawSign);
    else return null;

    const arrowCells = fRows.map((r) => r[c]!.trim()).filter(Boolean);
    if (arrowCells.length !== 1) return null;
    const normArrow = stripMathSpace(arrowCells[0]!);
    if (normArrow === "\\nearrow" || normArrow === "↗") intervalDirs.push("up");
    else if (normArrow === "\\searrow" || normArrow === "↘") intervalDirs.push("down");
    else return null;
  }

  const pointTexts: string[] = [];
  for (const c of pointCols) {
    const valueCells = fRows.map((r) => r[c]!.trim()).filter(Boolean);
    if (valueCells.length !== 1) return null;
    if (VARIATION_ARROW_RE.test(valueCells[0]!)) return null;
    pointTexts.push(valueCells[0]!);
  }

  const n = pointCols.length;
  const points: VariationPoint[] = pointCols.map((c, i) => {
    let at: VariationLevel;
    if (i === 0) {
      at = intervalDirs[0] === "up" ? "low" : "high";
    } else if (i === n - 1) {
      at = intervalDirs[n - 2] === "up" ? "high" : "low";
    } else {
      const prev = intervalDirs[i - 1]!;
      const next = intervalDirs[i]!;
      if (prev === "up" && next === "down") at = "high";
      else if (prev === "down" && next === "up") at = "low";
      else at = "mid";
    }
    return {
      x: row0[c]!.trim(),
      ...(dMarks[i] ? { d: dMarks[i] } : {}),
      f: { text: pointTexts[i]!, at },
    };
  });

  const candidate: VariationBlock = {
    type: "variation",
    labels: {
      x: xLabel,
      d: dLabel,
      ...(fLabel ? { f: fLabel } : {}),
    },
    points,
    signs,
  };

  const parsed = VariationBlockSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
