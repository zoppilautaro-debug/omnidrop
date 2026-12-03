"use client";

import { OmnidropProvider, useOmnidrop } from "@/lib/omnidrop/store";
import { AppHeader } from "@/components/omnidrop/app-header";
import { CustomerView } from "@/components/omnidrop/customer-view";
import { MerchantView } from "@/components/omnidrop/merchant-view";
import { RiderView } from "@/components/omnidrop/rider-view";
import { ControlTowerView } from "@/components/omnidrop/control-tower-view";
import { PreviewAccessGate } from "@/components/omnidrop/preview-access-screen";

function Shell() {
  const { role, ready } = useOmnidrop();

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Demo strip (roles + "Demo ▾") on top, then the real app header. */}
      <div className="sticky top-0 z-40">
        <AppHeader roleTabs />
      </div>
      <main
        className={`mx-auto w-full max-w-md flex-1 px-4 pt-5 ${
          role === "customer" ? "pb-[calc(8rem+var(--omni-bottom-safe))]" : role === "merchant" ? "pb-[calc(6rem+var(--omni-bottom-safe))]" : role === "rider" ? "flex flex-col pb-[var(--omni-bottom-safe)]" : "pb-6"
        }`}
      >
        {!ready ? (
          <p role="status" className="py-16 text-center text-muted-foreground">
            Loading your orders...
          </p>
        ) : (
          role === "customer" ? (
            <CustomerView />
          ) : (
            <PreviewAccessGate module={role}>
              {role === "merchant" ? (
                <MerchantView />
              ) : role === "rider" ? (
                <RiderView />
              ) : (
                <ControlTowerView />
              )}
            </PreviewAccessGate>
          )
        )}
      </main>
    </div>
  );
}

export function OmnidropApp() {
  return (
    <OmnidropProvider>
      <Shell />
    </OmnidropProvider>
  );
}
