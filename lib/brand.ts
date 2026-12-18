/**
 * Brand assets (ATLAS TechTrack logo, Dec 2026). The source files live in
 * brand-assets/.
 *
 * - The portal loads them from the app itself, at /brand/<file>
 *   (app/brand/[file]/route.ts), so the logo always shows.
 * - E-mails need a public URL outside the app: they use this project's folder
 *   on the Atlas CDN bucket (S3: atlas-web-cdn/atlas-techtrack/brand, region
 *   ap-south-1). Every production deploy uploads brand-assets/ there
 *   (scripts/upload-brand-to-s3.mjs); set NEXT_PUBLIC_BRAND_BASE to serve them
 *   from another origin (e.g. a CloudFront domain).
 *
 *   atlas-techtrack-light.png   horizontal logo, dark lettering (light backgrounds)
 *   atlas-techtrack-dark.png    horizontal logo, white lettering (dark / green backgrounds, e-mail header)
 *   atlas-techtrack-icon.png    the cube mark alone
 *   atlas-techtrack-square.png  stacked logo on the brand green
 */
export const BRAND_BASE =
  process.env.NEXT_PUBLIC_BRAND_BASE ?? "https://atlas-web-cdn.s3.ap-south-1.amazonaws.com/atlas-techtrack/brand";
/** Where the portal loads the logo from (served by this app). */
export const PORTAL_BRAND_BASE = "/brand";

const files = (base: string) => ({
  light: `${base}/atlas-techtrack-light.png`,
  dark: `${base}/atlas-techtrack-dark.png`,
  icon: `${base}/atlas-techtrack-icon.png`,
  square: `${base}/atlas-techtrack-square.png`,
});
/** Portal copies (same-origin). */
export const PORTAL_LOGO = files(PORTAL_BRAND_BASE);
/** Public CDN copies, for e-mails and anything outside the app. */
export const LOGO_LIGHT = files(BRAND_BASE).light;
export const LOGO_DARK = files(BRAND_BASE).dark;
export const LOGO_ICON = files(BRAND_BASE).icon;
export const LOGO_SQUARE = files(BRAND_BASE).square;
/** The logo's own green (the background of the official artwork). */
export const BRAND_GREEN = "#1ba27e";
export const BRAND_ALT = "ATLAS TechTrack — Atlas SkillTech University";

/** The logo for an e-mail header on the brand green (white lettering), as an <img> tag. */
export function emailLogoHtml(height = 30): string {
  return `<img src="${LOGO_DARK}" height="${height}" alt="ATLAS TechTrack" style="display:block;height:${height}px;width:auto;border:0;outline:none;text-decoration:none">`;
}
