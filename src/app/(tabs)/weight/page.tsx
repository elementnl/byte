"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { WEIGHT_RANGES, type WeightRange } from "@/constants";
import type { WeightView } from "@/lib/types";
import { CaretDown, CaretUp } from "@phosphor-icons/react";
import { GlassSegmented } from "@/components/Glass";
import { NavBar } from "@/components/NavBar";
import { WeightChart } from "@/components/WeightChart";

const LABELS: Record<WeightRange, string> = { "7": "7D", "30": "30D", "90": "90D", all: "All" };

// Happy Scale-style summary: past-7-day high and low, latest weigh-in, and the trend with its weekly rate.
function StatTiles({ stats }: { stats: NonNullable<WeightView["stats"]> }) {
  const tiles = [
    { key: "high", label: "High", sub: "Past 7 days", stat: stats.high },
    { key: "low", label: "Low", sub: "Past 7 days", stat: stats.low },
    { key: "latest", label: "Latest", stat: stats.latest },
    { key: "trend", label: "Trend", stat: stats.trend },
  ];
  return (
    <div className="stat-tiles">
      {tiles.map(({ key, label, sub, stat }) => (
        <div key={key} className={`stat-tile ${key}`}>
          <small>{label}</small>
          <strong>{stat?.value ?? "—"}</strong>
          <span>
            {key === "trend" && stats.trend.direction === "down" && <CaretDown size={11} weight="fill" aria-label="down" />}
            {key === "trend" && stats.trend.direction === "up" && <CaretUp size={11} weight="fill" aria-label="up" />}
            {stat?.note ?? sub}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function WeightPage() {
  const [range, setRange] = useState<WeightRange>("30");
  const [view, setView] = useState<WeightView | null>(null);
  const [scrub, setScrub] = useState<number | null>(null); // chart point being read, if any

  const load = useCallback(() => {
    api<WeightView>(`/api/weight?range=${range}`).then(setView, () => {});
  }, [range]);

  useEffect(load, [load]);

  const point = scrub === null ? null : (view?.chart?.points[scrub] ?? null);

  return (
    <main className="screen">
      <NavBar title="Weight" />

      <div style={{ margin: "12px 0 20px" }}>
        <GlassSegmented
          options={WEIGHT_RANGES}
          labels={LABELS}
          value={range}
          onChange={(r) => {
            setScrub(null);
            setRange(r);
          }}
        />
      </div>

      {!view ? null : view.chart && view.headline ? (
        <div key={view.range} className="enter">
          <div className="headline">
            {point ? (
              <>
                <strong>{point.weight}</strong>
                <div>
                  {point.label}
                  {!view.chart.daily && <span>· Trend {point.trend}</span>}
                </div>
              </>
            ) : (
              <>
                <strong>{view.headline.weight}</strong>
                <div>
                  {view.headline.direction === "up" && <CaretUp size={14} weight="fill" aria-label="up" />}
                  {view.headline.direction === "down" && <CaretDown size={14} weight="fill" aria-label="down" />}
                  <b>{view.headline.change}</b> {view.headline.period}
                </div>
              </>
            )}
          </div>
          <div className="card">
            <WeightChart chart={view.chart} active={scrub} onScrub={setScrub} />
            <div className="legend">
              {view.chart.daily ? (
                <>
                  <span className="legend-line" /> Weigh-ins
                </>
              ) : (
                <>
                  <span className="legend-dot" /> Weigh-in <span className="legend-line" /> Trend
                </>
              )}
              {view.chart.points.some((p) => p.gap) && (
                <>
                  <span className="legend-line faded" /> Missed days
                </>
              )}
            </div>
          </div>
          {view.stats && <StatTiles stats={view.stats} />}
        </div>
      ) : (
        <div className="empty">
          <strong>No weigh-ins yet</strong>
          Log your weight to see your trend.
        </div>
      )}

    </main>
  );
}
