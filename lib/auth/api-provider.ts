/** Real auth provider backed by the /api/auth endpoints (server session cookie). */
import type { AuthProvider, User } from "./types";

export class ApiAuthProvider implements AuthProvider {
  async signIn(email: string, password: string): Promise<User> {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || "Sign-in failed.");
    }
    return (await res.json()) as User;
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
