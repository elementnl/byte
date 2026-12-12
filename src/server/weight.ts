import { WEIGHT_UNIT, type WeightRange } from "@/constants";
import type { DayWeight, WeightView } from "@/lib/types";
import { addDays, format, toUTC } from "./dates";
import { db } from "./supabase";

type Row = { date: string; weight: number };

const fmt = (v: number) => v.toFixed(1);
const daysBetween = (a: string, b: string) => Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 864e5);

// Weigh-ins for a user in [from, to], oldest first. from = null → all.
// Newest-first with a cap, then reversed: past PostgREST's 1000-row limit the oldest drop off, which the
// trend has long forgotten anyway. ponytail: paginate if the All chart ever needs more than ~3 years.
export async function fetchWeights(userId: string, from: string | null, to: string): Promise<Row[]> {
  let q = db().from("byte_weights").select("date, weight").eq("user_id", userId).lte("date", to);
  if (from) q = q.gte("date", from);
  const { data, error } = await q.order("date", { ascending: false }).limit(1000);
  if (error) throw error;
  return (data ?? []).map((r) => ({ date: r.date, weight: Number(r.weight) })).reverse();
}

// Trend weight, Happy Scale style: a smoothed weight that also tracks its own rate of change.
// Each weigh-in projects the trend forward by its slope, then nudges it toward the scale reading;
// the slope is nudged toward how far the trend just moved. Fit to Happy Scale's own numbers
// (within ~0.2 lb); tune ALPHA (reaction to the scale) and BETA (how fast the rate adapts) here.
const ALPHA = 0.35;
const BETA = 0.1;
const MAX_PROJECT_DAYS = 7; // after a long break, don't extrapolate the old rate too far

export type TrendPoint = { trend: number; perWeek: number };

export function trendSeries(rows: Row[]): Map<string, TrendPoint> {
  const out = new Map<string, TrendPoint>();
  let level = 0;
  let slope = 0; // lbs per day
  rows.forEach((r, i) => {
    if (i === 0) level = r.weight;
    else {
      const gap = Math.max(daysBetween(rows[i - 1].date, r.date), 1);
      const projected = level + slope * Math.min(gap, MAX_PROJECT_DAYS);
      const a = 1 - (1 - ALPHA) ** gap; // a longer gap gives the new reading more say
      const next = projected + a * (r.weight - projected);
      slope = BETA * ((next - level) / gap) + (1 - BETA) * slope;
      level = next;
    }
    out.set(r.date, { trend: level, perWeek: slope * 7 });
  });
  return out;
}

// Trend as of `date`: the latest weigh-in on or before it.
function trendOn(rows: Row[], series: Map<string, TrendPoint>, date: string) {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].date <= date) return series.get(rows[i].date)!;
  return null;
}

const direction = (perWeek: number) => {
  const r = Math.round(perWeek * 10);
  return r > 0 ? ("up" as const) : r < 0 ? ("down" as const) : null;
};

// `rows`: every weigh-in up to `date` (the trend builds on the whole history).
export function dayWeight(rows: Row[], date: string): DayWeight {
  const value = rows.find((r) => r.date === date)?.weight ?? null;
  const t = trendOn(rows, trendSeries(rows), date);
  return {
    value,
    display: value === null ? null : fmt(value),
    trend: t ? fmt(t.trend) : null,
    direction: t ? direction(t.perWeek) : null,
  };
}

const ago = (date: string, today: string) => {
  const n = daysBetween(date, today);
  return n === 0 ? "Today" : n === 1 ? "Yesterday" : `${n} days ago`;
};

// High / low of the past 7 days, latest weigh-in, and the current trend with its weekly rate.
function stats(rows: Row[], series: Map<string, TrendPoint>, today: string): WeightView["stats"] {
  const last = rows.at(-1);
  if (!last) return null;
  const week = rows.filter((r) => r.date >= addDays(today, -6));
  const pick = (better: (a: Row, b: Row) => boolean) =>
    week.length ? week.reduce((best, r) => (better(r, best) ? r : best)) : null;
  const high = pick((a, b) => a.weight >= b.weight); // ties go to the most recent
  const low = pick((a, b) => a.weight <= b.weight);
  const t = series.get(last.date)!;
  const rate = Math.abs(Math.round(t.perWeek * 10) / 10);
  return {
    high: high && { value: fmt(high.weight), note: ago(high.date, today) },
    low: low && { value: fmt(low.weight), note: ago(low.date, today) },
    latest: { value: fmt(last.weight), note: ago(last.date, today) },
    trend: { value: fmt(t.trend), note: rate === 0 ? "Steady" : `${fmt(rate)} ${WEIGHT_UNIT}/wk`, direction: direction(t.perWeek) },
  };
}

const PERIODS: Record<WeightRange, string> = { "7": "Past week", "30": "Past 30 days", "90": "Past 90 days", all: "All time" };

export function rangeStart(range: WeightRange, today: string) {
  return range === "all" ? null : addDays(today, -(Number(range) - 1));
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Axis labels along the bottom: weekdays for a week, then dates spaced to fit.
function ticks(range: WeightRange, start: string, today: string, span: number) {
  const at = (d: string, label: string) => ({ x: daysBetween(start, d) / span, label });
  if (range === "7") {
    return Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((d) => at(d, format(d, { weekday: "narrow" })));
  }
  const step = range === "30" ? 7 : range === "90" ? 30 : Math.max(Math.round(span / 3), 1);
  const out = [];
  for (let back = 0; back <= span; back += step) {
    const d = addDays(today, -back);
    out.unshift(at(d, back === 0 ? "Today" : format(d, span > 300 ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" })));
  }
  return out.filter((t) => t.label === "Today" || t.x > 0.08 || out.length < 3); // keep labels from colliding with the left edge
}

// `rows`: every weigh-in up to today (the trend builds on the whole history).
export function weightView(rows: Row[], range: WeightRange, today: string): WeightView {
  const start = rangeStart(range, today) ?? rows[0]?.date ?? today;
  const series = trendSeries(rows);
  const points = rows.filter((r) => r.date >= start).map((r) => ({ ...r, trendValue: series.get(r.date)!.trend }));
  const todayWeight = rows.find((r) => r.date === today)?.weight ?? null;
  const summary = stats(rows, series, today);
  if (!points.length) return { range, todayWeight, stats: summary, headline: null, chart: null };

  const first = points[0];
  const last = points[points.length - 1];
  const change = Math.round((last.trendValue - first.trendValue) * 10) / 10; // trend change, so one noisy day doesn't skew it
  // Over a single week the weigh-ins themselves are the story: plot them, not the trend.
  const daily = range === "7";

  // Scale to the trend and the typical weigh-ins, so one stray entry can't flatten the chart.
  // Outliers (far from their trend, by a median-based tolerance) are pinned to the chart's edge instead.
  const mid = median(points.map((p) => p.weight));
  const ref = (p: (typeof points)[number]) => (daily ? mid : p.trendValue);
  const tolerance = Math.max(2.5, 3 * median(points.map((p) => Math.abs(p.weight - ref(p)))));
  const inliers = points.filter((p) => Math.abs(p.weight - ref(p)) <= tolerance).map((p) => p.weight);
  const values = daily ? inliers : [...points.map((p) => p.trendValue), ...inliers];
  const pad = Math.max((Math.max(...values) - Math.min(...values)) * 0.15, 1);
  const lo = Math.min(...values) - pad;
  const hi = Math.max(...values) + pad;
  const y = (v: number) => (hi - v) / (hi - lo);
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
  const span = Math.max(daysBetween(start, today), 1);

  return {
    range,
    todayWeight,
    stats: summary,
    headline: {
      weight: `${fmt(last.weight)} ${WEIGHT_UNIT}`,
      change: `${fmt(Math.abs(change))} ${WEIGHT_UNIT}`,
      direction: change > 0 ? "up" : change < 0 ? "down" : null,
      period: PERIODS[range],
    },
    chart: {
      daily,
      points: points.map((p, i) => ({
        x: daysBetween(start, p.date) / span,
        y: clamp(y(p.weight)),
        lineY: clamp(y(daily ? p.weight : p.trendValue)),
        clipped: y(p.weight) < 0 || y(p.weight) > 1,
        gap: i > 0 && daysBetween(points[i - 1].date, p.date) > 1, // missed day(s) before this one
        label: p.date === today ? "Today" : format(p.date, { weekday: "short", month: "short", day: "numeric" }),
        weight: `${fmt(p.weight)} ${WEIGHT_UNIT}`,
        trend: `${fmt(p.trendValue)} ${WEIGHT_UNIT}`,
      })),
      yLabels: [hi, (hi + lo) / 2, lo].map((v) => ({ y: y(v), label: v.toFixed(0) })),
      ticks: ticks(range, start, today, span),
    },
  };
}
