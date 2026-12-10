import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-emerald-700 text-sm font-bold text-white shadow-sm",
        className,
      )}
      aria-hidden
    >
      AT
    </span>
  );
}

export function Wordmark({ compact = false, onDark = false }: { compact?: boolean; onDark?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <Logo />
      {!compact && (
        <div className="leading-tight">
          <div className={cn("text-sm font-bold tracking-tight", onDark ? "text-white" : "text-foreground")}>
            ATLAS <span className="text-primary">TechFlow</span>
          </div>
          <div className={cn("text-[10px] font-medium", onDark ? "text-slate-400" : "text-muted")}>
            Atlas SkillTech University
          </div>
        </div>
      )}
    </div>
  );
}
