import { cn } from "@/lib/utils";
import { formatAmount, useCurrency } from "@/lib/currency-context";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { isMainnetBlocked } from "@/lib/system-config";
import { attributes } from "@/lib/i18n/languages";

/**
 * CAB-4: π first and never cut, then the approximate reference by ISO code,
 * "π 2,50 · ≈ USD 2,50", with the language's separators. Each part is
 * isolated for right-to-left languages, and the reference may move to a
 * second line when space is short. `stacked` always puts it there, for narrow
 * places. Display only: no amount changes.
 */
export function Price({ amount, className, stacked }: { amount: number; className?: string; stacked?: boolean }) {
  const { currency, rate } = useCurrency();
  const { locale, t } = useTranslation();
  const { previewMode } = usePiAuth();
  const lang = attributes(locale).lang;
  return (
    <span className={cn("font-semibold tabular-nums", className)}>
      <bdi dir="ltr" className="whitespace-nowrap">
        <span aria-hidden="true">{"\u03C0 "}</span>
        <span className="sr-only">{isMainnetBlocked() && !previewMode ? "Pi " : "Test-Pi "}</span>
        {formatAmount(amount, lang)}
      </bdi>{" "}
      <span className={cn("whitespace-nowrap text-xs text-muted-foreground", stacked && "block font-normal")}>
        <span aria-hidden="true">{stacked ? "≈\u00A0" : "·\u00A0≈\u00A0"}</span>
        <span className="sr-only">{t("common.local")} </span>
        <bdi dir="ltr">
          {currency} {formatAmount(amount * rate, lang)}
        </bdi>
      </span>
    </span>
  );
}
