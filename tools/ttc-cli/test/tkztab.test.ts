import { describe, expect, it } from "vitest";
import { tkzTabToVariation } from "../src/tex/tkztab";

const src = String.raw`\begin{tikzpicture}
\tkzTabInit[lgt=1.5,espcl=2]{$x$/1,$y'$/1,$y$/2}{$-\infty$,$0$,$2$,$+\infty$}
\tkzTabLine{,+,0,-,0,+,}
\tkzTabVar{-/$-\infty$,+/$0$,-/$-4$,+/$+\infty$}
\end{tikzpicture}`;

describe("tkzTabToVariation", () => {
  it("converts tkz-tab", () => {
    const b = tkzTabToVariation(src)!;
    expect(b.labels).toEqual({ x: "$x$", d: "$y'$", f: "$y$" });
    expect(b.signs).toEqual(["+", "-", "+"]);
    expect(b.points.map((p) => p.f)).toEqual([
      { text: "$-\\infty$", at: "low" }, { text: "$0$", at: "high" }, { text: "$-4$", at: "low" }, { text: "$+\\infty$", at: "high" },
    ]);
  });

  it("double bar and R", () => {
    const h = tkzTabToVariation(String.raw`\tkzTabInit{$x$/1,$y'$/1,$y$/2}{$-\infty$,$1$,$+\infty$}\tkzTabLine{,-,d,-,}\tkzTabVar{+/$1$,-D+/$-\infty$/$+\infty$,-/$1$}`)!;
    expect(h.points[1]).toEqual({ x: "$1$", d: "||", left: { text: "$-\\infty$", at: "low" }, right: { text: "$+\\infty$", at: "high" } });
    const r = tkzTabToVariation(String.raw`\tkzTabInit{$x$/1,$y'$/1,$y$/2}{$-\infty$,$0$,$+\infty$}\tkzTabLine{,+,z,+,}\tkzTabVar{-/$-\infty$,R,+/$+\infty$}`)!;
    expect(r.points[1]).toEqual({ x: "$0$", d: "0" });
  });

  it("returns null for anything else", () => {
    expect(tkzTabToVariation(String.raw`\draw (0,0)--(1,1);`)).toBeNull();
    expect(tkzTabToVariation(src.replace("+/$0$", "+H/$0$"))).toBeNull();
  });

  it("handles commas inside braces/math, t mark, and +D-/+D+/-D- variants", () => {
    const b = tkzTabToVariation(String.raw`\tkzTabInit{$x$/1,$f'(x)$/1,$f(x)$/2}{$-\infty$,$1,5$,$+\infty$}\tkzTabLine{,+,d,-,}\tkzTabVar{-/$-\infty$,+D+/$+\infty$/$+\infty$,-/$-\infty$}`)!;
    expect(b.points[1]).toEqual({
      x: "$1,5$",
      d: "||",
      left: { text: "$+\\infty$", at: "high" },
      right: { text: "$+\\infty$", at: "high" },
    });
    const tMark = tkzTabToVariation(String.raw`\tkzTabInit{$x$/1,$y'$/1,$y$/2}{$-\infty$,$0$,$+\infty$}\tkzTabLine{,+,t,+,}\tkzTabVar{-/$-\infty$,R,+/$+\infty$}`)!;
    expect(tMark.points[1]).toEqual({ x: "$0$" });
  });
});
