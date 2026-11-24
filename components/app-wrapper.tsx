"use client";

import type { ReactNode } from "react";
import { PiAuthProvider, usePiAuth } from "@/contexts/pi-auth-context";
import { AuthLoadingScreen } from "./auth-loading-screen";
import { I18nProvider } from "@/lib/i18n";
import { CurrencyProvider } from "@/lib/currency-context";
import { PlatformConfigProvider } from "@/contexts/platform-config-context";
import { MerchantOperationsProvider } from "@/contexts/merchant-operations-context";
import { RiderOperationsProvider } from "@/contexts/rider-operations-context";
import { SubAccountProvider } from "@/contexts/subaccount-context";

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
          <PlatformConfigProvider>
            <SubAccountProvider>
              <MerchantOperationsProvider>
                <RiderOperationsProvider>
                  <AppContent>{children}</AppContent>
                </RiderOperationsProvider>
              </MerchantOperationsProvider>
            </SubAccountProvider>
          </PlatformConfigProvider>
        </CurrencyProvider>
      </I18nProvider>
    </PiAuthProvider>
  );
}
