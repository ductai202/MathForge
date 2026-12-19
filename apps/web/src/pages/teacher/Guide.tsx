import { marked, type Tokens } from "marked";
import { useState } from "react";
import source from "../../content/huong-dan-nhap-de.md?raw";

/** Markdown là văn bản của chính dự án (đóng gói cùng web), không có nội dung người dùng nhập, nên chèn HTML trực tiếp. */
const renderer = new marked.Renderer();
const plainLink = renderer.link;
renderer.link = function (token) {
  const html = plainLink.call(this, token);
  return token.href.includes("/tai-ve/") ? html.replace("<a ", "<a download ") : html;
};
const plainTable = renderer.table;
renderer.table = function (token) {
  return `<div class="bang">${plainTable.call(this, token)}</div>`;
};

const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

type Part =
  | { kind: "html"; html: string }
  | { kind: "heading"; depth: number; text: string; id: string }
  | { kind: "code"; text: string; lang: string };

/** Tiêu đề và khối mã (ở cấp ngoài cùng) thành phần tử React; phần còn lại giữ HTML. */
export function parseGuide(md: string): Part[] {
  return marked.lexer(md).flatMap((t): Part[] => {
    if (t.type === "space") return [];
    if (t.type === "heading") return [{ kind: "heading", depth: t.depth, text: t.text, id: slug(t.text) }];
    if (t.type === "code") return [{ kind: "code", text: t.text, lang: (t as Tokens.Code).lang ?? "" }];
    return [{ kind: "html", html: marked.parser([t], { renderer }) }];
  });
}

function CodeBlock({ text, lang }: { text: string; lang: string }) {
  const [state, setState] = useState<"" | "ok" | "fail">("");
  const prompt = lang === "prompt";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text}\n`);
      setState("ok");
    } catch {
      setState("fail");
    }
  };
  const canCopy = prompt || lang === "powershell";
  return (
    <div data-code className="bg-code-bg rounded-[10px] min-w-0">
      {canCopy && (
        <div className="flex items-center justify-between gap-3 flex-wrap px-2 pt-2">
          <span className="text-xs text-code-ink px-1">{prompt ? "Lời nhắc cho AI" : "PowerShell"}</span>
          <span className="flex items-center gap-2" aria-live="polite">
            {state === "ok" && <span className="text-xs text-code-ink">Đã sao chép</span>}
            {state === "fail" && <span className="text-xs text-code-ink">Không chép được, hãy bôi đen rồi chép.</span>}
            <button
              type="button"
              onClick={() => void copy()}
              className={`min-h-11 px-3.5 rounded-lg border-none text-[13px] font-semibold ${prompt ? "bg-blue text-white" : "bg-white text-navy"}`}
            >
              {prompt ? "Sao chép lời nhắc cho AI" : "Sao chép lệnh"}
            </button>
          </span>
        </div>
      )}
      <pre
        tabIndex={0}
        className={`m-0 p-3 text-[13px] leading-relaxed text-code-ink font-mono overflow-auto ${prompt ? "max-h-80 whitespace-pre-wrap break-words" : ""}`}
      >
        <code>{text}</code>
      </pre>
    </div>
  );
}

export default function Guide() {
  const [parts] = useState(() => parseGuide(source.replaceAll("{{SERVER}}", window.location.origin)));
  return (
    <div className="max-w-[860px] w-full flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-[26px] text-navy">Hướng dẫn nhập đề</h1>
        <span className="text-sm text-muted">Đưa đề từ file LaTeX trên máy lên web. Đề đẩy lên luôn là bản nháp.</span>
      </div>
      <nav aria-label="Mục lục" className="bg-white rounded-xl p-4">
        <ul className="list-none m-0 p-0 grid gap-x-6 sm:grid-cols-2">
          {parts.map((p) =>
            p.kind === "heading" && p.depth === 2 ? (
              <li key={p.id}>
                <a href={`#${p.id}`} className="min-h-11 flex items-center text-sm font-semibold">
                  {p.text}
                </a>
              </li>
            ) : null,
          )}
        </ul>
      </nav>
      <article className="huong-dan bg-white rounded-[14px] p-4 sm:p-6 flex flex-col gap-3 min-w-0">
        {parts.map((p, i) => {
          if (p.kind === "code") return <CodeBlock key={i} text={p.text} lang={p.lang} />;
          if (p.kind === "heading") {
            const H = p.depth === 2 ? "h2" : "h3";
            return (
              <H key={i} id={p.id}>
                {p.text}
              </H>
            );
          }
          return <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />;
        })}
      </article>
    </div>
  );
}
