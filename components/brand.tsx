import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-blue-600 text-sm font-bold text-white shadow-sm",
        className,
      )}
      aria-hidden
    >
      AT
    </span>
  );
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <Logo />
      {!compact && (
        <div className="leading-tight">
          <div className="text-sm font-bold tracking-tight text-foreground">
            ATLAS <span className="text-primary">TechFlow</span>
          </div>
          <div className="text-[10px] font-medium text-muted">Atlas SkillTech University</div>
        </div>
      )}
    </div>
  );
}
