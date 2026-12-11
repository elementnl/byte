import { WEIGHT_UNIT, type WeightRange } from "@/constants";
import type { DayWeight, WeightView } from "@/lib/types";
import { addDays, format, toUTC } from "./dates";
import { db } from "./supabase";

type Row = { date: string; weight: number };

const fmt = (v: number) => v.toFixed(1);
const daysBetween = (a: string, b: string) => Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 864e5);

// Weigh-ins for a user in [from, to], oldest first. from = null → all.
// ponytail: PostgREST caps at 1000 rows (~3 years of daily weigh-ins); paginate if that's ever hit.
export async function fetchWeights(userId: string, from: string | null, to: string): Promise<Row[]> {
  let q = db().from("byte_weights").select("date, weight").eq("user_id", userId).lte("date", to).order("date");
  if (from) q = q.gte("date", from);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((r) => ({ date: r.date, weight: Number(r.weight) }));
}

// Mean of weigh-ins in the 7 days ending on `date`. ponytail: O(n) per call, fine for personal data.
export function movingAvg(rows: Row[], date: string) {
  const from = addDays(date, -6);
  const win = rows.filter((r) => r.date >= from && r.date <= date);
  return win.length ? win.reduce((s, r) => s + r.weight, 0) / win.length : null;
}

// `rows` must cover the 13 days ending on `date` (this week's avg vs last week's).
export function dayWeight(rows: Row[], date: string): DayWeight {
  const value = rows.find((r) => r.date === date)?.weight ?? null;
  const avg = movingAvg(rows, date);
  const lastWeek = movingAvg(rows, addDays(date, -7));
  const diff = avg === null || lastWeek === null ? 0 : Math.round((avg - lastWeek) * 10);
  return {
    value,
    display: value === null ? null : fmt(value),
    avg: avg === null ? null : fmt(avg),
    direction: diff > 0 ? "up" : diff < 0 ? "down" : null,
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

// `rows` must include the 6 days before the range start so the first averages are complete.
export function weightView(rows: Row[], range: WeightRange, today: string): WeightView {
  const start = rangeStart(range, today) ?? rows[0]?.date ?? today;
  const points = rows.filter((r) => r.date >= start).map((r) => ({ ...r, avg: movingAvg(rows, r.date)! }));
  const todayWeight = rows.find((r) => r.date === today)?.weight ?? null;
  if (!points.length) return { range, todayWeight, headline: null, chart: null };

  const first = points[0];
  const last = points[points.length - 1];
  const change = Math.round((last.avg - first.avg) * 10) / 10; // trend change, so one noisy day doesn't skew it
  // A week is too short for a 7-day average to mean anything: plot the weigh-ins themselves.
  const daily = range === "7";

  // Scale to the trend and the typical weigh-ins, so one stray entry can't flatten the chart.
  // Outliers (far from their trend, by a median-based tolerance) are pinned to the chart's edge instead.
  const mid = median(points.map((p) => p.weight));
  const ref = (p: (typeof points)[number]) => (daily ? mid : p.avg);
  const tolerance = Math.max(2.5, 3 * median(points.map((p) => Math.abs(p.weight - ref(p)))));
  const inliers = points.filter((p) => Math.abs(p.weight - ref(p)) <= tolerance).map((p) => p.weight);
  const values = daily ? inliers : [...points.map((p) => p.avg), ...inliers];
  const pad = Math.max((Math.max(...values) - Math.min(...values)) * 0.15, 1);
  const lo = Math.min(...values) - pad;
  const hi = Math.max(...values) + pad;
  const y = (v: number) => (hi - v) / (hi - lo);
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
  const span = Math.max(daysBetween(start, today), 1);

  return {
    range,
    todayWeight,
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
        lineY: clamp(y(daily ? p.weight : p.avg)),
        clipped: y(p.weight) < 0 || y(p.weight) > 1,
        gap: i > 0 && daysBetween(points[i - 1].date, p.date) > 1, // missed day(s) before this one
        label: p.date === today ? "Today" : format(p.date, { weekday: "short", month: "short", day: "numeric" }),
        weight: `${fmt(p.weight)} ${WEIGHT_UNIT}`,
        avg: `${fmt(p.avg)} ${WEIGHT_UNIT}`,
      })),
      yLabels: [hi, (hi + lo) / 2, lo].map((v) => ({ y: y(v), label: v.toFixed(0) })),
      ticks: ticks(range, start, today, span),
    },
  };
}
