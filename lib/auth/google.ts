/**
 * Google sign-in stub, behind NEXT_PUBLIC_ENABLE_GOOGLE_AUTH (default off).
 *
 * To plug in real Google sign-in later:
 *  1. Set NEXT_PUBLIC_ENABLE_GOOGLE_AUTH=true and add your OAuth client id.
 *  2. Implement signIn() using Google Identity Services (GIS) to obtain an
 *     ID token, verify it (via your backend when one exists), and map the
 *     Google profile → User { id, email, name, role }.
 *  3. Register this provider in lib/auth/index.ts in place of (or alongside)
 *     the TestAuthProvider. The rest of the app is unchanged because it only
 *     depends on the AuthProvider interface.
 */
import type { AuthProvider, User } from "./types";

export const GOOGLE_AUTH_ENABLED = process.env.NEXT_PUBLIC_ENABLE_GOOGLE_AUTH === "true";

export class GoogleAuthProvider implements AuthProvider {
  async signIn(): Promise<User> {
    throw new Error("Google sign-in is not configured yet.");
  }
  async signOut(): Promise<void> {
    /* no-op until configured */
  }
  async currentUser(): Promise<User | null> {
    return null;
  }
}

export const googleAuthProvider = new GoogleAuthProvider();
