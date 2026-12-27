import { FLAG_TAG, hasVariationArrows, variationFromTable, type Block, type TableBlock } from "@ttc/core";
import { latexToMarkup } from "../tex/inline";
import { TexError, maskMath, readGroup, readOptional, skipSpaces, stripComments } from "../tex/reader";
import { findEndTabular, tabularToTable } from "../tex/tabular";
import { tkzTabToVariation } from "../tex/tkztab";
import { answerCellToValue } from "./parse-dapan";

export type FigureRef =
  | { id: string; kind: "pdfcrop"; page: number; trim: string }
  | { id: string; kind: "file"; path: string }
  | { id: string; kind: "tikz"; source: string }
  | { id: string; kind: "tex-render"; source: string };

export type ParsedQuestion = {
  number: number;
  type: "mcq" | "true_false" | "short_answer";
  groupId?: string | null;
  content: Block[];
  choices?: Block[][];
  statements?: Block[][];
  solution?: Block[];
  /** Đáp số ghi ngay trong đề (`\dapso`), chỉ có ở câu trả lời ngắn. */
  dapso?: string;
  tags?: string[];
};

export type ParsedExam = {
  kind: "de" | "demh";
  number: number | null;
  /** Mã ngắn của đề: `de01`, `demh`. Dùng làm tiền tố id hình. */
  code: string;
  title: string;
  groups: { id: string; content: Block[] }[];
  questions: ParsedQuestion[];
  figures: FigureRef[];
  warnings: string[];
};

type FigSpec =
  | { kind: "pdfcrop"; page: number; trim: string; widthPct?: number }
  | { kind: "file"; path: string; widthPct?: number }
  | { kind: "tikz"; source: string }
  | { kind: "tex-render"; source: string };

type Item = { k: "text"; tex: string } | { k: "table"; src: string } | { k: "fig"; spec: FigSpec };

const pad2 = (n: number) => String(n).padStart(2, "0");

function widthToPct(w: string | undefined): number | undefined {
  if (!w) return undefined;
  const m = /^\s*([\d.]+)\s*\\(?:linewidth|textwidth|columnwidth)\s*$/.exec(w);
  if (!m) return undefined;
  const pct = Math.round(parseFloat(m[1]) * 100);
  return pct >= 10 && pct <= 100 ? pct : undefined;
}

function isIgnorableText(tex: string): boolean {
  return latexToMarkup(tex, () => {}).trim() === "";
}

/** Tách nội dung thô thành các mục: chữ, bảng, hình. Không chạm tới công thức. */
export function scanItems(raw: string, warn: (m: string) => void): Item[] {
  const items: Item[] = [];
  const masked = maskMath(raw);
  const re = /\\begin\{(center|tabular\*?|tikzpicture)\}|\\(hinhto|hinhopt|hinhpng|hinh|includegraphics)(?![A-Za-z])/g;
  let pos = 0;
  const pushText = (t: string) => {
    if (t.trim() !== "") items.push({ k: "text", tex: t });
  };
  while (pos < raw.length) {
    re.lastIndex = pos;
    const m = re.exec(masked);
    if (!m) {
      pushText(raw.slice(pos));
      break;
    }
    pushText(raw.slice(pos, m.index));
    let next = m.index + m[0].length;
    try {
      if (m[1] === "center") {
        let depth = 1;
        const er = /\\(begin|end)\{center\}/g;
        er.lastIndex = next;
        let em: RegExpExecArray | null;
        let endIdx = -1;
        while ((em = er.exec(masked))) {
          depth += em[1] === "begin" ? 1 : -1;
          if (depth === 0) {
            endIdx = em.index;
            break;
          }
        }
        if (endIdx < 0) {
          warn("\\begin{center} không có \\end{center}");
          pushText(raw.slice(next));
          break;
        }
        items.push(...scanItems(raw.slice(next, endIdx), warn));
        next = endIdx + "\\end{center}".length;
      } else if (m[1]?.startsWith("tabular")) {
        const endIdx = findEndTabular(raw, next);
        if (endIdx < 0) {
          warn("\\begin{tabular} không có \\end{tabular}");
          pushText(raw.slice(m.index));
          break;
        }
        const endTok = raw.indexOf("}", endIdx) + 1;
        items.push({ k: "table", src: raw.slice(m.index, endTok) });
        next = endTok;
      } else if (m[1] === "tikzpicture") {
        const tag = "\\end{tikzpicture}";
        const endIdx = raw.indexOf(tag, next);
        if (endIdx < 0) {
          warn("\\begin{tikzpicture} không có \\end{tikzpicture}");
          pushText(raw.slice(m.index));
          break;
        }
        next = endIdx + tag.length;
        items.push({ k: "fig", spec: { kind: "tikz", source: raw.slice(m.index, next) } });
      } else if (m[2] === "hinh" || m[2] === "hinhopt" || m[2] === "hinhto") {
        const n = m[2] === "hinhto" ? 3 : 2;
        const args: string[] = [];
        let p = next;
        for (let k = 0; k < n; k++) {
          const g = readGroup(raw, skipSpaces(raw, p));
          args.push(g.content.trim());
          p = g.end;
        }
        next = p;
        const page = parseInt(args[0], 10);
        if (!Number.isFinite(page)) {
          warn(`\\${m[2]}: số trang không hợp lệ "${args[0]}"`);
        } else {
          items.push({ k: "fig", spec: { kind: "pdfcrop", page, trim: args[1], widthPct: m[2] === "hinhto" ? widthToPct(args[2]) : undefined } });
        }
      } else if (m[2] === "hinhpng" || m[2] === "includegraphics") {
        const opt = readOptional(raw, next);
        let p = opt ? opt.end : next;
        const g = readGroup(raw, skipSpaces(raw, p));
        next = g.end;
        let w: string | undefined;
        if (opt) {
          const wm = /(?:^|,)\s*width\s*=\s*([^,]+)/.exec(opt.content);
          w = m[2] === "hinhpng" ? opt.content : wm?.[1];
        }
        items.push({ k: "fig", spec: { kind: "file", path: g.content.trim(), widthPct: widthToPct(w) } });
      }
    } catch (e) {
      if (!(e instanceof TexError)) throw e;
      warn(`lỗi đọc lệnh ${m[0]}: ${e.message}`);
      pushText(raw.slice(m.index + m[0].length));
      break;
    }
    pos = next;
  }
  return items;
}

class Ctx {
  figures: FigureRef[] = [];
  warnings: string[] = [];
  flaggedQuestions = new Set<number>();
  private counters = new Map<string, number>();
  constructor(public code: string) {}
  warn(m: string) {
    this.warnings.push(m);
  }
  nextId(scopeKey: string, prefix: string): string {
    const k = (this.counters.get(scopeKey) ?? 0) + 1;
    this.counters.set(scopeKey, k);
    return `${this.code}-${prefix}-${k}`;
  }
}

type Scope = { kind: "q"; number: number } | { kind: "g"; index: number };

function materialize(items: Item[], scope: Scope, ctx: Ctx): Block[] {
  const label = scope.kind === "q" ? `câu ${scope.number}` : `đoạn dẫn g${scope.index}`;
  const key = scope.kind === "q" ? `c${pad2(scope.number)}` : `g${scope.index}`;
  const blocks: Block[] = [];
  let pending: string[] = [];
  const flush = () => {
    if (pending.length === 0) return;
    const text = latexToMarkup(pending.join("\n\n"), (m) => ctx.warn(`${label}: ${m}`));
    pending = [];
    if (text !== "") blocks.push({ type: "text", text });
  };
  const addFig = (spec: FigSpec): Block => {
    const id = ctx.nextId(key, key);
    const { widthPct, ...rest } = spec as FigSpec & { widthPct?: number };
    ctx.figures.push({ id, ...rest } as FigureRef);
    const b: Block = { type: "image", src: `images/${id}.webp` };
    if (widthPct) b.widthPct = widthPct;
    return b;
  };
  for (const it of items) {
    if (it.k === "text") {
      pending.push(it.tex);
      continue;
    }
    flush();
    if (it.k === "fig") {
      if (it.spec.kind === "tikz" && /\\tkzTabVar(?![A-Za-z])/.test(it.spec.source)) {
        const v = tkzTabToVariation(it.spec.source);
        if (v) {
          blocks.push(v);
          continue;
        }
      }
      blocks.push(addFig(it.spec));
    } else {
      const t: TableBlock | null = tabularToTable(it.src, (m) => ctx.warn(`${label}: ${m}`));
      if (t) {
        if (hasVariationArrows(t)) {
          const v = variationFromTable(t);
          if (v) {
            ctx.warn(`${label}: đã dựng lại bảng biến thiên từ tabular, hãy đối chiếu`);
            blocks.push(v);
          } else {
            ctx.warn(`${label}: bảng biến thiên dạng tabular không chuyển được, chuyển thành ảnh`);
            if (scope.kind === "q") ctx.flaggedQuestions.add(scope.number);
            blocks.push(addFig({ kind: "tex-render", source: it.src }));
          }
        } else {
          blocks.push(t);
        }
      } else {
        ctx.warn(`${label}: bảng phức tạp (lồng nhau hoặc môi trường lạ), chuyển thành ảnh`);
        blocks.push(addFig({ kind: "tex-render", source: it.src }));
      }
    }
  }
  flush();
  return blocks;
}

const MARKER_RE = /\\begin\{(chon|ds)\}|\\hsaO(?![A-Za-z])|\\KQ(?![A-Za-z])/;

function splitTasks(envBody: string): string[] {
  const masked = maskMath(envBody);
  const re = /\\task(?![A-Za-z])/g;
  const idx: number[] = [];
  let m: RegExpExecArray | null;
  // chỉ nhận \task ở mức ngoặc 0 (không nằm trong {..} của \hinhopt ...)
  while ((m = re.exec(masked))) {
    let depth = 0;
    for (let i = 0; i < m.index; i++) {
      const c = masked[i];
      if (c === "\\") i++;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
    }
    if (depth === 0) idx.push(m.index);
  }
  const parts: string[] = [envBody.slice(0, idx[0] ?? envBody.length)];
  idx.forEach((s, k) => parts.push(envBody.slice(s + "\\task".length, idx[k + 1] ?? envBody.length)));
  return parts; // parts[0] là phần trước \task đầu tiên
}

const RANGE_STRICT = /câu(?:\s+hỏi)?\s+từ\s+(?:câu\s+)?(\d+)\s+đến\s+(?:câu\s+)?(\d+)/i;
const RANGE_LOOSE = /từ\s+(?:câu\s+)?(\d+)\s+đến\s+(?:câu\s+)?(\d+)/i;
const EMBEDDED_PASSAGE = /^\s*\\(?:emph|textit)\{\s*(?:Dựa vào|Sử dụng)[^{}]*?từ\s+(?:câu\s+)?(\d+)\s+đến\s+(?:câu\s+)?(\d+)[^{}]*\}/i;

/** Dòng mở đầu cho thấy đây là lời giải/đáp án, không bao giờ là đoạn dẫn. */
const SOLUTION_LINE = /(^|\n)[\s*\-.\d]*(lời giải|hướng dẫn giải|đáp số|đáp án|giải\s*:)/i;
const PASSAGE_WORDS = /dựa vào|sử dụng|trả lời/i;

type Extras = { rest: string; solutions: string[]; dapso: string[]; problems: string[] };

/** Gỡ `\loigiai{..}`, `\begin{loigiai}..\end{loigiai}` và `\dapso{..}` khỏi một đoạn, để chúng không bao giờ lọt vào đề. */
function extractExtras(chunk: string): Extras {
  const out: Extras = { rest: chunk, solutions: [], dapso: [], problems: [] };
  const re = /\\begin\{loigiai\}|\\(loigiai|dapso)(?![A-Za-z])/;
  for (;;) {
    const s = out.rest;
    const m = re.exec(maskMath(s));
    if (!m) return out;
    let p = m.index + m[0].length;
    let body = "";
    let end = s.length;
    try {
      const opt = readOptional(s, p);
      if (opt) p = opt.end;
      if (!m[1]) {
        const tag = "\\end{loigiai}";
        const at = s.indexOf(tag, p);
        if (at < 0) throw new TexError(`thiếu ${tag}`);
        body = s.slice(p, at);
        end = at + tag.length;
      } else {
        const g = readGroup(s, skipSpaces(s, p));
        body = g.content;
        end = g.end;
      }
    } catch (e) {
      if (!(e instanceof TexError)) throw e;
      out.problems.push(`${m[1] ? `\\${m[1]}` : "\\begin{loigiai}"} viết lỗi (${e.message}); phần còn lại của câu được coi là lời giải`);
      body = s.slice(p);
    }
    let replacement = "\n";
    if (m[1] === "dapso") {
      if (body.trim() !== "") out.dapso.push(body.trim());
      // không có dấu hiệu đáp án nào khác: `\dapso` đứng ở vị trí của `\hsaO`
      if (out.dapso.length === 1 && !MARKER_RE.test(maskMath(s))) replacement = "\n\\hsaO\n";
    } else out.solutions.push(body);
    out.rest = s.slice(0, m.index) + replacement + s.slice(end);
  }
}

type PendingGroup = { id: string; range: [number, number] | null; used: boolean };

export function parseDethiExam(tex: string, file: string): ParsedExam {
  const normalized = tex.normalize("NFC").replace(/\r\n?/g, "\n");
  let s = stripComments(normalized);

  // ---- đầu đề ----
  let kind: "de" | "demh" = "de";
  let number: number | null = null;
  let sub = "";
  const preWarn: string[] = [];
  const mDe = /\\(demh|de)(?![A-Za-z])/.exec(maskMath(s));
  if (mDe) {
    try {
      let p = skipSpaces(s, mDe.index + mDe[0].length);
      const a = readGroup(s, p);
      p = a.end;
      if (mDe[1] === "demh") {
        kind = "demh";
        sub = latexToMarkup(a.content, () => {});
      } else {
        number = parseInt(a.content.trim(), 10);
        if (!Number.isFinite(number)) {
          preWarn.push(`${file}: số đề không hợp lệ "${a.content}"`);
          number = null;
        }
        const q = skipSpaces(s, p);
        if (s[q] === "{") {
          const b = readGroup(s, q);
          sub = latexToMarkup(b.content, () => {});
          p = b.end;
        }
      }
      s = s.slice(0, mDe.index) + "\n" + s.slice(p);
    } catch (e) {
      if (!(e instanceof TexError)) throw e;
      preWarn.push(`${file}: lỗi đọc \\${mDe[1]}: ${e.message}`);
    }
  } else {
    preWarn.push(`${file}: không thấy \\de{..} hoặc \\demh{..}`);
    const fm = /de(\d+)/i.exec(file);
    if (fm) number = parseInt(fm[1], 10);
  }
  const code = kind === "demh" ? "demh" : `de${pad2(number ?? 0)}`;
  const title = kind === "demh" ? sub || "Đề minh họa" : `Đề số ${pad2(number ?? 0)}${sub ? ` — ${sub}` : ""}`;
  const ctx = new Ctx(code);
  preWarn.forEach((m) => ctx.warn(m));

  // ---- \phan{..}{..} bị bỏ qua ----
  let phanCount = 0;
  for (;;) {
    const m = /\\phan(?![A-Za-z])/.exec(maskMath(s));
    if (!m) break;
    phanCount++;
    try {
      let p = skipSpaces(s, m.index + m[0].length);
      p = readGroup(s, p).end;
      const q = skipSpaces(s, p);
      if (s[q] === "{") p = readGroup(s, q).end;
      s = s.slice(0, m.index) + "\n" + s.slice(p);
    } catch (e) {
      if (!(e instanceof TexError)) throw e;
      ctx.warn(`${file}: lỗi đọc \\phan: ${e.message}`);
      s = s.slice(0, m.index) + "\n" + s.slice(m.index + m[0].length);
    }
  }
  if (phanCount > 1) ctx.warn(`${file}: có ${phanCount} lệnh \\phan; số câu được đánh liên tục từ 1`);

  // ---- tách theo \cau ----
  const masked = maskMath(s);
  const cauPositions: number[] = [];
  const cauRe = /\\cau(?![A-Za-z])/g;
  let cm: RegExpExecArray | null;
  while ((cm = cauRe.exec(masked))) cauPositions.push(cm.index);

  const groups: { id: string; content: Block[] }[] = [];
  const pendings: PendingGroup[] = [];
  const questions: ParsedQuestion[] = [];

  const addGroup = (items: Item[], range: [number, number] | null): void => {
    const index = groups.length + 1;
    const id = `g${index}`;
    const content = materialize(items, { kind: "g", index }, ctx);
    groups.push({ id, content });
    pendings.push({ id, range, used: false });
  };

  const flagQuestion = (q: ParsedQuestion) => {
    q.tags = [...new Set([...(q.tags ?? []), FLAG_TAG])];
  };
  /** Câu kế tiếp cần gắn nhãn vì có chữ lạ đứng ngay trước nó. */
  let flagNext = false;

  /** Xử lý phần chữ nằm giữa dấu hiệu đáp án của câu `after` (`prev`) và `\cau` kế tiếp. */
  const handlePassage = (items: Item[], after: number, prev?: ParsedQuestion) => {
    const meaningful = items.some((it) => (it.k === "text" ? !isIgnorableText(it.tex) : true));
    if (!meaningful) return;
    const text = items
      .filter((it): it is { k: "text"; tex: string } => it.k === "text")
      .map((it) => latexToMarkup(it.tex, () => {}))
      .join("\n\n")
      .trim();
    // đoạn dẫn chỉ được nhận khi đoạn đầu tiên nói rõ "từ X đến Y" và không có dòng nào là lời giải
    const lead = text.split("\n\n")[0];
    const strict = RANGE_STRICT.exec(lead);
    const loose = PASSAGE_WORDS.test(lead) ? RANGE_LOOSE.exec(lead) : null;
    const m = strict ?? (loose && parseInt(loose[1], 10) === after + 1 && parseInt(loose[2], 10) >= after + 1 ? loose : null);
    if (!m || SOLUTION_LINE.test(text)) {
      const where = after === 0 ? "trước câu 1" : `sau câu ${after}`;
      const kept = after === 0 ? "bị bỏ qua" : `được chuyển vào lời giải câu ${after} để không lộ cho học sinh`;
      ctx.warn(`câu ${after === 0 ? 1 : after}: có nội dung ${where} không phải đoạn dẫn (đoạn dẫn phải mở đầu bằng câu ghi "từ X đến Y"), ${kept}; kiểm tra lại`);
      if (prev) {
        prev.solution = [...(prev.solution ?? []), ...materialize(items, { kind: "q", number: after }, ctx)];
        flagQuestion(prev);
      }
      flagNext = true;
      return;
    }
    let range: [number, number] | null = [parseInt(m[1], 10), parseInt(m[2], 10)];
    if (range[0] < after + 1 || range[1] < range[0]) {
      ctx.warn(`đoạn dẫn sau câu ${after}: khoảng "từ ${range[0]} đến ${range[1]}" không hợp lệ, gắn cho câu kế tiếp`);
      range = null;
      flagNext = true;
    } else if (range[0] !== after + 1) {
      ctx.warn(`đoạn dẫn sau câu ${after}: khoảng câu bắt đầu từ ${range[0]} (không phải câu ${after + 1}), kiểm tra lại`);
    }
    addGroup(items, range);
  };

  const headEnd = cauPositions.length ? cauPositions[0] : s.length;
  const head = extractExtras(s.slice(0, headEnd));
  if (head.solutions.length || head.dapso.length) {
    ctx.warn(`${file}: có \\loigiai hoặc \\dapso đứng trước câu đầu tiên, bị bỏ qua`);
    flagNext = true;
  }
  const headItems = scanItems(head.rest, (m) => ctx.warn(`${file}: ${m}`));
  handlePassage(headItems, 0);

  cauPositions.forEach((start, idx) => {
    const number_ = idx + 1;
    const end = idx + 1 < cauPositions.length ? cauPositions[idx + 1] : s.length;
    // gỡ lời giải và đáp số trước khi đọc bất cứ thứ gì khác của câu
    const extras = extractExtras(s.slice(start, end));
    const chunk = extras.rest;
    let flag = flagNext || extras.problems.length > 0;
    flagNext = false;
    extras.problems.forEach((p) => ctx.warn(`câu ${number_}: ${p}`));
    const afterName = "\\cau".length;
    let body: string;
    let rest: string;
    try {
      const g = readGroup(chunk, skipSpaces(chunk, afterName));
      body = g.content;
      rest = chunk.slice(g.end);
    } catch (e) {
      if (!(e instanceof TexError)) throw e;
      // ngoặc trùm qua câu kế tiếp hay không đóng hẳn
      let spansNext = false;
      try {
        readGroup(s, skipSpaces(s, start + afterName));
        spansNext = true;
      } catch (e2) {
        if (!(e2 instanceof TexError)) throw e2;
      }
      if (spansNext) ctx.warn(`câu ${number_}: ngoặc của \\cau{..} trùm qua câu kế tiếp, kiểm tra lại`);
      else ctx.warn(`câu ${number_}: \\cau{..} có ngoặc không cân bằng (${e.message}); lấy toàn bộ phần còn lại làm thân câu`);
      flag = true;
      body = chunk.slice(skipSpaces(chunk, afterName) + 1);
      rest = "";
    }

    const full = `${body}\n\n${rest}`;
    const fmask = maskMath(full);
    const mk = MARKER_RE.exec(fmask);
    let type: ParsedQuestion["type"] = "short_answer";
    let stemRaw = full;
    let tailRaw = "";
    let options: string[] | null = null;
    if (!mk) {
      flag = true;
      ctx.warn(`câu ${number_}: không xác định loại (không có \\begin{chon}, \\begin{ds}, \\hsaO hay \\KQ)`);
    } else {
      stemRaw = full.slice(0, mk.index);
      let after = mk.index + mk[0].length;
      if (mk[1]) {
        const envName = mk[1];
        const endTag = `\\end{${envName}}`;
        const endIdx = full.indexOf(endTag, after);
        let envBody: string;
        if (endIdx < 0) {
          ctx.warn(`câu ${number_}: thiếu ${endTag}`);
          envBody = full.slice(after);
          after = full.length;
        } else {
          envBody = full.slice(after, endIdx);
          after = endIdx + endTag.length;
        }
        try {
          const opt = readOptional(envBody, 0);
          if (opt) envBody = envBody.slice(opt.end);
        } catch {
          /* bỏ qua */
        }
        const parts = splitTasks(envBody);
        if (parts[0].trim() !== "" && !isIgnorableText(parts[0])) ctx.warn(`câu ${number_}: có chữ nằm trước \\task đầu tiên trong ${envName}, bị bỏ qua`);
        options = parts.slice(1);
        type = envName === "chon" ? "mcq" : "true_false";
        const need = 4;
        if (options.length !== need) {
          flag = true;
          ctx.warn(`câu ${number_}: ${envName} có ${options.length} ${envName === "chon" ? "phương án" : "ý"} (cần ${need}), kiểm tra lại`);
        }
      } else if (mk[0].startsWith("\\KQ")) {
        const o = readOptional(full, after);
        if (o) after = o.end;
      }
      tailRaw = full.slice(after);
      if (MARKER_RE.test(maskMath(tailRaw))) ctx.warn(`câu ${number_}: có nhiều hơn một dấu hiệu đáp án, chỉ dùng dấu hiệu đầu tiên`);
    }

    // ---- thân câu, đoạn dẫn nhúng trong \cau{} ----
    let stemItems = scanItems(stemRaw, (m) => ctx.warn(`câu ${number_}: ${m}`));
    const tailItems = scanItems(tailRaw, (m) => ctx.warn(`sau câu ${number_}: ${m}`));
    const first = stemItems[0];
    const emb = first && first.k === "text" ? EMBEDDED_PASSAGE.exec(first.tex) : null;
    let embeddedRange: [number, number] | null = null;
    let embeddedItems: Item[] | null = null;
    if (emb) {
      const lastText = (() => {
        for (let i = stemItems.length - 1; i >= 0; i--) {
          const it = stemItems[i];
          if (it.k === "text" && !isIgnorableText(it.tex)) return i;
        }
        return -1;
      })();
      const lt = lastText >= 0 ? (stemItems[lastText] as { k: "text"; tex: string }) : null;
      const lines = lt ? lt.tex.split("\n").filter((l) => l.trim() !== "") : [];
      let split: { passage: Item[]; question: Item[] } | null = null;
      if (lt && lines.length >= 2) {
        const lastLine = lines[lines.length - 1];
        const cut = lt.tex.lastIndexOf(lastLine);
        split = {
          passage: [...stemItems.slice(0, lastText), { k: "text", tex: lt.tex.slice(0, cut) } as Item],
          question: [{ k: "text", tex: lt.tex.slice(cut) } as Item, ...stemItems.slice(lastText + 1)],
        };
      } else if (lt && lastText > 0) {
        split = { passage: stemItems.slice(0, lastText), question: stemItems.slice(lastText) };
      }
      if (split) {
        embeddedItems = split.passage;
        stemItems = split.question;
        embeddedRange = [parseInt(emb[1], 10), parseInt(emb[2], 10)];
      } else {
        ctx.warn(`câu ${number_}: có đoạn dẫn "từ ${emb[1]} đến ${emb[2]}" nằm trong thân câu nhưng không tách được khỏi câu hỏi`);
      }
    }
    // hình đứng ngay sau dấu hiệu đáp án (trước mọi chữ) thuộc về câu này
    let lead = 0;
    while (lead < tailItems.length) {
      const it = tailItems[lead];
      if (it.k === "fig" || (it.k === "text" && isIgnorableText(it.tex))) lead++;
      else break;
    }
    const leadFigs = tailItems.slice(0, lead).filter((it) => it.k === "fig");
    const tailPassage = tailItems.slice(lead);

    if (embeddedItems && embeddedRange) {
      if (number_ < embeddedRange[0] || number_ > embeddedRange[1]) ctx.warn(`câu ${number_}: đoạn dẫn nhúng nói về câu ${embeddedRange[0]}–${embeddedRange[1]}, không gồm câu này`);
      addGroup(embeddedItems, embeddedRange);
    }

    const content = materialize(stemItems, { kind: "q", number: number_ }, ctx);
    const q: ParsedQuestion = { number: number_, type, content };
    if (options) {
      const mapped = options.map((o) => materialize(scanItems(o, (m) => ctx.warn(`câu ${number_}: ${m}`)), { kind: "q", number: number_ }, ctx));
      while (mapped.length < 4) mapped.push([{ type: "text", text: "" }]);
      if (mapped.length > 4) mapped.length = 4;
      if (type === "mcq") q.choices = mapped;
      else q.statements = mapped;
    }

    content.push(...materialize(leadFigs, { kind: "q", number: number_ }, ctx));

    // ---- lời giải và đáp số ----
    const solutionRaw = [...extras.solutions];
    extras.dapso.forEach((d, k) => {
      const cell = answerCellToValue(d);
      const usable = cell.kind === "value" && cell.value !== "" && !/[\\{}]/.test(cell.value);
      if (k === 0 && type === "short_answer" && usable) q.dapso = cell.value as string;
      else solutionRaw.push(`Đáp số: ${d}`);
      if (k === 1) {
        flag = true;
        ctx.warn(`câu ${number_}: có nhiều hơn một \\dapso, kiểm tra lại`);
      }
    });
    const solution = solutionRaw.flatMap((raw) => {
      // `\dapso` nằm trong lời giải
      const inner = extractExtras(raw.replace(/\\dapso(?![A-Za-z])/g, "Đáp số: "));
      return materialize(scanItems(inner.rest, (m) => ctx.warn(`lời giải câu ${number_}: ${m}`)), { kind: "q", number: number_ }, ctx);
    });
    if (solution.length) q.solution = solution;
    if (flag || ctx.flaggedQuestions.has(number_)) flagQuestion(q);

    // gắn nhóm
    let chosen: PendingGroup | undefined;
    for (const g of pendings) {
      if (g.range ? number_ >= g.range[0] && number_ <= g.range[1] : !g.used) chosen = g;
    }
    if (chosen) {
      q.groupId = chosen.id;
      chosen.used = true;
    } else q.groupId = null;
    questions.push(q);

    handlePassage(tailPassage, number_, q);
  });

  for (const g of pendings) {
    if (!g.used) ctx.warn(`đoạn dẫn ${g.id} không gắn với câu nào${g.range ? ` (khoảng câu ${g.range[0]}–${g.range[1]})` : ""}`);
  }

  return { kind, number, code, title, groups, questions, figures: ctx.figures, warnings: ctx.warnings };
}
