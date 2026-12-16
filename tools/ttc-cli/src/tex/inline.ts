import { TexError, readGroup, readOptional } from "./reader";

type Warn = (m: string) => void;
type Style = { italic: boolean; bold: boolean };

const ITALIC = new Set(["textit", "emph", "textsl", "underline", "uline"]);
const BOLD = new Set(["textbf", "bfseries_arg"]);
/** Lệnh nhận 1 đối số, chỉ lấy nội dung bên trong. */
const TRANSPARENT = new Set(["text", "textrm", "textsf", "texttt", "textnormal", "textup", "textmd", "textsc", "mbox", "hbox", "fbox", "makebox", "shortstack", "cellcolor_dummy"]);
/** Lệnh không có đối số, bị xoá không cảnh báo (xếp trang, cỡ chữ ...). */
const VOID = new Set([
  "noindent", "hsaO", "small", "footnotesize", "scriptsize", "tiny", "large", "Large", "LARGE", "normalsize", "centering",
  "raggedright", "raggedleft", "clearpage", "newpage", "cleardoublepage", "hfill", "vfill", "bigskip", "medskip", "smallskip",
  "nobreak", "allowbreak", "relax", "strut", "bfseries", "itshape", "normalfont", "sffamily", "rmfamily", "ttfamily", "mdseries",
  "upshape", "oNhoe_dummy", "okq", "indent", "break", "protect", "leavevmode",
]);
/** Lệnh nhận đúng 1 đối số (có thể kèm [..] phía trước) bị xoá không cảnh báo. */
const DROP1 = new Set(["vspace", "needspace", "hspace", "addvspace", "vphantom", "hphantom", "label", "color", "rowcolor", "cellcolor", "columncolor"]);
/** Lệnh nhận 2 đối số bị xoá không cảnh báo. */
const DROP2 = new Set(["setlength", "renewcommand", "newcommand", "providecommand", "setcounter", "addtolength"]);
/** Lệnh chỉ nhận [..] tuỳ chọn bị xoá. */
const DROP_OPT = new Set(["pagebreak", "nopagebreak", "linebreak", "nolinebreak", "KQ"]);
/** Biểu tượng giữ khoảng trắng đứng sau. */
const SYMBOLS: Record<string, string> = { ldots: "…", dots: "…", cdots: "…", degree: "°", quad: " ", qquad: " ", textbackslash: "\\\\", oNhoe: "???" };

/** Mở rộng các macro riêng của `dethi.sty` mà KaTeX không biết, bên trong công thức. */
export function expandMath(m: string): string {
  let out = "";
  let i = 0;
  while (i < m.length) {
    if (m[i] !== "\\") {
      out += m[i++];
      continue;
    }
    const nm = /^\\([A-Za-z]+)/.exec(m.slice(i, i + 24));
    if (!nm) {
      out += m.slice(i, i + 2);
      i += 2;
      continue;
    }
    const name = nm[1];
    const after = i + nm[0].length;
    const simple: Record<string, string> = {
      R: "\\mathbb{R}", N: "\\mathbb{N}", Z: "\\mathbb{Z}", Q: "\\mathbb{Q}",
      imp: "\\Rightarrow", sqq: "\\Leftrightarrow", st: "\\mid", sd: "\\operatorname{sđ}", oNhoe: "\\text{???}",
    };
    if (name in simple) {
      out += simple[name];
      i = after;
      // tránh dính chữ cái vào lệnh phía sau: \mathbb{R}x vẫn đúng vì có }
      continue;
    }
    if (name === "vect" || name === "abs" || name === "heva" || name === "hoac") {
      try {
        let p = after;
        while (/\s/.test(m[p] ?? "")) p++;
        const g = readGroup(m, p);
        const inner = expandMath(g.content);
        if (name === "vect") out += `\\overrightarrow{${inner}}`;
        else if (name === "abs") out += `\\left\\lvert ${inner}\\right\\rvert`;
        else if (name === "heva") out += `\\left\\{\\begin{aligned}${inner}\\end{aligned}\\right.`;
        else out += `\\left[\\begin{aligned}${inner}\\end{aligned}\\right.`;
        i = g.end;
        continue;
      } catch (e) {
        if (!(e instanceof TexError)) throw e;
      }
    }
    out += nm[0];
    i = after;
  }
  return out;
}

class Out {
  s = "";
  constructor(private keepLead = false) {}
  space() {
    if ((this.s === "" && !this.keepLead) || /[ \n]$/.test(this.s)) return;
    this.s += " ";
  }
  raw(t: string) {
    this.s += t;
  }
  para() {
    this.s = this.s.replace(/ +$/, "");
    if (this.s === "" || this.s.endsWith("\n\n")) return;
    this.s += this.s.endsWith("\n") ? "\n" : "\n\n";
  }
  brk() {
    this.s = this.s.replace(/ +$/, "");
    if (this.s === "" || this.s.endsWith("\n")) return;
    this.s += "\n";
  }
  text(t: string) {
    // t đã sạch khoảng trắng đặc biệt
    this.s += t;
  }
}

function wrapEmphasis(inner: string, mark: string): string {
  const core = inner.trim();
  if (core === "") return inner;
  const lead = inner.slice(0, inner.length - inner.trimStart().length);
  const trail = inner.slice(inner.trimEnd().length);
  const wrapped = core
    .split(/(\n+)/)
    .map((p) => (p.trim() === "" || p.startsWith("\n") ? p : `${mark}${p.trim()}${mark}`))
    .join("");
  return lead + wrapped + trail;
}

/**
 * Chuyển nội dung TeX trong dòng sang markup của TTC (`*nghiêng*`, `**đậm**`, `$..$`, `$$..$$`, dòng trống tách đoạn).
 * Một dấu xuống dòng đơn trong markup là ngắt dòng cứng (`\\`); xuống dòng đơn trong nguồn TeX được coi là khoảng trắng.
 */
export function latexToMarkup(tex: string, warn: Warn = () => {}): string {
  const src = tex.replace(/\r\n?/g, "\n");
  const out = new Out();
  const listStack: { kind: "itemize" | "enumerate"; n: number }[] = [];
  convert(src, { italic: false, bold: false }, out, warn, listStack);
  return out.s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function convert(src: string, st: Style, out: Out, warn: Warn, lists: { kind: "itemize" | "enumerate"; n: number }[]): void {
  const sub = (inner: string, style: Style): string => {
    const o = new Out(true);
    convert(inner, style, o, warn, lists);
    return o.s;
  };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];

    if (c === "$") {
      const dbl = src[i + 1] === "$";
      const open = dbl ? 2 : 1;
      let j = i + open;
      let end = -1;
      while (j < n) {
        if (src[j] === "\\") {
          j += 2;
          continue;
        }
        if (src[j] === "$" && (!dbl || src[j + 1] === "$")) {
          end = j;
          break;
        }
        j++;
      }
      if (end < 0) {
        warn("dấu $ mở công thức nhưng không đóng, giữ nguyên là chữ");
        out.raw("\\$");
        i += 1;
        continue;
      }
      const body = expandMath(src.slice(i + open, end));
      out.raw(dbl ? `$$${body}$$` : `$${body}$`);
      i = end + open;
      continue;
    }

    if (c === "\\") {
      const nx = src[i + 1] ?? "";
      if (!/[A-Za-z]/.test(nx)) {
        i += 2;
        switch (nx) {
          case "\\": {
            // \\ hoặc \\[2pt]
            const mm = /^\*?(\[\s*-?[\d.]+\s*(?:pt|em|ex|cm|mm|bp)\s*\])?/.exec(src.slice(i));
            if (mm) i += mm[0].length;
            out.brk();
            break;
          }
          case "(":
          case "[": {
            const close = nx === "(" ? "\\)" : "\\]";
            const e = src.indexOf(close, i);
            if (e < 0) {
              warn(`công thức \\${nx} không đóng`);
              break;
            }
            const body = expandMath(src.slice(i, e));
            out.raw(nx === "(" ? `$${body}$` : `$$${body}$$`);
            i = e + 2;
            break;
          }
          case "{": out.raw("{"); break;
          case "}": out.raw("}"); break;
          case "%": out.raw("%"); break;
          case "&": out.raw("&"); break;
          case "#": out.raw("#"); break;
          case "_": out.raw("_"); break;
          case "$": out.raw("\\$"); break;
          case " ": out.space(); break;
          case ",": case ";": case ":": out.space(); break;
          case "!": case "/": case "-": case "@": break;
          case "\n": out.space(); break;
          default:
            warn(`ký tự điều khiển TeX chưa hỗ trợ: \\${nx}`);
        }
        continue;
      }
      // lệnh chữ cái
      let j = i + 1;
      while (j < n && /[A-Za-z]/.test(src[j])) j++;
      const name = src.slice(i + 1, j);
      i = j;
      if (src[i] === "*") i++; // \vspace*
      const skipWs = () => {
        while (i < n && /\s/.test(src[i])) i++;
      };

      if (name === "par") {
        skipWs();
        out.para();
        continue;
      }
      if (name in SYMBOLS) {
        out.raw(SYMBOLS[name]);
        continue; // giữ khoảng trắng đứng sau
      }
      if (VOID.has(name)) {
        skipWs();
        continue;
      }
      if (DROP_OPT.has(name)) {
        const o = readOptional(src, i);
        if (o) i = o.end;
        skipWs();
        continue;
      }
      if (DROP1.has(name) || DROP2.has(name)) {
        const o = readOptional(src, i);
        if (o) i = o.end;
        const count = DROP2.has(name) ? 2 : 1;
        for (let k = 0; k < count; k++) {
          skipWs();
          if (src[i] === "{") {
            try {
              i = readGroup(src, i).end;
            } catch (e) {
              if (!(e instanceof TexError)) throw e;
              warn(`\\${name}: ngoặc không cân bằng`);
              i = n;
            }
          } else if (src[i] === "\\") {
            // \setlength\tabcolsep{4pt}
            const m2 = /^\\[A-Za-z]+/.exec(src.slice(i));
            if (m2) i += m2[0].length;
          }
        }
        skipWs();
        continue;
      }
      if (name === "begin" || name === "end") {
        skipWs();
        let env = "";
        if (src[i] === "{") {
          const g = readGroup(src, i);
          env = g.content.trim();
          i = g.end;
        }
        if (name === "begin") {
          const o = readOptional(src, i);
          if (o && env !== "itemize" && env !== "enumerate") i = o.end;
        }
        if (env === "center" || env === "flushleft" || env === "flushright" || env === "minipage" || env === "quote") {
          if (env === "minipage" && name === "begin" && src[i] === "{") {
            try {
              i = readGroup(src, i).end;
            } catch {
              /* bỏ qua */
            }
          }
          out.para();
        } else if (env === "itemize" || env === "enumerate") {
          if (name === "begin") {
            warn(`môi trường \\begin{${env}} chưa hỗ trợ đầy đủ, chuyển thành các dòng văn bản`);
            lists.push({ kind: env, n: 0 });
          } else lists.pop();
          out.para();
        } else if (env === "tabular" || env === "array") {
          warn(`bảng \\${name}{${env}} nằm ngoài vị trí được hỗ trợ, bỏ qua`);
        } else {
          warn(`môi trường \\${name}{${env}} chưa hỗ trợ`);
        }
        continue;
      }
      if (name === "item") {
        const o = readOptional(src, i);
        if (o) i = o.end;
        skipWs();
        const top = lists[lists.length - 1];
        if (!top) {
          warn("\\item nằm ngoài danh sách");
          out.para();
        } else {
          top.n++;
          out.para();
          out.raw(top.kind === "enumerate" ? `${top.n}. ` : "- ");
        }
        continue;
      }
      if (name === "textcolor") {
        // \textcolor{màu}{chữ}: bỏ màu, giữ chữ
        skipWs();
        if (src[i] === "{") i = readGroup(src, i).end;
        skipWs();
        if (src[i] === "{") {
          const g = readGroup(src, i);
          i = g.end;
          out.text(sub(g.content, st));
        }
        continue;
      }
      if (ITALIC.has(name) || BOLD.has(name) || TRANSPARENT.has(name)) {
        if (name === "shortstack" || name === "makebox" || name === "fbox") {
          const o = readOptional(src, i);
          if (o) i = o.end;
        }
        skipWs();
        if (src[i] !== "{") {
          warn(`\\${name} thiếu đối số {..}`);
          continue;
        }
        let g: { content: string; end: number };
        try {
          g = readGroup(src, i);
        } catch (e) {
          if (!(e instanceof TexError)) throw e;
          warn(`\\${name}: ngoặc không cân bằng`);
          i = n;
          continue;
        }
        i = g.end;
        const style = { ...st };
        let mark = "";
        if (ITALIC.has(name) && !st.italic && !st.bold) {
          style.italic = true;
          mark = "*";
        } else if (ITALIC.has(name)) {
          style.italic = true; // lồng nhau: không thêm dấu
        } else if (BOLD.has(name) && !st.bold) {
          style.bold = true;
          mark = "**";
        }
        const inner = sub(g.content, style);
        const text = mark ? wrapEmphasis(inner, mark) : inner;
        const core = text.trim();
        if (/^\s/.test(text)) {
          if (/^\s*\n/.test(text) && core) out.brk();
          else out.space();
        }
        if (core) out.text(core);
        if (core && /\s$/.test(text)) out.space();
        continue;
      }
      // lệnh lạ
      skipWs();
      if (src[i] === "{") {
        try {
          const g = readGroup(src, i);
          warn(`lệnh TeX chưa hỗ trợ: \\${name}{...}, giữ lại nội dung`);
          i = g.end;
          const inner = sub(g.content, st);
          out.text(inner);
        } catch (e) {
          if (!(e instanceof TexError)) throw e;
          warn(`lệnh TeX chưa hỗ trợ: \\${name} (ngoặc không cân bằng)`);
          i = n;
        }
      } else {
        warn(`lệnh TeX chưa hỗ trợ: \\${name}`);
      }
      continue;
    }

    if (c === "{") {
      try {
        const g = readGroup(src, i);
        i = g.end;
        out.text(sub(g.content, st));
      } catch (e) {
        if (!(e instanceof TexError)) throw e;
        warn("ngoặc { không cân bằng");
        i++;
      }
      continue;
    }
    if (c === "}") {
      warn("ngoặc } thừa");
      i++;
      continue;
    }
    if (c === "\n") {
      let j = i;
      let nl = 0;
      while (j < n && /\s/.test(src[j])) {
        if (src[j] === "\n") nl++;
        j++;
      }
      if (nl >= 2) out.para();
      else out.space();
      i = j;
      continue;
    }
    if (c === " " || c === "\t") {
      out.space();
      i++;
      continue;
    }
    if (c === "~") {
      out.raw(" ");
      i++;
      continue;
    }
    if (c === "*") {
      out.raw("\\*");
      i++;
      continue;
    }
    if (src.startsWith("---", i)) {
      out.raw("—");
      i += 3;
      continue;
    }
    if (src.startsWith("--", i)) {
      out.raw("–");
      i += 2;
      continue;
    }
    if (src.startsWith("``", i)) {
      out.raw("“");
      i += 2;
      continue;
    }
    if (src.startsWith("''", i)) {
      out.raw("”");
      i += 2;
      continue;
    }
    out.raw(c);
    i++;
  }
}
