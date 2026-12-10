/** Auth provider backed by Google sign-in + the /api/auth endpoints (server session cookie). */
import type { AuthProvider, User } from "./types";

export class ApiAuthProvider implements AuthProvider {
  signIn(): void {
    // /auth/google is a Route Handler that redirects to Google: needs a full page load.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/auth/google";
  }

  async signOut(): Promise<void> {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore network errors on sign-out */
    }
  }

  async currentUser(): Promise<User | null> {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return null;
      return (await res.json()) as User | null;
    } catch {
      return null;
    }
  }
}

export const apiAuthProvider = new ApiAuthProvider();
