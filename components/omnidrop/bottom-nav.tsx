"use client";

import { Bike, ShoppingBag, Store } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOmnidrop, type Role } from "@/lib/omnidrop/store";
import { useTranslation } from "@/lib/i18n";

const TABS: { role: Role; labelKey: string; Icon: typeof Store }[] = [
  { role: "customer", labelKey: "nav.customer", Icon: ShoppingBag },
  { role: "merchant", labelKey: "nav.merchant", Icon: Store },
  { role: "rider", labelKey: "nav.rider", Icon: Bike },
];

export function BottomNav() {
  const { role, setRole, orders } = useOmnidrop();
  const { t } = useTranslation();
  const badges: Record<Role, number> = {
    customer: 0,
    merchant: orders.filter((o) => o.status === "new").length,
    rider: orders.filter((o) => o.status === "ready" && !o.claimed).length,
  };

  return (
    <nav
      aria-label="Switch role"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-md grid-cols-3 gap-1 p-1.5">
        {TABS.map(({ role: tabRole, labelKey, Icon }) => {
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
                <span className="leading-none">{t(labelKey)}</span>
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
