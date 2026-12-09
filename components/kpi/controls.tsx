"use client";

import { CalendarRange } from "lucide-react";
import { Input } from "@/components/ui/field";

export function DateRangeControl({
  start,
  end,
  onChange,
  compact = false,
}: {
  start: string;
  end: string;
  onChange: (next: { start: string; end: string }) => void;
  compact?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div>
        {!compact && <label className="mb-1 block text-xs font-medium text-muted">Period start</label>}
        <Input
          type="date"
          aria-label="Period start"
          value={start}
          onChange={(e) => onChange({ start: e.target.value, end })}
          className="h-9 w-[9.5rem]"
        />
      </div>
      <span className="pb-2 text-muted">
        <CalendarRange className="h-4 w-4" />
      </span>
      <div>
        {!compact && <label className="mb-1 block text-xs font-medium text-muted">Period end</label>}
        <Input
          type="date"
          aria-label="Period end"
          value={end}
          onChange={(e) => onChange({ start, end: e.target.value })}
          className="h-9 w-[9.5rem]"
        />
      </div>
    </div>
  );
}

export function MonthControl({
  value,
  onChange,
  label = "First month",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  // value is an ISO date; bind to a month input (YYYY-MM)
  const month = value ? value.slice(0, 7) : "";
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-muted">{label}</label>
      <Input
        type="month"
        aria-label={label}
        value={month}
        onChange={(e) => onChange(e.target.value ? `${e.target.value}-01` : "")}
        className="h-9 w-[9.5rem]"
      />
    </div>
  );
}
