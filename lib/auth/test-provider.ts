/** Demo auth provider: validates against DEMO_ACCOUNTS and keeps a localStorage session. */
import type { AuthProvider, User } from "./types";
import { DEMO_ACCOUNTS } from "./accounts";

const SESSION_KEY = "atlas-techflow:session:v1";

export class TestAuthProvider implements AuthProvider {
  async signIn(email: string, password: string): Promise<User> {
    const account = DEMO_ACCOUNTS.find(
      (a) => a.email.toLowerCase() === email.trim().toLowerCase() && a.password === password,
    );
    if (!account) {
      throw new Error("Invalid email or password. Try a demo account below.");
    }
    const user: User = { id: account.id, email: account.email, name: account.name, role: account.role };
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    }
    return user;
  }

  async signOut(): Promise<void> {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(SESSION_KEY);
    }
  }

  async currentUser(): Promise<User | null> {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null;
    }
  }
}

export const testAuthProvider = new TestAuthProvider();
