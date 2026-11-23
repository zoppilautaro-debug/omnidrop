"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";

export type CurrencyCode = "USD" | "ARS" | "EUR" | "BRL" | "MXN";

export interface CurrencyContextType {
  currency: CurrencyCode;
  rate: number; // 1 Pi = `rate` moneda local
  setCurrency: (code: CurrencyCode) => void;
  setRate: (rate: number) => void;
  formatLocal: (piAmount: number) => string;
}

const DEFAULT_RATES: Record<CurrencyCode, number> = {
  USD: 1,
  ARS: 1200,
  EUR: 0.92,
  BRL: 5.2,
  MXN: 17,
};

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  USD: "$",
  ARS: "$",
  EUR: "€",
  BRL: "R$",
  MXN: "$",
};

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  USD: "USD",
  ARS: "ARS",
  EUR: "EUR",
  BRL: "BRL",
  MXN: "MXN",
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

  const setCurrency = useCallback((code: CurrencyCode) => {
    setCurrencyState(code);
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

const CURRENCY_CODES: CurrencyCode[] = ["USD", "ARS", "EUR", "BRL", "MXN"];

const currencyCodes: CurrencyCode[] = CURRENCY_CODES;
const currencyLabels = CURRENCY_LABELS;

export { currencyCodes, currencyLabels };

