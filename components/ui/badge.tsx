import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { KpiStatus, Rating, Source } from "@/lib/types";

type Tone = "neutral" | "green" | "amber" | "red" | "primary" | "slate";

const tones: Record<Tone, string> = {
  neutral: "bg-surface-2 text-foreground border-border",
  green: "bg-green-soft text-green border-transparent",
  amber: "bg-amber-soft text-amber border-transparent",
  red: "bg-red-soft text-red border-transparent",
  primary: "bg-accent text-primary border-transparent",
  slate: "bg-surface-2 text-muted border-border",
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function statusTone(status: KpiStatus): Tone {
  switch (status) {
    case "On target":
      return "green";
    case "Watch":
      return "amber";
    case "Below target":
      return "red";
    case "Not applicable":
      return "slate";
    default:
      return "neutral";
  }
}

export function ratingTone(rating: Rating | null): Tone {
  switch (rating) {
    case "Excellent":
      return "green";
    case "Good":
      return "primary";
    case "Needs improvement":
      return "amber";
    case "Critical focus":
      return "red";
    default:
      return "neutral";
  }
}

export function RatingBadge({ rating }: { rating: Rating | null }) {
  return <Badge tone={ratingTone(rating)}>{rating ?? "—"}</Badge>;
}

export function SourceBadge({ source }: { source: Source }) {
  if (source === "sync") {
    return (
      <Badge tone="green" className="font-semibold">
        ⟳ Portal sync
      </Badge>
    );
  }
  return source === "claude" ? (
    <Badge tone="primary" className="font-semibold">
      ✦ Claude
    </Badge>
  ) : (
    <Badge tone="slate">Manual</Badge>
  );
}
