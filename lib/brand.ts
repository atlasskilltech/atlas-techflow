/**
 * Brand assets (ATLAS TechTrack logo, Dec 2026). BRAND_BASE is the single place
 * that controls where the logo files are served from: this project's folder on
 * the Atlas CDN bucket (S3: atlas-web-cdn/atlas-techtrack/brand, region
 * ap-south-1). The source files live in brand-assets/; upload them with
 * `scripts/upload-brand-to-s3.mjs` (or the "Upload Brand Assets to S3" workflow).
 * Server-safe: the e-mails read the same URLs as the portal.
 *
 * To serve from a different origin (e.g. a CloudFront domain) set
 * NEXT_PUBLIC_BRAND_BASE in the environment.
 *
 *   atlas-techtrack-light.png   horizontal logo, dark lettering (light backgrounds)
 *   atlas-techtrack-dark.png    horizontal logo, white lettering (dark / green backgrounds, e-mail header)
 *   atlas-techtrack-icon.png    the cube mark alone
 *   atlas-techtrack-square.png  stacked logo on the brand green
 */
export const BRAND_BASE =
  process.env.NEXT_PUBLIC_BRAND_BASE ?? "https://atlas-web-cdn.s3.ap-south-1.amazonaws.com/atlas-techtrack/brand";
export const LOGO_LIGHT = `${BRAND_BASE}/atlas-techtrack-light.png`;
export const LOGO_DARK = `${BRAND_BASE}/atlas-techtrack-dark.png`;
export const LOGO_ICON = `${BRAND_BASE}/atlas-techtrack-icon.png`;
export const LOGO_SQUARE = `${BRAND_BASE}/atlas-techtrack-square.png`;
/** The logo's own green (the background of the official artwork). */
export const BRAND_GREEN = "#1ba27e";
export const BRAND_ALT = "ATLAS TechTrack — Atlas SkillTech University";

/** The logo for an e-mail header on the brand green (white lettering), as an <img> tag. */
export function emailLogoHtml(height = 30): string {
  return `<img src="${LOGO_DARK}" height="${height}" alt="ATLAS TechTrack" style="display:block;height:${height}px;width:auto;border:0;outline:none;text-decoration:none">`;
}
