import { Fragment, useId, type JSX } from "react";
import { variationLabels, variationText, type VariationBlock } from "@ttc/core";
import { LABEL_W, ROW_D, ROW_F, ROW_X, layoutVariation } from "../lib/variation-layout";
import { RichText } from "./RichText";
import { TableScroll } from "./TableScroll";

const ROW_F_TOP = ROW_X + ROW_D;

export function VariationTable({ block }: { block: VariationBlock }): JSX.Element {
  const markerId = useId();
  const layout = layoutVariation(block);
  const labels = variationLabels(block);
  const alt = variationText(block);

  return (
    <TableScroll>
      <div
        role="img"
        aria-label={alt}
        className="relative shrink-0 select-none text-sm"
        style={{ width: layout.width, height: layout.height }}
      >
        <svg
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              refX={8}
              refY={5}
              markerWidth={6}
              markerHeight={6}
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="currentColor" />
            </marker>
          </defs>

          <rect
            x={0.5}
            y={0.5}
            width={layout.width - 1}
            height={layout.height - 1}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.3}
            strokeWidth={1}
          />
          <line x1={0} y1={ROW_X} x2={layout.width} y2={ROW_X} stroke="currentColor" strokeOpacity={0.3} strokeWidth={1} />
          <line x1={0} y1={ROW_F_TOP} x2={layout.width} y2={ROW_F_TOP} stroke="currentColor" strokeOpacity={0.3} strokeWidth={1} />
          <line x1={LABEL_W} y1={0} x2={LABEL_W} y2={layout.height} stroke="currentColor" strokeOpacity={0.3} strokeWidth={1} />

          {layout.bars.map((bar, i) => {
            const y1 = bar.row === "d" ? ROW_X : ROW_F_TOP;
            const y2 = bar.row === "d" ? ROW_F_TOP : layout.height;
            return (
              <g key={i}>
                <line x1={bar.x - 2} y1={y1} x2={bar.x - 2} y2={y2} stroke="currentColor" strokeWidth={1.25} />
                <line x1={bar.x + 2} y1={y1} x2={bar.x + 2} y2={y2} stroke="currentColor" strokeWidth={1.25} />
              </g>
            );
          })}

          {layout.arrows.map((a, i) => (
            <line
              key={i}
              data-arrow=""
              x1={a.x1}
              y1={a.y1}
              x2={a.x2}
              y2={a.y2}
              stroke="currentColor"
              strokeWidth={1.25}
              markerEnd={`url(#${markerId})`}
            />
          ))}
        </svg>

        <div
          aria-hidden="true"
          className="absolute flex items-center justify-center whitespace-nowrap"
          style={{ left: 0, top: 0, width: LABEL_W, height: ROW_X }}
        >
          <RichText inline text={labels.x} />
        </div>
        <div
          aria-hidden="true"
          className="absolute flex items-center justify-center whitespace-nowrap"
          style={{ left: 0, top: ROW_X, width: LABEL_W, height: ROW_D }}
        >
          <RichText inline text={labels.d} />
        </div>
        <div
          aria-hidden="true"
          className="absolute flex items-center justify-center whitespace-nowrap"
          style={{ left: 0, top: ROW_F_TOP, width: LABEL_W, height: ROW_F }}
        >
          <RichText inline text={labels.f} />
        </div>

        {block.points.map((p, i) => {
          const col = layout.cols[i]!;
          return (
            <Fragment key={`p-${i}`}>
              <div
                aria-hidden="true"
                className="absolute flex items-center justify-center whitespace-nowrap"
                style={{ left: col.x, top: ROW_X / 2, transform: "translate(-50%, -50%)" }}
              >
                <RichText inline text={p.x} />
              </div>
              {p.d === "0" && (
                <div
                  aria-hidden="true"
                  className="absolute flex items-center justify-center whitespace-nowrap"
                  style={{ left: col.x, top: ROW_X + ROW_D / 2, transform: "translate(-50%, -50%)" }}
                >
                  <RichText inline text="$0$" />
                </div>
              )}
            </Fragment>
          );
        })}

        {block.signs.map((s, i) => {
          if (!s) return null;
          const leftCol = layout.cols[i]!;
          const rightCol = layout.cols[i + 1]!;
          const midX = (leftCol.x + leftCol.w / 2 + rightCol.x - rightCol.w / 2) / 2;
          return (
            <div
              key={`s-${i}`}
              aria-hidden="true"
              className="absolute flex items-center justify-center whitespace-nowrap"
              style={{ left: midX, top: ROW_X + ROW_D / 2, transform: "translate(-50%, -50%)" }}
            >
              <RichText inline text={s === "-" ? "$-$" : "$+$"} />
            </div>
          );
        })}

        {layout.values.map((v, i) => (
          <div
            key={`v-${i}`}
            aria-hidden="true"
            className="absolute flex items-center justify-center whitespace-nowrap"
            style={{ left: v.x, top: v.y, transform: "translate(-50%, -50%)" }}
          >
            <RichText inline text={v.text} />
          </div>
        ))}
      </div>
    </TableScroll>
  );
}
