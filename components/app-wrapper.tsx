"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { PiAuthProvider, usePiAuth } from "@/contexts/pi-auth-context";
import { handleDeviceBack } from "@/contexts/omnidrop-navigation-context";
import { LinkFromApp } from "@/components/omnidrop/native-entry";
import { receiveLinkKey } from "@/lib/omnidrop/device-link";
import { receivePhoneAlerts, receiveUpdate } from "@/lib/omnidrop/native-alerts";
import { isNativeApp } from "@/lib/omnidrop/native-app";
import { armAlertSoundUnlock } from "@/lib/omnidrop/sound";
import { AuthLoadingScreen } from "./auth-loading-screen";
import { I18nProvider } from "@/lib/i18n";
import { CurrencyProvider } from "@/lib/currency-context";
import { PlatformConfigProvider } from "@/contexts/platform-config-context";
import { MerchantOperationsProvider } from "@/contexts/merchant-operations-context";
import { RiderOperationsProvider } from "@/contexts/rider-operations-context";
import { SubAccountProvider } from "@/contexts/subaccount-context";

function AppContent({ children }: { children: ReactNode }) {
  const { isAuthenticated, previewMode } = usePiAuth();
  // Alerta: the first touch anywhere unlocks the sound, from the sign-in on (browsers block it until then).
  useEffect(() => armAlertSoundUnlock(), []);
  // OmniDrop for Android asks here before using its own Back, and brings back the key of a
  // yes given in Pi Browser (OmniDropWebActivity). False: it loads the page again with it.
  // It also tells what the phone allows for the alarm, and whether its new version is ready.
  useEffect(() => {
    if (!isNativeApp()) return;
    const omnidropLinked = (key: string) => !(receiveLinkKey(key) && previewMode);
    Object.assign(window, { omnidropBack: handleDeviceBack, omnidropLinked, omnidropAlerts: receivePhoneAlerts, omnidropUpdate: receiveUpdate });
    document.documentElement.dataset.androidApp = "";
  }, [previewMode]);
  if (!isAuthenticated && !previewMode) return <AuthLoadingScreen />;
  return <LinkFromApp>{children}</LinkFromApp>;
}

/**
 * Legal pages must open for anyone, including reviewers in a normal browser:
 * no Pi login screen, only the language provider is required.
 */
const PUBLIC_ROUTES = new Set(["/privacy", "/terms"]);

export function AppWrapper({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname !== null && PUBLIC_ROUTES.has(pathname.replace(/\/$/, ""))) {
    return <I18nProvider>{children}</I18nProvider>;
  }
  // The download of the apps, for anyone: in Pi Browser it needs Pi's SDK to leave it, but no screen waits for the sign-in.
  if (pathname?.replace(/\/$/, "") === "/install") {
    return <PiAuthProvider><I18nProvider>{children}</I18nProvider></PiAuthProvider>;
  }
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
