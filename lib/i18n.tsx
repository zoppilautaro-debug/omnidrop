"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { attributes, isLanguage, type Language, type TextLanguage } from "./i18n/languages";
import { dictionaries } from "./i18n/loaders";
import en from "./i18n/locales/en";
import { persistPreference, readPreference, translate, type TranslationMap } from "./i18n/resolve";

export { LANGUAGE_OPTIONS, type Language, type TextLanguage } from "./i18n/languages";

interface I18nContextType {
  /** Compatibility for remaining bilingual data labels. Use locale for UI choices. */
  language: TextLanguage;
  locale: Language;
  setLanguage: (locale: Language) => void;
  status: "loading" | "ready" | "error";
  t: (key: string, values?: Record<string, unknown>) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Language>("en");
  const [dictionary, setDictionary] = useState<TranslationMap>(en);
  const [status, setStatus] = useState<I18nContextType["status"]>("ready");
  const [load] = useState(() => dictionaries.session());

  const select = useCallback((id: Language) => {
    // Before the render: formatPi (lib/currency-context.tsx) reads the language of the page.
    const { lang, dir } = attributes(id);
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
    setLocale(id);
    setStatus("loading");
    setDictionary(en);
    void load(id, (map) => {
      setDictionary(map);
      setStatus("ready");
    }).catch(() => {
      setDictionary(en);
      setStatus("error");
    });
  }, [load]);

  useEffect(() => {
    select(readPreference(undefined, navigator.languages ?? [navigator.language]));
  }, [select]);

  const setLanguage = useCallback((id: Language) => {
    if (!isLanguage(id)) return;
    persistPreference(undefined, id);
    select(id);
  }, [select]);

  const t = useCallback<I18nContextType["t"]>((key, values) => {
    const text = translate(dictionary, en, key);
    if (!values) return text;
    const rtl = attributes(locale).dir === "rtl";
    return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
      Object.prototype.hasOwnProperty.call(values, name)
        ? rtl ? `\u2068${String(values[name])}\u2069` : String(values[name])
        : placeholder);
  }, [dictionary, locale]);

  const language: TextLanguage = locale === "es" ? "es" : "en";
  return (
    <I18nContext.Provider value={{ language, locale, setLanguage, status, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useTranslation() {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useTranslation must be used within an I18nProvider");
  return context;
}
