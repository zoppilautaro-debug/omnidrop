"use client";

import { cn } from "@/lib/utils";
import { useOmnidrop, type Role } from "@/lib/omnidrop/store";
import { useTranslation } from "@/lib/i18n";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useSubAccounts } from "@/contexts/subaccount-context";

const TABS: {
  role: Role;
  labelKey?: string;
  label?: string;
}[] = [
  { role: "customer", labelKey: "nav.customer" },
  { role: "merchant", labelKey: "nav.merchant" },
  { role: "rider", labelKey: "nav.rider" },
  { role: "admin", labelKey: "nav.admin" },
];

export function BottomNav() {
  const { role, setRole } = useOmnidrop();
  const { t } = useTranslation();
  const { previewMode } = usePiAuth();
  const { setPreviewAccess } = useSubAccounts();
  const visibleTabs = previewMode
    ? TABS
    : TABS.filter((tab) => tab.role !== "admin");

  return (
    <nav
      aria-label={t("nav.evaluatorLabel")}
      className="border-b border-border bg-card"
    >
      <div className="mx-auto max-w-md px-3 pb-1.5 pt-1">
        <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t("nav.evaluatorLabel")}
        </p>
        <ul
          className={cn(
            "grid gap-1",
            previewMode ? "grid-cols-4" : "grid-cols-3",
          )}
        >
          {visibleTabs.map(({ role: tabRole, labelKey, label }) => {
            const active = role === tabRole;
            return (
              <li key={tabRole}>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewAccess(null);
                    if (tabRole !== role) setRole(tabRole);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "min-h-8 w-full rounded-xl px-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#593B8B]",
                    active
                      ? "bg-[#593B8B] text-white shadow-sm"
                      : "text-muted-foreground hover:bg-[#F3EFF8] hover:text-[#593B8B]",
                  )}
                >
                  {labelKey ? t(labelKey) : label}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
