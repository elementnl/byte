import type { Theme } from "@/constants";

export type Entry = { id: string; name: string; protein: number; calories: number };

export type Meter = {
  key: "calories" | "protein";
  label: string;
  value: string; // formatted total, e.g. "1,240"
  unit: string;
  pct: number; // 0–1, clamped
  caption: string; // "760 left" / "120 over" / "No goal set"
  over: boolean;
};

export type Day = {
  date: string;
  label: string;
  sublabel: string;
  prev: string;
  next: string | null;
  entries: Entry[];
  meters: Meter[];
  weight: DayWeight;
};

export type CalendarCell = { date: string; day: number; logged: boolean; disabled: boolean; today: boolean };

export type Calendar = {
  month: string;
  label: string;
  prev: string;
  next: string | null;
  weeks: (CalendarCell | null)[][];
};

export type Settings = { calorieGoal: number | null; proteinGoal: number | null; theme: Theme };

export type DayWeight = {
  value: number | null;
  display: string | null;
  trend: string | null; // Happy Scale-style trend weight
  direction: "up" | "down" | null; // which way the trend is heading
};

// Chart coordinates are 0–1 (y=0 is the top); text fields are for the drag-to-read headline.
export type ChartPoint = {
  x: number;
  y: number; // the weigh-in
  lineY: number; // where the line passes on this day
  clipped: boolean; // outlier pinned to the chart edge
  gap: boolean; // missed day(s) since the previous weigh-in
  label: string;
  weight: string;
  trend: string;
};

type Stat = { value: string; note: string };

export type WeightView = {
  range: string;
  todayWeight: number | null;
  stats: { high: Stat | null; low: Stat | null; latest: Stat; trend: Stat & { direction: "up" | "down" | null } } | null;
  headline: { weight: string; change: string; direction: "up" | "down" | null; period: string } | null;
  chart: {
    daily: boolean; // true: the line joins weigh-ins; false: the line is the trend
    points: ChartPoint[];
    yLabels: { y: number; label: string }[];
    ticks: { x: number; label: string }[];
  } | null;
};
