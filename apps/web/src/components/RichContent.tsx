import type { Block } from "@ttc/core";
import { RichText } from "./RichText";
import { TableScroll } from "./TableScroll";
import { VariationTable } from "./VariationTable";

export const ASSET_BASE = "/api/v1/assets/";

function resolveSrc(src: string, assetBase: string): string {
  return src.startsWith("asset:") ? `${assetBase}${src.slice("asset:".length)}` : src;
}

export function RichContent({ blocks, assetBase = ASSET_BASE }: { blocks: Block[]; assetBase?: string }) {
  if (blocks.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {blocks.map((b, i) => {
        if (b.type === "text") return <RichText key={i} text={b.text} />;
        if (b.type === "variation") return <VariationTable key={i} block={b} />;
        if (b.type === "image") {
          return (
            <figure key={i} className="m-0">
              <img
                src={resolveSrc(b.src, assetBase)}
                alt={b.alt ?? ""}
                loading="lazy"
                style={b.widthPct ? { width: `${b.widthPct}%` } : undefined}
                className="max-w-full h-auto"
              />
            </figure>
          );
        }
        const headerRows = b.headerRows ?? 0;
        return (
          <TableScroll key={i}>
            <table className="border-collapse text-sm text-center">
              {headerRows > 0 && (
                <thead>
                  {b.rows.slice(0, headerRows).map((row, r) => (
                    <tr key={r}>
                      {row.map((c, k) => (
                        <th
                          key={k}
                          scope="col"
                          colSpan={c.colSpan}
                          rowSpan={c.rowSpan}
                          className="border border-border px-3 py-1.5 bg-bg font-semibold"
                        >
                          <RichText inline text={c.text} />
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
              )}
              <tbody>
                {b.rows.slice(headerRows).map((row, r) => (
                  <tr key={r}>
                    {row.map((c, k) => (
                      <td key={k} colSpan={c.colSpan} rowSpan={c.rowSpan} className="border border-border px-3 py-1.5">
                        <RichText inline text={c.text} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        );
      })}
    </div>
  );
}
