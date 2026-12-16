import { Fragment, useMemo, type ReactNode } from "react";
import katex from "katex";
import { KATEX_MACROS, parseInlineMarkup, type InlineNode } from "@ttc/core";

function Math({ tex, display }: { tex: string; display: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(tex, {
        displayMode: display,
        macros: { ...KATEX_MACROS },
        throwOnError: false,
        strict: "ignore",
      });
    } catch {
      return null;
    }
  }, [tex, display]);
  if (html === null) return <span>{display ? `$$${tex}$$` : `$${tex}$`}</span>;
  return <span className={display ? "block my-2 overflow-x-auto" : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
}

function renderNodes(nodes: InlineNode[]): ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return <Fragment key={i}>{n.v}</Fragment>;
      case "math":
        return <Math key={i} tex={n.v} display={n.display} />;
      case "b":
        return <strong key={i}>{renderNodes(n.children)}</strong>;
      case "i":
        return <em key={i}>{renderNodes(n.children)}</em>;
    }
  });
}

/**
 * Hiển thị chuỗi markup của TTC: **đậm**, *nghiêng*, $công thức$, $$công thức khối$$,
 * đoạn cách nhau bằng dòng trống. `inline` dùng cho chỗ chỉ chứa được chữ trong dòng (phương án, ô bảng).
 */
export function RichText({ text, inline = false }: { text: string; inline?: boolean }) {
  const paras = useMemo(() => parseInlineMarkup(text), [text]);
  if (inline) {
    return (
      <span>
        {paras.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && <br />}
            {renderNodes(p)}
          </Fragment>
        ))}
      </span>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {paras.map((p, i) => (
        <p key={i} className="m-0 leading-[1.6]">
          {renderNodes(p)}
        </p>
      ))}
    </div>
  );
}
