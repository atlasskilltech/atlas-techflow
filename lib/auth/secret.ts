/**
 * The server secret that signs session cookies and encrypts saved portal keys.
 * SERVER-ONLY. In production a missing AUTH_SECRET is refused (fail closed):
 * a public fallback would let anyone forge a session cookie.
 */
const DEV_FALLBACK = "insecure-dev-secret-change-me";

export function authSecret(): string {
  const value = process.env.AUTH_SECRET?.trim();
  if (value) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is not set. Add a long random AUTH_SECRET to the server .env and restart.");
  }
  return DEV_FALLBACK;
}
