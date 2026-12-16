declare module "katex" {
  export interface KatexOptions {
    displayMode?: boolean;
    throwOnError?: boolean;
    macros?: Record<string, string>;
    strict?: boolean | string;
    output?: "html" | "mathml" | "htmlAndMathml";
  }
  export function renderToString(tex: string, options?: KatexOptions): string;
  const katex: { renderToString: typeof renderToString };
  export default katex;
}
declare module "katex/dist/katex.min.css";
