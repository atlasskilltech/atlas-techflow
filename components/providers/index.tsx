"use client";

import type { ReactNode } from "react";
import { ThemeProvider } from "./theme";
import { AuthProvider } from "./auth";
import { ToastProvider } from "@/components/ui/toast";
import { ConfirmProvider } from "@/components/ui/confirm";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>{children}</AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export { useTheme } from "./theme";
export { useAuth } from "./auth";
