import type { Rating } from "@/lib/types";
import { fmtPct } from "@/lib/utils";

function ringColor(score: number | null): string {
  if (score === null) return "var(--muted)";
  if (score >= 0.9) return "var(--green)";
  if (score >= 0.75) return "var(--primary)";
  if (score >= 0.6) return "var(--amber)";
  return "var(--red)";
}

export function ScoreRing({
  score,
  rating,
  size = 132,
}: {
  score: number | null;
  rating: Rating | null;
  size?: number;
}) {
  const pct = score === null ? 0 : Math.max(0, Math.min(1, score));
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = ringColor(score);
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset 0.5s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-foreground">{fmtPct(score, 0)}</span>
        <span className="text-[11px] font-medium text-muted">{rating ?? "No data"}</span>
      </div>
    </div>
  );
}
