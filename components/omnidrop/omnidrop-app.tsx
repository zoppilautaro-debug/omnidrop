"use client";

import { useEffect } from "react";
import { useTranslation } from "@/lib/i18n";
import { OmnidropProvider, useOmnidrop } from "@/lib/omnidrop/store";
import { AppHeader } from "@/components/omnidrop/app-header";
import { CustomerView } from "@/components/omnidrop/customer-view";
import { LanguageWelcome } from "@/components/omnidrop/language-welcome";
import { MerchantView } from "@/components/omnidrop/merchant-view";
import { InstallGuide, UpdateBanner } from "@/components/omnidrop/app-install";
import { RiderView } from "@/components/omnidrop/rider-view";
import { ControlTowerView } from "@/components/omnidrop/control-tower-view";
import { PreviewAccessGate } from "@/components/omnidrop/preview-access-screen";
import { OmniNavigationProvider } from "@/contexts/omnidrop-navigation-context";
import { useBrandReady } from "@/lib/omnidrop/brand-cover";
import { useNativeRole } from "@/lib/omnidrop/native-app";

function Shell({ initialRole }: { initialRole?: "merchant" | "rider" }) {
  const { role, ready, setRole } = useOmnidrop();
  const { t } = useTranslation();
  // /merchant and /rider open on that role; the role bar still switches freely.
  // The Comercios and Rider apps never leave their module, whatever the address;
  // the customer app only opens the other two to sign up (preview-access-screen).
  const appRole = useNativeRole();
  const fixed = appRole === "merchant" || appRole === "rider" ? appRole : initialRole;
  useEffect(() => {
    if (fixed) setRole(fixed);
  }, [fixed, setRole]);
  const waiting = !ready || (appRole !== null && appRole !== "customer" && role !== appRole);
  // Customer says it by itself: it may still be looking for the purchase to pay.
  useBrandReady(!waiting && role !== "customer");

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Demo strip (roles + "Demo ▾") on top, then the real app header. */}
      <div className="sticky top-0 z-40">
        <UpdateBanner />
        <AppHeader roleTabs fixedRole={appRole !== null} />
      </div>
      <main
        className={`mx-auto w-full max-w-md flex-1 px-4 pt-5 ${
          role === "customer" ? "flex flex-col pb-[calc(8rem+var(--omni-bottom-safe))]" : role === "merchant" ? "pb-[calc(6rem+var(--omni-bottom-safe))]" : role === "rider" ? "flex flex-col pb-[var(--omni-bottom-safe)]" : "pb-6"
        }`}
      >
        {waiting ? (
          <p role="status" className="py-16 text-center text-muted-foreground">
            {t("common.loading")}
          </p>
        ) : (
          role === "customer" ? (
            // NAV-3: Customer pages, cart and errands follow the browser history.
            <OmniNavigationProvider module="customer" backFromRoot>
              <CustomerView />
              <LanguageWelcome />
            </OmniNavigationProvider>
          ) : (
            <PreviewAccessGate module={role}>
              {role === "merchant" ? (
                // NAV-4: Merchant sections follow the browser history.
                <OmniNavigationProvider module="merchant" backFromRoot>
                  <MerchantView />
                </OmniNavigationProvider>
              ) : role === "rider" ? (
                // NAV-2: Rider screens follow the browser history (Android Back).
                <OmniNavigationProvider module="rider">
                  <RiderView />
                </OmniNavigationProvider>
              ) : (
                <ControlTowerView />
              )}
            </PreviewAccessGate>
          )
        )}
      </main>
      <InstallGuide />
    </div>
  );
}

export function OmnidropApp({ initialRole }: { initialRole?: "merchant" | "rider" }) {
  return (
    <OmnidropProvider>
      <Shell initialRole={initialRole} />
    </OmnidropProvider>
  );
}
