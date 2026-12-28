import type { JSX } from "react";
import {
  VariationBlockSchema,
  type VariationBlock,
  type VariationLevel,
  type VariationPoint,
  type VariationValue,
} from "@ttc/core";

const MAX_POINTS = 9;
const MIN_POINTS = 2;

const INPUT = "h-10 w-full min-w-0 border border-border rounded-md px-2 text-sm bg-white box-border";
const SELECT = "h-10 border border-border rounded-md px-2 text-sm bg-white box-border";
const BTN = "min-h-11 px-3 rounded-lg border border-border bg-white text-xs font-semibold text-navy disabled:opacity-45";

const LEVELS: { value: VariationLevel; label: string }[] = [
  { value: "high", label: "Cao" },
  { value: "mid", label: "Giữa" },
  { value: "low", label: "Thấp" },
];

export function variationError(block: VariationBlock): string | null {
  const parsed = VariationBlockSchema.safeParse(block);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  if (!issue) return "Bảng biến thiên chưa hợp lệ.";
  if (issue.path[0] === "signs" && typeof issue.path[1] === "number") {
    return `Dấu và chiều mũi tên không khớp ở khoảng ${issue.path[1] + 1}.`;
  }
  if (issue.code === "custom") return issue.message;
  if (issue.path[0] === "points" && typeof issue.path[1] === "number") {
    return `Điểm ${issue.path[1] + 1} còn ô trống.`;
  }
  return "Bảng biến thiên chưa hợp lệ.";
}

function isDiscontinuous(p: VariationPoint): boolean {
  return p.left !== undefined || p.right !== undefined;
}

function LevelSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: VariationLevel;
  onChange: (at: VariationLevel) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as VariationLevel)} className={`${SELECT} max-w-full`}>
      {LEVELS.map((l) => (
        <option key={l.value} value={l.value}>
          {l.label}
        </option>
      ))}
    </select>
  );
}

export function VariationForm({
  name,
  block,
  onChange,
}: {
  name: string;
  block: VariationBlock;
  onChange: (b: VariationBlock) => void;
}): JSX.Element {
  const n = block.points.length;
  const err = variationError(block);

  const setPoint = (i: number, p: VariationPoint) =>
    onChange({ ...block, points: block.points.map((x, k) => (k === i ? p : x)) });

  const setSign = (i: number, sign: "+" | "-" | "") =>
    onChange({ ...block, signs: block.signs.map((s, k) => (k === i ? sign : s)) });

  const setLabel = (key: "x" | "d" | "f", value: string) => {
    const next = { ...block.labels, [key]: value || undefined };
    const hasAny = next.x || next.d || next.f;
    onChange({ ...block, labels: hasAny ? next : undefined });
  };

  const toggleDiscontinuous = (i: number, checked: boolean) => {
    const p = block.points[i]!;
    if (checked) {
      const next: VariationPoint = { x: p.x, d: p.d ?? "||" };
      if (i > 0) next.left = p.f ?? { text: "$-\\infty$", at: "low" };
      if (i < n - 1) next.right = i === 0 ? (p.f ?? { text: "$+\\infty$", at: "high" }) : { text: "$+\\infty$", at: "high" };
      setPoint(i, next);
    } else {
      const val: VariationValue = p.left ?? p.right ?? { text: "$0$", at: "mid" };
      const next: VariationPoint = { x: p.x, ...(p.d && p.d !== "||" ? { d: p.d } : {}), f: val };
      setPoint(i, next);
    }
  };

  const addPoint = () => {
    if (n >= MAX_POINTS) return;
    const nextPoint: VariationPoint = { x: "$+\\infty$", f: { text: "$+\\infty$", at: "mid" } };
    onChange({
      ...block,
      points: [...block.points, nextPoint],
      signs: [...block.signs, ""],
    });
  };

  const removePoint = (i: number) => {
    if (n <= MIN_POINTS) return;
    const signToDrop = i === 0 ? 0 : i - 1;
    const nextPoints = block.points
      .filter((_, k) => k !== i)
      .map((pt, idx, arr) => {
        if (idx === 0 && pt.left && pt.right) {
          const { left: _, ...rest } = pt;
          return rest;
        }
        if (idx === arr.length - 1 && pt.left && pt.right) {
          const { right: _, ...rest } = pt;
          return rest;
        }
        return pt;
      });
    onChange({
      ...block,
      points: nextPoints,
      signs: block.signs.filter((_, k) => k !== signToDrop),
    });
  };

  return (
    <div role="group" aria-label={name} className="flex flex-col gap-2.5">
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-muted">
          Nhãn dòng x
          <input
            aria-label={`${name} – nhãn dòng x`}
            value={block.labels?.x ?? ""}
            placeholder="$x$"
            onChange={(e) => setLabel("x", e.target.value)}
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-muted">
          Nhãn đạo hàm
          <input
            aria-label={`${name} – nhãn đạo hàm`}
            value={block.labels?.d ?? ""}
            placeholder="$f'(x)$"
            onChange={(e) => setLabel("d", e.target.value)}
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-muted">
          Nhãn hàm số
          <input
            aria-label={`${name} – nhãn hàm số`}
            value={block.labels?.f ?? ""}
            placeholder="$f(x)$"
            onChange={(e) => setLabel("f", e.target.value)}
            className={INPUT}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {block.points.map((p, i) => {
          const split = isDiscontinuous(p);
          return (
            <div key={i} className="bg-white border border-border rounded-lg p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-navy">Điểm {i + 1}</span>
                <div className="flex items-center gap-2">
                  <label className="min-h-11 inline-flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={split}
                      onChange={(e) => toggleDiscontinuous(i, e.target.checked)}
                      className="w-4 h-4"
                    />
                    Gián đoạn
                  </label>
                  {n > MIN_POINTS && (
                    <button
                      type="button"
                      aria-label={`${name} – xoá điểm ${i + 1}`}
                      onClick={() => removePoint(i)}
                      className="min-h-11 px-2.5 rounded-lg border border-border bg-white text-xs font-semibold text-bad"
                    >
                      Xoá điểm
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <input
                  aria-label={`${name} – điểm ${i + 1} (x)`}
                  value={p.x}
                  placeholder="x"
                  onChange={(e) => setPoint(i, { ...p, x: e.target.value })}
                  className={INPUT}
                />
                <select
                  aria-label={`${name} – đạo hàm tại điểm ${i + 1}`}
                  value={p.d ?? ""}
                  onChange={(e) => {
                    const v = e.target.value as "" | "0" | "||";
                    const next = { ...p };
                    if (v) next.d = v;
                    else delete next.d;
                    setPoint(i, next);
                  }}
                  className={`${SELECT} max-w-full`}
                >
                  <option value="">Đạo hàm: —</option>
                  <option value="0">Đạo hàm: 0</option>
                  <option value="||">Đạo hàm: ‖</option>
                </select>
              </div>

              {!split ? (
                <div className="flex gap-1.5">
                  <input
                    aria-label={`${name} – giá trị tại điểm ${i + 1}`}
                    value={p.f?.text ?? ""}
                    placeholder="Giá trị f(x)"
                    onChange={(e) => {
                      const text = e.target.value;
                      if (text === "" && i > 0 && i < n - 1) {
                        const next = { ...p };
                        delete next.f;
                        setPoint(i, next);
                      } else {
                        setPoint(i, { ...p, f: { text, at: p.f?.at ?? "mid" } });
                      }
                    }}
                    className={INPUT}
                  />
                  <LevelSelect
                    label={`${name} – vị trí tại điểm ${i + 1}`}
                    value={p.f?.at ?? "mid"}
                    onChange={(at) => setPoint(i, { ...p, f: { text: p.f?.text ?? "", at } })}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {i > 0 && (
                    <div className="flex gap-1.5">
                      <input
                        aria-label={`${name} – giới hạn trái điểm ${i + 1}`}
                        value={p.left?.text ?? ""}
                        placeholder="Giới hạn trái"
                        onChange={(e) =>
                          setPoint(i, { ...p, left: { text: e.target.value, at: p.left?.at ?? "low" } })
                        }
                        className={INPUT}
                      />
                      <LevelSelect
                        label={`${name} – vị trí giới hạn trái điểm ${i + 1}`}
                        value={p.left?.at ?? "low"}
                        onChange={(at) =>
                          setPoint(i, { ...p, left: { text: p.left?.text ?? "", at } })
                        }
                      />
                    </div>
                  )}
                  {i < n - 1 && (
                    <div className="flex gap-1.5">
                      <input
                        aria-label={`${name} – giới hạn phải điểm ${i + 1}`}
                        value={p.right?.text ?? ""}
                        placeholder="Giới hạn phải"
                        onChange={(e) =>
                          setPoint(i, { ...p, right: { text: e.target.value, at: p.right?.at ?? "high" } })
                        }
                        className={INPUT}
                      />
                      <LevelSelect
                        label={`${name} – vị trí giới hạn phải điểm ${i + 1}`}
                        value={p.right?.at ?? "high"}
                        onChange={(at) =>
                          setPoint(i, { ...p, right: { text: p.right?.text ?? "", at } })
                        }
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-end gap-2 flex-wrap">
        {block.signs.map((s, i) => (
          <label key={i} className="flex flex-col gap-1 text-xs font-semibold text-navy">
            {`Dấu khoảng ${i + 1}`}
            <select
              value={s}
              onChange={(e) => setSign(i, e.target.value as "+" | "-" | "")}
              className={`${SELECT} max-w-full`}
            >
              <option value="+">+</option>
              <option value="-">−</option>
              <option value="">Trống</option>
            </select>
          </label>
        ))}
        <button type="button" onClick={addPoint} disabled={n >= MAX_POINTS} className={BTN}>
          Thêm điểm
        </button>
      </div>

      {err && (
        <div role="alert" className="bg-bad-bg text-bad rounded-lg px-3 py-2 text-xs">
          {err}
        </div>
      )}
    </div>
  );
}
