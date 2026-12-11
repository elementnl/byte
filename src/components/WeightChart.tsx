"use client";

import { useId } from "react";
import type { WeightView } from "@/lib/types";

type Chart = NonNullable<WeightView["chart"]>;

const W = 320;
const H = 180;
const PAD = { l: 8, r: 36, t: 10, b: 24 };
const px = (v: number) => PAD.l + v * (W - PAD.l - PAD.r);
const py = (v: number) => PAD.t + v * (H - PAD.t - PAD.b);

// Monotone cubic (Fritsch–Carlson): a smooth curve that never overshoots the real points.
// Returns one Bézier piece per pair of points, so each can be styled on its own.
function pieces(pts: [number, number][]) {
  const n = pts.length;
  const d = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0] || 1)); // secant slopes
  const m = pts.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      m[i] = (3 / Math.sqrt(s)) * a * d[i];
      m[i + 1] = (3 / Math.sqrt(s)) * b * d[i];
    }
  }
  return pts.slice(0, -1).map(([x0, y0], i) => {
    const [x1, y1] = pts[i + 1];
    const h = (x1 - x0) / 3;
    return `M${x0},${y0} C${x0 + h},${y0 + m[i] * h} ${x1 - h},${y1 - m[i + 1] * h} ${x1},${y1}`;
  });
}

type Props = { chart: Chart; active: number | null; onScrub: (index: number | null) => void };

export function WeightChart({ chart, active, onScrub }: Props) {
  const clip = useId();
  // On the daily line, skip pinned outliers rather than diving to the edge; the bridge over them reads as a gap.
  const onLine = chart.points.flatMap((p, i) => (chart.daily && p.clipped ? [] : [i]));
  const line: [number, number][] = onLine.map((i) => [px(chart.points[i].x), py(chart.points[i].lineY)]);
  const faded = onLine.slice(1).map((j, k) => j - onLine[k] > 1 || chart.points[j].gap);
  const all: [number, number][] = chart.points.map((p) => [px(p.x), py(p.lineY)]);
  const hit = active === null ? null : chart.points[active];

  // Drag (or hover) across the chart to read the nearest day.
  function scrub(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    all.forEach(([lx], i) => Math.abs(lx - x) < Math.abs(all[best][0] - x) && (best = i));
    onScrub(best);
  }

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weight over time">
      <defs>
        <clipPath id={clip}>
          <rect className="chart-reveal" x={0} y={0} width={W} height={H} />
        </clipPath>
      </defs>

      {chart.yLabels.map((l) => (
        <g key={l.label}>
          <line className="chart-grid" x1={PAD.l} x2={W - PAD.r} y1={py(l.y)} y2={py(l.y)} />
          <text className="chart-text" x={W - PAD.r + 6} y={py(l.y) + 4}>
            {l.label}
          </text>
        </g>
      ))}

      {chart.ticks.map((t) => (
        <text key={`${t.x}-${t.label}`} className="chart-text" x={px(t.x)} y={H - 6} textAnchor={t.x > 0.95 ? "end" : t.x < 0.05 ? "start" : "middle"}>
          {t.label}
        </text>
      ))}

      <g clipPath={`url(#${clip})`}>
        {pieces(line).map((d, i) => (
          <path key={i} className={`chart-line${faded[i] ? " gap" : ""}`} d={d} />
        ))}
        {chart.points.map((p, i) => (
          <circle
            key={i}
            className={`chart-dot${chart.daily ? " on-line" : ""}${p.clipped ? " clipped" : ""}`}
            cx={px(p.x)}
            cy={py(p.clipped || !chart.daily ? p.y : p.lineY)}
            r={chart.daily ? 3.5 : 3}
          />
        ))}
      </g>

      {hit && (
        <g className="chart-scrub" pointerEvents="none">
          <line x1={px(hit.x)} x2={px(hit.x)} y1={PAD.t} y2={H - PAD.b} />
          <circle cx={px(hit.x)} cy={py(hit.lineY)} r={5} />
        </g>
      )}

      <rect
        className="chart-hit"
        x={0}
        y={0}
        width={W}
        height={H}
        onPointerDown={scrub}
        onPointerMove={(e) => (e.buttons || e.pointerType === "mouse") && scrub(e)}
        onPointerUp={(e) => e.pointerType !== "mouse" && onScrub(null)}
        onPointerLeave={() => onScrub(null)}
        onPointerCancel={() => onScrub(null)}
      />
    </svg>
  );
}
