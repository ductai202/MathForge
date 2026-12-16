export type InlineNode =
  | { t: "text"; v: string }
  | { t: "math"; v: string; display: boolean }
  | { t: "b" | "i"; children: InlineNode[] };

/** Tìm vị trí đóng của `$`/`$$` (bỏ qua ký tự bị escape). -1 nếu không có. */
function findMathClose(s: string, from: number, delim: string): number {
  for (let j = from; j < s.length; j++) {
    if (s[j] === "\\") {
      j++;
      continue;
    }
    if (s.startsWith(delim, j)) return j;
  }
  return -1;
}

/** Tìm vị trí đóng của `*` hoặc `**` ở mức hiện tại (bỏ qua escape, công thức, và cặp `**` khi tìm `*`). */
function findEmphClose(s: string, from: number, delim: "*" | "**"): number {
  for (let j = from; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") {
      j++;
      continue;
    }
    if (c === "$") {
      const d = s.startsWith("$$", j) ? "$$" : "$";
      const e = findMathClose(s, j + d.length, d);
      if (e >= 0) j = e + d.length - 1;
      continue;
    }
    if (c === "*") {
      if (delim === "**") {
        if (s.startsWith("**", j)) return j;
      } else if (s.startsWith("**", j)) {
        // cặp ** lồng bên trong: nhảy qua phần bold nếu nó đóng được
        const e = findEmphClose(s, j + 2, "**");
        if (e >= 0) {
          j = e + 1;
          continue;
        }
        j++;
      } else {
        return j;
      }
    }
  }
  return -1;
}

function parseInline(s: string): InlineNode[] {
  const out: InlineNode[] = [];
  let buf = "";
  const flush = () => {
    if (buf) {
      const last = out[out.length - 1];
      if (last && last.t === "text") last.v += buf;
      else out.push({ t: "text", v: buf });
      buf = "";
    }
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\\" && (s[i + 1] === "*" || s[i + 1] === "$")) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (c === "$") {
      const d = s.startsWith("$$", i) ? "$$" : "$";
      const e = findMathClose(s, i + d.length, d);
      if (e > i + d.length) {
        flush();
        out.push({ t: "math", v: s.slice(i + d.length, e), display: d === "$$" });
        i = e + d.length;
        continue;
      }
      buf += c;
      i++;
      continue;
    }
    if (c === "*") {
      const d = s.startsWith("**", i) ? "**" : "*";
      const e = findEmphClose(s, i + d.length, d);
      if (e > i + d.length) {
        flush();
        out.push({ t: d === "**" ? "b" : "i", children: parseInline(s.slice(i + d.length, e)) });
        i = e + d.length;
        continue;
      }
      buf += c;
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

/** Tách đoạn (dòng trống) rồi đọc **đậm**, *nghiêng*, $công thức$, $$công thức khối$$. Không bao giờ throw. */
export function parseInlineMarkup(text: string): InlineNode[][] {
  return text
    .split(/\n[ \t]*\n(?:[ \t]*\n)*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .map(parseInline);
}
