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
export const STATE_COOKIE = "att_oauth_state";

export interface GoogleProfile {
  email: string;
  name: string;
}

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/** The public base URL of the app (behind the reverse proxy). */
export function appBaseUrl(req: Request): string {
  const fromEnv = (process.env.APP_URL || "").replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

export function redirectUri(req: Request): string {
  return process.env.GOOGLE_REDIRECT_URI || `${appBaseUrl(req)}/auth/google/callback`;
}

export function newState(): string {
  return randomBytes(24).toString("base64url");
}

export function authorizationUrl(req: Request, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  const domain = process.env.GOOGLE_ALLOWED_DOMAIN;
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
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri(req),
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Google token exchange failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { id_token?: string };
  if (!data.id_token) throw new Error("Google did not return an id_token.");

  const payload = data.id_token.split(".")[1];
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as IdTokenClaims;

  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") {
    throw new Error("Invalid token issuer.");
  }
  if (claims.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error("Invalid token audience.");
  if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) throw new Error("Token expired.");
  if (!claims.email || !(claims.email_verified === true || claims.email_verified === "true")) {
    throw new Error("Google account email is not verified.");
  }
  const domain = process.env.GOOGLE_ALLOWED_DOMAIN;
  if (domain && claims.hd !== domain) throw new Error("Account is outside the allowed domain.");

  return { email: claims.email.trim().toLowerCase(), name: claims.name ?? "" };
}
