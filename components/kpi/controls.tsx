"use client";

import { DateRangeFilter, MonthFilter } from "@/components/ui/filter-pills";

/** The reporting period of the KPI views, as a date filter pill. */
export function DateRangeControl({
  start,
  end,
  onChange,
}: {
  start: string;
  end: string;
  onChange: (next: { start: string; end: string }) => void;
  compact?: boolean;
}) {
  return <DateRangeFilter label="Period" start={start} end={end} onChange={onChange} />;
}

/** The first month a trend starts from, as a month filter pill. `value` is an ISO date. */
export function MonthControl({
  value,
  onChange,
  label = "First month",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  return <MonthFilter label={label} value={value} onChange={onChange} />;
}
