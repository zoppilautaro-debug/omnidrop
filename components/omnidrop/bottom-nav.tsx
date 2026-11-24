"use client";

import { Bike, ShieldCheck, ShoppingBag, Store } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOmnidrop, type Role } from "@/lib/omnidrop/store";
import { useTranslation } from "@/lib/i18n";
import { usePiAuth } from "@/contexts/pi-auth-context";

const TABS: {
  role: Role;
  labelKey?: string;
  label?: string;
  Icon: typeof Store;
}[] = [
  { role: "customer", labelKey: "nav.customer", Icon: ShoppingBag },
  { role: "merchant", labelKey: "nav.merchant", Icon: Store },
  { role: "rider", labelKey: "nav.rider", Icon: Bike },
  { role: "admin", label: "Admin", Icon: ShieldCheck },
];

export function BottomNav() {
  const { role, setRole, orders } = useOmnidrop();
  const { t } = useTranslation();
  const { previewMode } = usePiAuth();
  const visibleTabs = previewMode
    ? TABS
    : TABS.filter((tab) => tab.role !== "admin");
  const badges: Record<Role, number> = {
    customer: 0,
    merchant: orders.filter((o) => o.status === "new").length,
    rider: orders.filter((o) => o.status === "ready" && !o.claimed).length,
    admin: 0,
  };

  return (
    <nav
      aria-label="Switch role"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <ul
        className={cn(
          "mx-auto grid max-w-md gap-1 p-1.5",
          previewMode ? "grid-cols-4" : "grid-cols-3",
        )}
      >
        {visibleTabs.map(({ role: tabRole, labelKey, label, Icon }) => {
          const active = role === tabRole;
          const count = badges[tabRole];
          return (
            <li key={tabRole}>
              <button
                type="button"
                onClick={() => setRole(tabRole)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-secondary",
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="leading-none">
                  {labelKey ? t(labelKey) : label}
                </span>
                {count > 0 && (
                  <span className="absolute right-3 top-1.5 flex min-w-5 items-center justify-center rounded-full bg-warning px-1 text-xs font-bold text-warning-foreground">
                    {count}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
