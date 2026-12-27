"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { CITIES, type CityCurrency } from "@/lib/omnidrop/cities";

/** Currency the user chose in this browser; without one the app starts in USD. */
const CURRENCY_STORAGE_KEY = "omnidrop_currency";

export type CurrencyCode =
  | "USD"
  | "ARS"
  | "EUR"
  | "BRL"
  | "MXN"
  | "NGN"
  | "INR"
  | "SGD"
  | "KRW"
  | "GBP";

export interface CurrencyContextType {
  currency: CurrencyCode;
  rate: number; // 1 Pi = `rate` moneda local
  setCurrency: (code: CurrencyCode) => void;
  setRate: (rate: number) => void;
  formatLocal: (piAmount: number) => string;
}

/** Demo estimate of local currency per Pi for a city currency (cities.ts). */
function getCityRate(code: CityCurrency): number {
  return CITIES.find((city) => city.currency === code)?.piRateEstimate ?? 1;
}

const DEFAULT_RATES: Record<CurrencyCode, number> = {
  USD: 1,
  ARS: 1200,
  EUR: 0.92,
  BRL: 5.2,
  MXN: 17,
  // Demo estimates per city (lib/omnidrop/cities.ts), not market prices.
  NGN: getCityRate("NGN"),
  INR: getCityRate("INR"),
  SGD: getCityRate("SGD"),
  KRW: getCityRate("KRW"),
  GBP: getCityRate("GBP"),
};

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  USD: "$",
  ARS: "$",
  EUR: "€",
  BRL: "R$",
  MXN: "$",
  NGN: "₦",
  INR: "₹",
  SGD: "S$",
  KRW: "₩",
  GBP: "£",
};

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  USD: "USD",
  ARS: "ARS",
  EUR: "EUR",
  BRL: "BRL",
  MXN: "MXN",
  NGN: "NGN",
  INR: "INR",
  SGD: "SGD",
  KRW: "KRW",
  GBP: "GBP",
};

interface CurrencyProviderProps {
  children: ReactNode;
  initialCurrency?: CurrencyCode;
  initialRate?: number;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

export function CurrencyProvider({
  children,
  initialCurrency = "USD",
  initialRate,
}: CurrencyProviderProps) {
  const [currency, setCurrencyState] = useState<CurrencyCode>(initialCurrency);
  const [rates, setRates] = useState<Record<CurrencyCode, number>>(() => ({
    ...DEFAULT_RATES,
    ...(initialRate ? { [initialCurrency]: initialRate } : {}),
  }));

  const currentRate = rates[currency] ?? DEFAULT_RATES[currency] ?? 1;

  // Founder decision (01/12/2026): start in USD; a saved choice is applied after
  // mount so the server render and the first client render match.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
      if (saved && (CURRENCY_CODES as string[]).includes(saved)) {
        setCurrencyState(saved as CurrencyCode);
      }
    } catch {
      // Without storage the default currency is used.
    }
  }, []);

  const setCurrency = useCallback((code: CurrencyCode) => {
    setCurrencyState(code);
    try {
      window.localStorage.setItem(CURRENCY_STORAGE_KEY, code);
    } catch {
      // The choice still applies for this session.
    }
  }, []);

  const setRate = useCallback(
    (newRate: number) => {
      setRates((prev) => ({
        ...prev,
        [currency]: newRate,
      }));
    },
    [currency],
  );

  const formatLocal = useCallback(
    (piAmount: number): string => {
      const local = piAmount * currentRate;
      return `${CURRENCY_SYMBOLS[currency]}${local.toFixed(2)}`;
    },
    [currency, currentRate],
  );

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        rate: currentRate,
        setCurrency,
        setRate,
        formatLocal,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (context === undefined) {
    throw new Error("useCurrency must be used within a CurrencyProvider");
  }
  return context;
}

/**
 * CAB-4: an amount with the locale's separators and Latin digits, so π and
 * its reference read alike in every language ("2,50" in Spanish). `lang` is
 * the html lang (attributes(locale).lang). Display only: amounts never change.
 */
export function formatAmount(value: number, lang: string, maxFractionDigits = 2): string {
  try {
    return new Intl.NumberFormat(`${lang}-u-nu-latn`, {
      minimumFractionDigits: 2,
      maximumFractionDigits: Math.max(2, maxFractionDigits),
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

const pageLang = () => (typeof document === "undefined" ? "en" : document.documentElement.lang || "en");
/** The same format for the screens that write "π 2,50" inside their own text. Notes saved with an order keep the one of lib/omnidrop/data.ts. */
export const formatPi = (amount: number) => formatAmount(amount, pageLang());
/** "1,7" in Spanish, "1.7" in English. */
export const formatKm = (km: number) =>
  new Intl.NumberFormat(`${pageLang()}-u-nu-latn`, { maximumFractionDigits: 1 }).format(km);

const CURRENCY_CODES: CurrencyCode[] = [
  "USD",
  "ARS",
  "EUR",
  "BRL",
  "MXN",
  "NGN",
  "INR",
  "SGD",
  "KRW",
  "GBP",
];

const currencyCodes: CurrencyCode[] = CURRENCY_CODES;
const currencyLabels = CURRENCY_LABELS;

export { currencyCodes, currencyLabels };

