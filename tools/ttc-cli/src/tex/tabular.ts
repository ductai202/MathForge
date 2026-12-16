import type { Cell, TableBlock } from "@ttc/core";
import { TexError, maskMath, readGroup, readOptional, skipSpaces, stripComments } from "./reader";
import { latexToMarkup } from "./inline";

/** Tách `src` theo `sep` ở mức ngoài ngoặc `{}` và ngoài công thức. `sep` là "&" hoặc "\\\\". */
export function splitTopLevel(src: string, sep: "&" | "\\\\"): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inMath = false;
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      if (sep === "\\\\" && src[i + 1] === "\\" && depth === 0 && !inMath) {
        parts.push(src.slice(start, i));
        i += 1;
        // \\[2pt] và \\*
        const m = /^\*?(\[\s*-?[\d.]+\s*[a-z]*\s*\])?/.exec(src.slice(i + 1));
        if (m) i += m[0].length;
        start = i + 1;
        continue;
      }
      i++;
      continue;
    }
    if (c === "$") inMath = !inMath;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (sep === "&" && c === "&" && depth === 0 && !inMath) {
      parts.push(src.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(src.slice(start));
  return parts;
}

const RULES = /\\(?:hline|toprule|midrule|bottomrule)(?![A-Za-z])|\\(?:cline|cmidrule)(?:\[[^\]]*\])?\{[^}]*\}|\\noalign\s*\{[^{}]*\}/g;

/** Tìm `\end{tabular}` khớp với `\begin{tabular}` đã mở; trả về chỉ số bắt đầu của `\end{tabular}`. */
export function findEndTabular(src: string, from: number): number {
  let depth = 1;
  const re = /\\(begin|end)\{tabular\*?\}/g;
  re.lastIndex = from;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    depth += m[1] === "begin" ? 1 : -1;
    if (depth === 0) return m.index;
  }
  return -1;
}

type CellCmd = { colSpan?: number; rowSpan?: number; content: string };

function unwrapCell(raw: string): CellCmd {
  let content = raw.trim();
  const res: CellCmd = { content };
  for (let guard = 0; guard < 4; guard++) {
    const mc = /^\\multicolumn\s*(?=\{)/.exec(content);
    const mr = /^\\multirow\s*(?=[\[{])/.exec(content);
    try {
      if (mc) {
        let p = mc[0].length;
        const a = readGroup(content, p);
        p = skipSpaces(content, a.end);
        const spec = readGroup(content, p);
        p = skipSpaces(content, spec.end);
        const body = readGroup(content, p);
        if (content.slice(body.end).trim() !== "") break;
        const n = parseInt(a.content, 10);
        if (Number.isFinite(n) && n > 1) res.colSpan = n;
        content = body.content.trim();
        continue;
      }
      if (mr) {
        let p = mr[0].length;
        const o1 = readOptional(content, p);
        if (o1) p = o1.end;
        const a = readGroup(content, skipSpaces(content, p));
        p = skipSpaces(content, a.end);
        const o2 = readOptional(content, p);
        if (o2) p = o2.end;
        const w = readGroup(content, skipSpaces(content, p));
        p = skipSpaces(content, w.end);
        const o3 = readOptional(content, p);
        if (o3) p = o3.end;
        const body = readGroup(content, skipSpaces(content, p));
        if (content.slice(body.end).trim() !== "") break;
        const n = parseInt(a.content, 10);
        if (Number.isFinite(n) && n > 1) res.rowSpan = n;
        content = body.content.trim();
        continue;
      }
    } catch (e) {
      if (!(e instanceof TexError)) throw e;
    }
    break;
  }
  res.content = content;
  return res;
}

/**
 * Chuyển `\begin{tabular}{spec}...\end{tabular}` (hoặc chỉ phần thân) sang block `table`.
 * Trả về `null` nếu bảng quá phức tạp (bảng lồng nhau, môi trường lạ), khi đó người gọi render ra ảnh.
 */
export function tabularToTable(body: string, warn: (m: string) => void = () => {}): TableBlock | null {
  let src = stripComments(body).trim();
  const head = /^\\begin\{tabular\*?\}/.exec(src);
  if (head) {
    try {
      let p = head[0].length;
      if (head[0].includes("*")) p = readGroup(src, skipSpaces(src, p)).end; // {width}
      const pos = readOptional(src, p);
      if (pos) p = pos.end;
      const spec = readGroup(src, skipSpaces(src, p));
      const endIdx = findEndTabular(src, spec.end);
      if (endIdx < 0) return null;
      src = src.slice(spec.end, endIdx);
    } catch (e) {
      if (e instanceof TexError) return null;
      throw e;
    }
  }
  const masked = maskMath(src);
  if (/\\begin\s*\{/.test(masked) || /\\end\s*\{/.test(masked)) return null; // bảng lồng nhau hoặc môi trường lạ

  src = src.replace(RULES, "");
  const texRows = splitTopLevel(src, "\\\\");
  const occupied = new Map<string, true>();
  const rows: Cell[][] = [];

  texRows.forEach((rowSrc, r) => {
    const texCells = splitTopLevel(rowSrc, "&");
    const row: Cell[] = [];
    let pos = 0;
    for (const raw of texCells) {
      if (occupied.has(`${r}:${pos}`)) {
        if (raw.trim() !== "") warn(`ô nằm dưới \\multirow (hàng ${r + 1}) có nội dung, bị bỏ qua: ${raw.trim().slice(0, 30)}`);
        pos += 1;
        continue;
      }
      const u = unwrapCell(raw);
      let text: string;
      try {
        text = latexToMarkup(u.content, warn);
      } catch (e) {
        if (!(e instanceof TexError)) throw e;
        warn("ô bảng có ngoặc không cân bằng");
        text = "";
      }
      const cell: Cell = { text };
      if (u.colSpan) cell.colSpan = u.colSpan;
      if (u.rowSpan) cell.rowSpan = u.rowSpan;
      row.push(cell);
      const cs = u.colSpan ?? 1;
      for (let k = 1; k < (u.rowSpan ?? 1); k++) for (let c = 0; c < cs; c++) occupied.set(`${r + k}:${pos + c}`, true);
      pos += cs;
    }
    rows.push(row);
  });
  // bỏ hàng rỗng ở cuối (do `\\` cuối cùng)
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.text.trim() === "" && !c.colSpan && !c.rowSpan)) rows.pop();
  if (rows.length === 0) return null;
  return { type: "table", rows };
}
