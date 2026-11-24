"use client";

import { Wallet } from "lucide-react";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { useTranslation } from "@/lib/i18n";
import { useCurrency, currencyCodes, type CurrencyCode } from "@/lib/currency-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import { cn } from "@/lib/utils";

const SYNC_LABEL: Record<string, { es: string; en: string }> = {
  saved: { es: "Guardado en tu cuenta Pi", en: "Saved to your Pi account" },
  saving: { es: "Guardando…", en: "Saving…" },
  offline: { es: "Sin guardar aún - reintentando", en: "Not saved yet - retrying" },
};

export function AppHeader() {
  const { user } = usePiAuth();
  const { balance, sync, role } = useOmnidrop();
  const { adminPreviewMode, previewAccess } = useSubAccounts();
  const { language, setLanguage, t } = useTranslation();
  const { currency, rate, setCurrency, setRate, formatLocal } = useCurrency();
  const connected = user !== null;
  const customerAccent = role === "customer";
  const hideFinancialData =
    (adminPreviewMode === "support" &&
      (role === "admin" || previewAccess?.module === "admin")) ||
    (previewAccess?.module === "admin" &&
      previewAccess.accessLevel === "support");

  const syncText = SYNC_LABEL[sync][language];

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto max-w-md px-4 py-2.5">
        {/* Top row: Brand & Wallet status */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <h1 className="text-lg font-bold leading-none tracking-tight">
              {t("app.name")}
            </h1>
            <p className="mt-1 text-[11px] text-muted-foreground" role="status">
              {syncText}
            </p>
          </div>

          <div
            className="flex items-center gap-2 rounded-full border border-border bg-secondary py-1 pl-2.5 pr-3"
            aria-label={
              connected
                ? `Pi wallet connected as ${user?.username}`
                : "Pi wallet in preview mode"
            }
          >
            <span className="relative flex size-2.5" aria-hidden="true">
              <span
                className={
                  connected
                    ? `absolute inline-flex size-full rounded-full ${customerAccent ? "bg-[#593B8B]" : "bg-primary"} opacity-60 motion-safe:animate-ping`
                    : "hidden"
                }
              />
              <span
                className={
                  connected
                    ? `relative inline-flex size-2.5 rounded-full ${customerAccent ? "bg-[#593B8B]" : "bg-primary"}`
                    : "relative inline-flex size-2.5 rounded-full bg-warning"
                }
              />
            </span>
            <Wallet className="size-4 text-muted-foreground" aria-hidden="true" />
            <div className="flex flex-col leading-tight">
              <span className="max-w-24 truncate text-xs font-semibold">
                {connected ? `@${user?.username}` : t("header.preview")}
              </span>
              {!hideFinancialData && (
                <span className="text-xs text-muted-foreground">
                  <Price amount={balance} /> {t("common.testPi")}{" "}
                  <span className="text-[11px] font-medium">({formatLocal(balance)})</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Toolbar: Language selector & Currency selector with editable rate */}
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-xs">
          {/* Language selector (ES/EN) */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("header.language")}:
            </span>
            <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5">
              <button
                type="button"
                aria-pressed={language === "es"}
                onClick={() => setLanguage("es")}
                className={cn(
                  "px-2 py-0.5 text-xs font-semibold rounded transition-colors",
                  language === "es"
                    ? customerAccent
                      ? "bg-[#593B8B] text-white shadow-xs"
                      : "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-card"
                )}
              >
                ES
              </button>
              <button
                type="button"
                aria-pressed={language === "en"}
                onClick={() => setLanguage("en")}
                className={cn(
                  "px-2 py-0.5 text-xs font-semibold rounded transition-colors",
                  language === "en"
                    ? customerAccent
                      ? "bg-[#593B8B] text-white shadow-xs"
                      : "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-card"
                )}
              >
                EN
              </button>
            </div>
          </div>

          {/* Currency selector (USD, ARS, EUR, BRL, MXN) & editable rate */}
          {!hideFinancialData && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {t("header.currency")}:
              </span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="rounded-md border border-border bg-background px-1.5 py-0.5 text-xs font-semibold font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                aria-label={t("header.currency")}
              >
                {currencyCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-muted-foreground font-mono">1 Pi =</span>
              <input
                type="number"
                min="0"
                step="any"
                value={rate}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setRate(isNaN(val) ? 0 : val);
                }}
                className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-xs font-mono font-semibold text-foreground text-center focus:outline-none focus:ring-1 focus:ring-primary"
                aria-label="Tasa de cambio"
              />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
