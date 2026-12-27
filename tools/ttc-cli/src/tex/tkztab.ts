import { VariationBlockSchema, type VariationBlock, type VariationLevel, type VariationPoint, type VariationValue } from "@ttc/core";
import { latexToMarkup } from "./inline";
import { TexError, maskMath, readGroup, readOptional, skipSpaces, stripComments } from "./reader";

/** Tách chuỗi theo `sep` ở mức ngoài `{...}` và ngoài công thức toán. */
function splitTopLevel(src: string, sep: string): string[] {
  const masked = maskMath(src);
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const c = masked[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") depth = Math.max(0, depth - 1);
    else if (depth === 0 && c === sep) {
      parts.push(src.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(src.slice(start));
  return parts;
}

const cleanCell = (raw: string): string => latexToMarkup(raw, () => {}).trim();

function parseLevel(ch: string): VariationLevel | null {
  if (ch === "+") return "high";
  if (ch === "-") return "low";
  return null;
}

/**
 * Chuyển một khối `tkz-tab` đơn giản (đúng 1 `\tkzTabInit` 3 hàng, 1 `\tkzTabLine`, 1 `\tkzTabVar`)
 * sang `VariationBlock`. Trả về `null` nếu không khớp hoặc có ký hiệu không hỗ trợ.
 */
export function tkzTabToVariation(src: string): VariationBlock | null {
  const s = stripComments(src);
  const masked = maskMath(s);

  let initPos = -1;
  let linePos = -1;
  let varPos = -1;
  const cmdRe = /\\(tkzTab[A-Za-z]*)(?![A-Za-z])/g;
  let m: RegExpExecArray | null;
  while ((m = cmdRe.exec(masked))) {
    const name = m[1];
    const after = m.index + m[0].length;
    if (name === "tkzTabInit") {
      if (initPos >= 0) return null;
      initPos = after;
    } else if (name === "tkzTabLine") {
      if (linePos >= 0) return null;
      linePos = after;
    } else if (name === "tkzTabVar") {
      if (varPos >= 0) return null;
      varPos = after;
    } else {
      return null;
    }
  }
  if (initPos < 0 || linePos < 0 || varPos < 0) return null;

  let rowsArg: string;
  let xsArg: string;
  let lineArg: string;
  let varArg: string;
  try {
    let p = initPos;
    const initOpt = readOptional(s, p);
    if (initOpt) p = initOpt.end;
    const gRows = readGroup(s, skipSpaces(s, p));
    rowsArg = gRows.content;
    const gXs = readGroup(s, skipSpaces(s, gRows.end));
    xsArg = gXs.content;

    p = linePos;
    const lineOpt = readOptional(s, p);
    if (lineOpt) p = lineOpt.end;
    lineArg = readGroup(s, skipSpaces(s, p)).content;

    p = varPos;
    const varOpt = readOptional(s, p);
    if (varOpt) p = varOpt.end;
    varArg = readGroup(s, skipSpaces(s, p)).content;
  } catch (e) {
    if (e instanceof TexError) return null;
    throw e;
  }

  const rowSpecs = splitTopLevel(rowsArg, ",");
  if (rowSpecs.length !== 3) return null;
  const rowLabels = rowSpecs.map((spec) => cleanCell(splitTopLevel(spec, "/")[0] ?? ""));
  const labels = {
    ...(rowLabels[0] ? { x: rowLabels[0] } : {}),
    ...(rowLabels[1] ? { d: rowLabels[1] } : {}),
    ...(rowLabels[2] ? { f: rowLabels[2] } : {}),
  };

  const xs = splitTopLevel(xsArg, ",").map(cleanCell);
  const n = xs.length;
  if (n < 2 || n > 9 || xs.some((x) => x === "")) return null;

  const lineItems = splitTopLevel(lineArg, ",").map((item) => item.trim());
  if (lineItems.length !== 2 * n - 1) return null;

  const dMarks: (VariationPoint["d"])[] = [];
  for (let i = 0; i < n; i++) {
    const raw = lineItems[2 * i]!;
    if (raw === "" || raw === "t") dMarks.push(undefined);
    else if (raw === "0" || raw === "z") dMarks.push("0");
    else if (raw === "d") dMarks.push("||");
    else return null;
  }

  const signs: ("+" | "-" | "")[] = [];
  for (let i = 0; i < n - 1; i++) {
    const raw = lineItems[2 * i + 1]!.replace(/[$\s]/g, "").replace(/−/g, "-");
    if (raw === "+" || raw === "-" || raw === "") signs.push(raw);
    else return null;
  }

  const varItems = splitTopLevel(varArg, ",").map((item) => item.trim());
  if (varItems.length !== n) return null;

  const points: VariationPoint[] = [];
  for (let i = 0; i < n; i++) {
    const parts = splitTopLevel(varItems[i]!, "/");
    const code = parts[0]!.trim();
    const point: VariationPoint = { x: xs[i]! };
    if (dMarks[i]) point.d = dMarks[i];

    if (code === "R") {
      if (parts.length > 1 && parts.slice(1).some((p) => p.trim() !== "")) return null;
    } else if (code === "+" || code === "-") {
      if (parts.length !== 2) return null;
      const text = cleanCell(parts[1]!);
      if (!text) return null;
      point.f = { text, at: code === "+" ? "high" : "low" };
    } else if (code.length === 3 && code[1] === "D") {
      const leftAt = parseLevel(code[0]!);
      const rightAt = parseLevel(code[2]!);
      if (!leftAt || !rightAt || parts.length !== 3) return null;
      const leftText = cleanCell(parts[1]!);
      const rightText = cleanCell(parts[2]!);
      if (!leftText || !rightText) return null;
      const left: VariationValue = { text: leftText, at: leftAt };
      const right: VariationValue = { text: rightText, at: rightAt };
      point.left = left;
      point.right = right;
    } else {
      return null;
    }
    points.push(point);
  }

  const candidate: VariationBlock = {
    type: "variation",
    ...(Object.keys(labels).length ? { labels } : {}),
    points,
    signs,
  };
  const parsed = VariationBlockSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
