/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

/**
 * Brand assets. BRAND_BASE is the single place that controls where the logo
 * files are served from. The logos live in this project's folder on the Atlas
 * CDN bucket (S3: atlas-web-cdn/atlas-techtrack/brand, region ap-south-1);
 * upload them with `scripts/upload-brand-to-s3.mjs`.
 *
 * To serve from a different origin (e.g. a CloudFront domain, or the local
 * `/brand` folder in development) set NEXT_PUBLIC_BRAND_BASE in the environment.
 */
export const BRAND_BASE =
  process.env.NEXT_PUBLIC_BRAND_BASE ??
  "https://atlas-web-cdn.s3.ap-south-1.amazonaws.com/atlas-techtrack/brand";
export const LOGO_LIGHT = `${BRAND_BASE}/atlas-techtrack-light.svg`;
export const LOGO_DARK = `${BRAND_BASE}/atlas-techtrack-dark.svg`;
export const LOGO_ICON = `${BRAND_BASE}/atlas-techtrack-icon.svg`;

const ALT = "ATLAS TechTrack — Atlas SkillTech University";

/** Icon-only mark. */
export function Logo({ className }: { className?: string }) {
  return <img src={LOGO_ICON} alt={ALT} className={cn("h-8 w-8", className)} />;
}

/**
 * Full wordmark logo.
 * - variant "auto" (default): swaps light/dark artwork with the app theme.
 * - "light" / "dark": force a specific artwork (e.g. on an always-dark panel).
 * - compact: render the icon-only mark.
 */
export function Wordmark({
  compact = false,
  variant = "auto",
  className,
}: {
  compact?: boolean;
  variant?: "auto" | "light" | "dark";
  className?: string;
}) {
  if (compact) return <Logo className={className} />;
  const h = "h-8 w-auto";
  if (variant === "light") return <img src={LOGO_LIGHT} alt={ALT} className={cn(h, className)} />;
  if (variant === "dark") return <img src={LOGO_DARK} alt={ALT} className={cn(h, className)} />;
  return (
    <>
      <img src={LOGO_LIGHT} alt={ALT} className={cn(h, "dark:hidden", className)} />
      <img src={LOGO_DARK} alt={ALT} className={cn(h, "hidden dark:block", className)} />
    </>
  );
}
