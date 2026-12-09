/** 12-month trend series for team or an individual. */
import type { CellResult, Rating, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { addMonths, endOfMonth, startOfMonth, toDate, today as todayFn } from "@/lib/utils";
import { scoreSubject } from "./engine";

export interface TrendMonth {
  label: string;
  monthStart: Date;
  monthEnd: Date;
  complete: boolean;
  score: number | null;
  rating: Rating | null;
  cells: CellResult[];
}

export interface TrendSubject {
  roleGroup: string | null;
  memberName: string | null;
}

export function trendSeries(
  wsConfig: WorkspaceConfig,
  state: WorkspaceState,
  subject: TrendSubject,
  firstMonth: string,
  now: Date,
  months = 12,
): TrendMonth[] {
  const first = startOfMonth(toDate(firstMonth) ?? todayFn());
  const today = todayFn();
  const out: TrendMonth[] = [];
  for (let i = 0; i < months; i++) {
    const monthStart = addMonths(first, i);
    const monthEnd = endOfMonth(monthStart);
    const complete = monthEnd.getTime() < today.getTime();
    const r = scoreSubject(wsConfig, state, subject.roleGroup, subject.memberName, { start: monthStart, end: monthEnd }, now);
    out.push({
      label: monthStart.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }),
      monthStart,
      monthEnd,
      complete,
      score: complete ? r.score : null,
      rating: complete ? r.rating : null,
      cells: r.cells,
    });
  }
  return out;
}
