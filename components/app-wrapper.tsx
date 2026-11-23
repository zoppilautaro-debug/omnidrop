"use client";

import type { ReactNode } from "react";
import { PiAuthProvider, usePiAuth } from "@/contexts/pi-auth-context";
import { AuthLoadingScreen } from "./auth-loading-screen";
import { I18nProvider } from "@/lib/i18n";
import { CurrencyProvider } from "@/lib/currency-context";

function AppContent({ children }: { children: ReactNode }) {
  const { isAuthenticated, previewMode } = usePiAuth();
  if (!isAuthenticated && !previewMode) return <AuthLoadingScreen />;
  return <>{children}</>;
}

export function AppWrapper({ children }: { children: ReactNode }) {
  return (
    <PiAuthProvider>
      <I18nProvider>
        <CurrencyProvider>
          <AppContent>{children}</AppContent>
        </CurrencyProvider>
      </I18nProvider>
    </PiAuthProvider>
  );
}
