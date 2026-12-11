/**
 * Google OAuth 2.0 (authorization-code flow). SERVER-ONLY.
 *
 * Env (server .env):
 *   GOOGLE_CLIENT_ID       — OAuth client id ("Client ID for Web application")
 *   GOOGLE_CLIENT_SECRET   — OAuth client secret
 *   GOOGLE_REDIRECT_URI    — optional; defaults to `${APP_URL}/auth/google/callback`
 *                            e.g. https://techtrack.atlasskilltech.app/auth/google/callback
 *   GOOGLE_ALLOWED_DOMAIN  — optional; restrict sign-in to one Google Workspace domain
 *
 * Google only proves *who* the person is. Access is decided by our own
 * users_techtrack table: only emails an Admin/Manager has added can sign in.
 */
import { randomBytes } from "node:crypto";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
export const STATE_COOKIE = "att_oauth_state";

export interface GoogleProfile {
  email: string;
  name: string;
  picture: string;
}

const clientId = () => clean(process.env.GOOGLE_CLIENT_ID);
const clientSecret = () => clean(process.env.GOOGLE_CLIENT_SECRET);

export function googleConfigured(): boolean {
  return Boolean(clientId() && clientSecret());
}

/** Strip whitespace, surrounding quotes and trailing slashes from an env value. */
function clean(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']|["']$/g, "").trim().replace(/\/+$/, "");
}

/** Origin (scheme://host) of a URL string, or "" if it isn't a valid URL. */
function originOf(value: string): string {
  try {
    return value ? new URL(value).origin : "";
  } catch {
    return "";
  }
}

/** The public base URL of the app (behind the reverse proxy). */
export function appBaseUrl(req: Request): string {
  const fromEnv = originOf(clean(process.env.APP_URL));
  if (fromEnv) return fromEnv;
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

/** The only callback route this app has. */
const CALLBACK_PATH = "/auth/google/callback";

/**
 * Redirect URI sent to Google. Must match an "Authorized redirect URI" exactly.
 * Only the origin is taken from GOOGLE_REDIRECT_URI / APP_URL; the path is
 * always CALLBACK_PATH, so a typo'd path or trailing slash in .env can't
 * cause redirect_uri_mismatch.
 */
export function redirectUri(req: Request): string {
  const origin = originOf(clean(process.env.GOOGLE_REDIRECT_URI)) || appBaseUrl(req);
  return `${origin}${CALLBACK_PATH}`;
}

export function newState(): string {
  return randomBytes(24).toString("base64url");
}

export function authorizationUrl(req: Request, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  console.info("[auth:google] redirect_uri =", redirectUri(req), "client_id =", clientId());
  const domain = clean(process.env.GOOGLE_ALLOWED_DOMAIN);
  if (domain) params.set("hd", domain);
  return `${AUTH_URL}?${params.toString()}`;
}

interface IdTokenClaims {
  iss?: string;
  aud?: string;
  exp?: number;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
  hd?: string;
}

/**
 * Exchange the authorization code for tokens and return the verified profile.
 * The id_token comes straight from Google's token endpoint over TLS, so its
 * claims can be trusted without re-checking the signature (per Google's
 * OpenID Connect docs); we still validate iss / aud / exp / email_verified.
 */
export async function exchangeCode(req: Request, code: string): Promise<GoogleProfile> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId(),
      client_secret: clientSecret(),
      redirect_uri: redirectUri(req),
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google token exchange failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { id_token?: string; access_token?: string };
  if (!data.id_token) throw new Error("Google did not return an id_token.");

  const payload = data.id_token.split(".")[1];
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as IdTokenClaims;

  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") {
    throw new Error("Invalid token issuer.");
  }
  if (claims.aud !== clientId()) throw new Error("Invalid token audience.");
  if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) throw new Error("Token expired.");
  if (!claims.email || !(claims.email_verified === true || claims.email_verified === "true")) {
    throw new Error("Google account email is not verified.");
  }
  const domain = clean(process.env.GOOGLE_ALLOWED_DOMAIN);
  if (domain && claims.hd !== domain) throw new Error("Account is outside the allowed domain.");

  // The id_token doesn't always carry the photo; ask the userinfo endpoint then.
  let picture = claims.picture ?? "";
  if (!picture && data.access_token) picture = await fetchPicture(data.access_token);

  return { email: claims.email.trim().toLowerCase(), name: claims.name ?? "", picture };
}

/** The Google profile photo URL via the OpenID userinfo endpoint ("" on any failure). */
async function fetchPicture(accessToken: string): Promise<string> {
  try {
    const res = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return "";
    const info = (await res.json()) as { picture?: string };
    return info.picture ?? "";
  } catch {
    return "";
  }
}
