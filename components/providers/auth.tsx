"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { authProvider, type User } from "@/lib/auth";

interface AuthApi {
  user: User | null;
  loading: boolean;
  signIn: () => void;
  signOut: () => Promise<void>;
  /** Re-read the signed-in user (e.g. after editing your own name). */
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthApi>({
  user: null,
  loading: true,
  signIn: () => {},
  signOut: async () => {},
  refresh: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authProvider.currentUser().then((u) => {
      setUser(u);
      setLoading(false);
    });
  }, []);

  const signIn = useCallback(() => {
    authProvider.signIn();
  }, []);

  const signOut = useCallback(async () => {
    await authProvider.signOut();
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    setUser(await authProvider.currentUser());
  }, []);

  return <AuthContext.Provider value={{ user, loading, signIn, signOut, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
