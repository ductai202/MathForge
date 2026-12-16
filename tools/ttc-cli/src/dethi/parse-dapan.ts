import { latexToMarkup } from "../tex/inline";
import { TexError, readGroup, skipSpaces, stripComments, maskMath } from "../tex/reader";
import { findEndTabular, splitTopLevel } from "../tex/tabular";

export type AnswerCell =
  | { kind: "letter"; letter: "A" | "B" | "C" | "D" }
  | { kind: "tf"; values: boolean[] }
  | { kind: "value"; value: string };

const NUM = /^[-+]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;

/** Rút gọn phần trang trí LaTeX quanh ô đáp án: `$...$`, \left \right, \, ... */
function simplifyCell(cell: string): string {
  let s = cell.normalize("NFC").trim();
  s = s.replace(/\\(?:left|right|displaystyle|big|Big|bigg|Bigg)(?![A-Za-z])\s*/g, "");
  s = s.replace(/\\[,;:!]|~/g, " ");
  for (let i = 0; i < 3; i++) s = s.replace(/\\(?:textbf|textit|mathrm|mathbf|text|textrm)\s*\{([^{}]*)\}/g, "$1");
  s = s.replace(/\$/g, "");
  s = s.replace(/[−–—]/g, "-").replace(/\{,\}/g, ",").replace(/\{\.\}/g, ".");
  s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (all, a: string, b: string) => {
    const na = a.replace(/\s+/g, "");
    const nb = b.replace(/\s+/g, "");
    return NUM.test(na) && NUM.test(nb) ? `${na}/${nb}` : all;
  });
  return s.replace(/\s+/g, " ").trim();
}

/** Chuyển một ô trong bảng đáp án sang giá trị có kiểu. */
export function answerCellToValue(cell: string): AnswerCell {
  const s = simplifyCell(cell);
  if (/^[A-Da-d]$/.test(s)) return { kind: "letter", letter: s.toUpperCase() as "A" | "B" | "C" | "D" };
  const compact = s.replace(/[\s,;/\-.]/g, "");
  if (/^[ĐDSđds]{4}$/.test(compact)) {
    return { kind: "tf", values: [...compact].map((c) => c === "Đ" || c === "đ" || c === "D" || c === "d") };
  }
  const value = /^[-+\d\s.,/]+$/.test(s) ? s.replace(/\s+/g, "") : s;
  return { kind: "value", value };
}

function sectionKey(title: string): string | null {
  const t = latexToMarkup(title, () => {});
  if (/minh\s*họa/i.test(t)) return "demh";
  const m = /Đề\s*số\s*(\d+)/i.exec(t);
  if (m) return String(parseInt(m[1], 10)).padStart(2, "0");
  return null;
}

/** Đọc `chapters/dapan.tex`: khoá ngoài là "demh" hoặc "01".."99", khoá trong là số câu, giá trị là ô thô. */
export function parseDapan(tex: string, warn: (m: string) => void = () => {}): Map<string, Map<number, string>> {
  const s = stripComments(tex.normalize("NFC").replace(/\r\n?/g, "\n"));
  const masked = maskMath(s);
  const subs: { at: number; end: number; title: string }[] = [];
  const re = /\\dapansub(?![A-Za-z])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    try {
      const g = readGroup(s, skipSpaces(s, m.index + m[0].length));
      subs.push({ at: m.index, end: g.end, title: g.content });
    } catch (e) {
      if (!(e instanceof TexError)) throw e;
      warn(`\\dapansub có ngoặc không cân bằng tại vị trí ${m.index}`);
    }
  }
  const result = new Map<string, Map<number, string>>();
  subs.forEach((sub, i) => {
    const sectionEnd = i + 1 < subs.length ? subs[i + 1].at : s.length;
    const key = sectionKey(sub.title);
    if (!key) {
      warn(`bảng đáp án "${sub.title}": không nhận ra đề nào, bỏ qua`);
      return;
    }
    if (result.has(key)) warn(`bảng đáp án của đề "${key}" xuất hiện nhiều lần, dùng bảng đầu tiên`);
    const body = s.slice(sub.end, sectionEnd);
    const map = result.get(key) ?? new Map<number, string>();
    let found = false;
    const tabRe = /\\begin\{tabular\*?\}/g;
    let tm: RegExpExecArray | null;
    while ((tm = tabRe.exec(body))) {
      let p = tm.index + tm[0].length;
      try {
        p = readGroup(body, skipSpaces(body, p)).end; // {spec}
      } catch (e) {
        if (!(e instanceof TexError)) throw e;
        continue;
      }
      const endIdx = findEndTabular(body, p);
      if (endIdx < 0) {
        warn(`bảng đáp án "${key}": thiếu \\end{tabular}`);
        break;
      }
      found = true;
      const inner = body.slice(p, endIdx).replace(/\\hline/g, "");
      for (const row of splitTopLevel(inner, "\\\\")) {
        const cells = splitTopLevel(row, "&").map((c) => c.trim());
        for (let c = 0; c < cells.length; c++) {
          const label = /^Câu\s*(\d+)$/i.exec(latexToMarkup(cells[c], () => {}).trim());
          if (!label) continue;
          if (c + 1 >= cells.length) {
            warn(`bảng đáp án "${key}": "${cells[c]}" không có ô đáp án đi kèm`);
            continue;
          }
          const n = parseInt(label[1], 10);
          if (map.has(n)) warn(`bảng đáp án "${key}": câu ${n} xuất hiện nhiều lần, dùng giá trị đầu tiên`);
          else map.set(n, cells[c + 1]);
          c++;
        }
      }
    }
    if (!found) warn(`bảng đáp án "${key}": không tìm thấy bảng (tabular)`);
    if (!result.has(key)) result.set(key, map);
  });
  return result;
}
