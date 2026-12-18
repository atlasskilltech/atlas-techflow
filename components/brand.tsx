/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

import { BRAND_ALT as ALT, PORTAL_LOGO } from "@/lib/brand";

// the portal's own copies (/brand/…), not the CDN: they show even before the S3 upload
const { light: LOGO_LIGHT, dark: LOGO_DARK, icon: LOGO_ICON } = PORTAL_LOGO;

export { BRAND_BASE } from "@/lib/brand";

/** Icon-only mark. */
export function Logo({ className }: { className?: string }) {
  return <img src={LOGO_ICON} alt={ALT} className={cn("h-8 w-8 object-contain", className)} />;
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
  const h = "h-8 w-auto max-w-full object-contain object-left";
  if (variant === "light") return <img src={LOGO_LIGHT} alt={ALT} className={cn(h, className)} />;
  if (variant === "dark") return <img src={LOGO_DARK} alt={ALT} className={cn(h, className)} />;
  return (
    <>
      <img src={LOGO_LIGHT} alt={ALT} className={cn(h, "dark:hidden", className)} />
      <img src={LOGO_DARK} alt={ALT} className={cn(h, "hidden dark:block", className)} />
    </>
  );
}
