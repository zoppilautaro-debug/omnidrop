"use client";

import { useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LanguageSelector } from "@/components/omnidrop/language-selector";
import {
  currencyCodes,
  formatAmount,
  useCurrency,
  type CurrencyCode,
} from "@/lib/currency-context";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { attributes } from "@/lib/i18n/languages";
import { isMainnetBlocked } from "@/lib/system-config";
import { cn } from "@/lib/utils";

/** Currency name in the user's language ("peso argentino"); the ISO code if unknown. */
export function currencyName(code: CurrencyCode, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: "currency" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A rate as it is typed in this language, without grouping ("1200", "0,92"). */
export function rateDraft(rate: number, lang: string): string {
  try {
    return new Intl.NumberFormat(`${lang}-u-nu-latn`, {
      useGrouping: false,
      maximumFractionDigits: 6,
    }).format(rate);
  } catch {
    return String(rate);
  }
}

/**
 * The typed rate, or null unless it is a finite number above 0. Takes the
 * language's decimal separator, and "." where it is not the thousands
 * separator, plus Arabic-Indic digits. An empty field is never read as 0.
 */
export function parseRate(text: string, lang: string): number | null {
  let decimal = ".";
  let group = ",";
  try {
    const parts = new Intl.NumberFormat(`${lang}-u-nu-latn`).formatToParts(12345.6);
    decimal = parts.find((part) => part.type === "decimal")?.value ?? decimal;
    group = parts.find((part) => part.type === "group")?.value ?? group;
  } catch {
    // Default separators.
  }
  const value = text
    .trim()
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, decimal);
  const separators = decimal !== "." && group !== "." ? [decimal, "."] : [decimal];
  const match = /^(\d+)(?:(\D)(\d+))?$/.exec(value);
  if (!match || (match[2] !== undefined && !separators.includes(match[2]))) return null;
  const number = Number(match[3] === undefined ? match[1] : `${match[1]}.${match[3]}`);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/**
 * CAB-1: My Profile → Preferences. Language reuses the app's selector; the
 * reference currency opens an inline list (no other screen or history entry).
 * Both are global, so a change shows at once, without reloading. Prices stay
 * in π: the reference and its estimate only change the approximate amount.
 */
export function CustomerPreferences() {
  const { locale, t } = useTranslation();
  const { previewMode } = usePiAuth();
  const mainnetExploring = isMainnetBlocked() && !previewMode;
  const { currency, rate, setCurrency, setRate } = useCurrency();
  const lang = attributes(locale).lang;
  const [listOpen, setListOpen] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const currentName = currencyName(currency, lang);

  function stopAdjusting() {
    setAdjusting(false);
    setInvalid(false);
  }

  function toggleAdjusting() {
    if (adjusting) {
      stopAdjusting();
      return;
    }
    setDraft(rateDraft(rate, lang));
    setInvalid(false);
    setAdjusting(true);
  }

  /** The estimate changes only here, after a valid number; Cancel keeps it. */
  function applyRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = parseRate(draft, lang);
    if (next === null) {
      setInvalid(true);
      return;
    }
    setRate(next);
    stopAdjusting();
  }

  return (
    <section
      aria-labelledby="customer-preferences-title"
      className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <h3 id="customer-preferences-title" className="font-bold">
        {t("customer.profile.preferences")}
      </h3>

      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold">{t("header.language")}</p>
        <LanguageSelector screen="language" />
      </div>

      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold">{t("customer.profile.referenceCurrency")}</p>
        <button
          type="button"
          aria-expanded={listOpen}
          aria-controls="customer-currency-options"
          aria-label={`${t("customer.profile.referenceCurrency")} · ${currentName} (${currency})`}
          onClick={() => setListOpen((open) => !open)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-start text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-violet-700"
        >
          <span className="min-w-0 truncate">
            {currentName} · <bdi dir="ltr">{currency}</bdi>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn("size-4 shrink-0 transition-transform", listOpen && "rotate-180")}
          />
        </button>
        <div id="customer-currency-options" hidden={!listOpen}>
          <fieldset className="flex flex-col gap-1 rounded-xl border border-border p-1">
            <legend className="sr-only">{t("customer.profile.referenceCurrency")}</legend>
            {currencyCodes.map((code) => (
              <label
                key={code}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm has-checked:bg-pi-violet-100 has-checked:font-semibold has-checked:text-pi-violet-900 has-focus-visible:outline-2 has-focus-visible:outline-pi-violet-700"
              >
                <input
                  type="radio"
                  name="customer-reference-currency"
                  value={code}
                  checked={currency === code}
                  onChange={() => {
                    setCurrency(code);
                    stopAdjusting();
                  }}
                  className="size-4 shrink-0 accent-pi-violet-700"
                />
                <span className="min-w-0 flex-1">{currencyName(code, lang)}</span>
                <bdi dir="ltr" className="font-mono text-xs font-bold">
                  {code}
                </bdi>
              </label>
            ))}
          </fieldset>
        </div>
        {/* It speaks of Test-Pi: not in Mainnet. */}
        {!mainnetExploring && <p className="text-xs text-muted-foreground">{t("customer.profile.currencyNote")}</p>}
      </div>

      <div className="flex flex-col gap-1">
        <p className="text-sm">
          {t("customer.profile.rateEstimate", { value: formatAmount(rate, lang, 6), code: currency })}
        </p>
        <button
          type="button"
          aria-expanded={adjusting}
          aria-controls="customer-rate-adjust"
          onClick={toggleAdjusting}
          className="min-h-11 self-start text-sm font-semibold text-pi-violet-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-pi-violet-700"
        >
          {t("customer.profile.adjustRate")}
        </button>
        <div id="customer-rate-adjust" hidden={!adjusting}>
          <form onSubmit={applyRate} noValidate className="flex flex-col gap-2 rounded-xl border border-border p-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("customer.profile.rateLabel", { code: currency })}
              <input
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setInvalid(false);
                }}
                inputMode="decimal"
                autoComplete="off"
                dir="ltr"
                maxLength={16}
                aria-invalid={invalid || undefined}
                aria-describedby="customer-rate-help"
                className="min-h-11 rounded-lg border border-border bg-background px-3 text-base"
              />
            </label>
            {invalid && (
              <p role="alert" className="text-sm text-destructive">
                {t("customer.profile.invalidRate", { example: rateDraft(1.5, lang) })}
              </p>
            )}
            <p id="customer-rate-help" className="text-xs text-muted-foreground">
              {t("customer.profile.rateTemporary")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button type="submit" className="min-h-11">
                {t("customer.profile.applyRate")}
              </Button>
              <Button type="button" variant="outline" className="min-h-11" onClick={stopAdjusting}>
                {t("ui.appHeader.cancel")}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
