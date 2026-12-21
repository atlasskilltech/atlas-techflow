"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const AXIS = "#94a3b8";
const GRID = "rgba(148,163,184,0.18)";
const ACCENT = "#10b981";

const tooltipStyle = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--foreground)",
};

export interface TrendPoint {
  label: string;
  score: number | null;
}

/**
 * Team / individual productivity-score line over months (score as %).
 * `onPointClick`: called with the index of the month clicked (anywhere in its column) that has a score.
 */
export function ScoreTrendChart({
  data,
  height = 240,
  onPointClick,
}: {
  data: TrendPoint[];
  height?: number;
  onPointClick?: (index: number) => void;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart
        data={data}
        margin={{ top: 8, right: 12, bottom: 4, left: -16 }}
        onClick={
          onPointClick
            ? (st) => {
                const i = Number(st.activeTooltipIndex ?? st.activeIndex);
                if (Number.isInteger(i) && data[i] && data[i].score !== null) onPointClick(i);
              }
            : undefined
        }
        style={onPointClick ? { cursor: "pointer" } : undefined}
      >
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
        <YAxis
          domain={[0, 1]}
          tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
          tick={{ fill: AXIS, fontSize: 11 }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(value) => {
            const v = value == null ? null : Number(value);
            return [v === null || Number.isNaN(v) ? "—" : `${Math.round(v * 100)}%`, "Score"];
          }}
        />
        <Line
          type="monotone"
          dataKey="score"
          stroke={ACCENT}
          strokeWidth={2.5}
          dot={{ r: 3, fill: ACCENT }}
          activeDot={{ r: 5 }}
          connectNulls
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export interface BarPoint {
  label: string;
  value: number | null;
  color?: string;
}

/**
 * Generic value-by-month / value-by-category bar chart.
 * `onBarClick`: called with the index of the bar clicked (anywhere in its column) that has a value.
 */
export function ValueBarChart({
  data,
  height = 240,
  asPercent = false,
  onBarClick,
}: {
  data: BarPoint[];
  height?: number;
  asPercent?: boolean;
  onBarClick?: (index: number) => void;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={data}
        margin={{ top: 8, right: 12, bottom: 4, left: -16 }}
        onClick={
          onBarClick
            ? (st) => {
                const i = Number(st.activeTooltipIndex ?? st.activeIndex);
                if (Number.isInteger(i) && data[i] && data[i].value !== null) onBarClick(i);
              }
            : undefined
        }
        style={onBarClick ? { cursor: "pointer" } : undefined}
      >
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
        <YAxis
          tick={{ fill: AXIS, fontSize: 11 }}
          tickLine={false}
          axisLine={false}
          tickFormatter={asPercent ? (v: number) => `${Math.round(v * 100)}%` : undefined}
        />
        <Tooltip
          cursor={{ fill: "rgba(148,163,184,0.1)" }}
          contentStyle={tooltipStyle}
          formatter={(value) => {
            const v = value == null ? null : Number(value);
            if (v === null || Number.isNaN(v)) return ["—", "Value"];
            return [asPercent ? `${Math.round(v * 100)}%` : v, "Value"];
          }}
        />
        <Bar dataKey="value" radius={[4, 4, 0, 0]}>
          {data.map((d, i) => (
            <Cell key={i} fill={d.color ?? ACCENT} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export interface WorkWeekPoint {
  label: string;
  claude: number;
  manual: number;
}

/** Commits per week, Claude's stacked on people's (Claude Projects summary). */
export function WeeklyWorkChart({ data, height = 220 }: { data: WorkWeekPoint[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: -16 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} />
        <YAxis allowDecimals={false} tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(16,185,129,0.06)" }} />
        <Bar dataKey="claude" name="By Claude" stackId="w" fill={ACCENT} radius={[0, 0, 0, 0]} />
        <Bar dataKey="manual" name="By people" stackId="w" fill="#94a3b8" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
