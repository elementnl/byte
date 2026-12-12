// Run: npm run check
import assert from "node:assert/strict";
import { addDays, isDate } from "./dates";
import { calendar, dayMeta, meter } from "./log";
import { parseEntry, parseGoal, parseWeight } from "./validate";
import { dayWeight, trendSeries, weightView } from "./weight";

assert.equal(addDays("2026-03-01", -1), "2026-02-28");
assert.equal(addDays("2024-12-31", 1), "2025-01-01");
assert.ok(isDate("2024-02-29") && !isDate("2026-02-30") && !isDate("nope"));

const today = "2026-11-06";
assert.equal(dayMeta(today, today).label, "Today");
assert.equal(dayMeta(today, today).next, null);
assert.equal(dayMeta("2026-11-05", today).label, "Yesterday");
assert.equal(dayMeta("2026-11-05", today).next, today);

const cal = calendar("2026-11", today, new Set(["2026-11-02"]));
assert.equal(cal.next, null);
assert.equal(cal.weeks[0][0]?.date, "2026-11-01"); // Nov 1 2026 is a Sunday
const cells = cal.weeks.flat();
assert.ok(cells.find((c) => c?.date === "2026-11-02")?.logged);
assert.ok(cells.find((c) => c?.date === "2026-11-07")?.disabled);
assert.equal(calendar("2026-10", today, new Set()).next, "2026-11");

assert.deepEqual([meter("protein", 160, 150).caption, meter("protein", 160, 150).pct], ["10g over", 1]);
assert.equal(meter("calories", 500, null).caption, "No goal set");

assert.deepEqual(parseEntry({ name: " Eggs ", protein: "12.34", calories: "140" }), { name: "Eggs", protein: 12.3, calories: 140 });
assert.equal(typeof parseEntry({ name: "", protein: 1, calories: 1 }), "string");
assert.equal(typeof parseEntry({ name: "x", protein: "", calories: 1 }), "string");
assert.equal(parseGoal("", 100), null);
assert.equal(parseGoal("-5", 100), undefined);

const w = [
  { date: "2026-10-30", weight: 190 }, // outside the 7-day window for 11-06
  { date: "2026-11-01", weight: 186 },
  { date: "2026-11-04", weight: 184 },
  { date: "2026-11-06", weight: 182 },
];
const dw = dayWeight(w, "2026-11-06");
assert.deepEqual([dw.value, dw.display], [182, "182.0"]);
assert.ok(Number(dw.trend) > 182 && Number(dw.trend) < 190); // smoothed, between the weigh-ins
assert.equal(dw.direction, "down"); // avg 184 now vs 190 a week ago
assert.equal(dayWeight([w[3]], "2026-11-06").direction, null);
assert.equal(dayWeight(w, "2026-11-05").value, null);
const wv = weightView(w, "7", today);
assert.equal(wv.chart?.points.length, 3); // 10-31..11-06
assert.deepEqual(wv.chart?.points.map((p) => p.gap), [false, true, true]); // 11-01, 11-04, 11-06
assert.equal(wv.chart?.ticks.length, 7);
assert.equal(wv.todayWeight, 182);
assert.deepEqual(wv.headline, { weight: "182.0 lbs", change: "4.6 lbs", direction: "down", period: "Past week" }); // trend change across the week
assert.equal(wv.chart?.points.at(-1)?.x, 1);
// One bad entry gets pinned to the edge instead of stretching the scale
const odd = [180, 181, 156, 180.5, 180, 179.5].map((weight, i) => ({ date: addDays(today, i - 5), weight }));
const ov = weightView(odd, "7", today).chart!;
assert.ok(ov.points[2].clipped && !ov.points[0].clipped);
assert.ok(Number(ov.yLabels[2].label) > 170);
assert.equal(weightView([], "30", today).chart, null);
assert.equal(parseWeight("182.46"), 182.5);
assert.equal(parseWeight(true), null);

// Trend vs Happy Scale, on the weigh-ins from its logbook (it showed 164.7, ↓1.3/wk on 12-12)
const hs = [167.7, 167.0, 167.4, 167.0, 165.2, 168.0, 165.5, 164.8, 164.5, 163.8];
const hsRows = [1, 2, 3, 4, 5, 7, 9, 10, 11, 12].map((d, i) => ({ date: `2026-12-${String(d).padStart(2, "0")}`, weight: hs[i] }));
const hsEnd = trendSeries(hsRows).get("2026-12-12")!;
console.log("trend vs Happy Scale 164.7, -1.3/wk:", hsEnd.trend.toFixed(2), hsEnd.perWeek.toFixed(2));
assert.ok(Math.abs(hsEnd.trend - 164.7) < 0.7 && hsEnd.perWeek < 0);
const hsStats = weightView(hsRows, "30", "2026-12-12").stats!;
assert.deepEqual(hsStats.high, { value: "168.0", note: "5 days ago" });
assert.deepEqual(hsStats.low, { value: "163.8", note: "Today" });
assert.equal(hsStats.latest.value, "163.8");
assert.equal(hsStats.trend.direction, "down");

console.log("ok");
