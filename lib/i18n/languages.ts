export const LANGUAGE_OPTIONS = [
  { id: "en", short: "EN", native: "English", english: "English", dir: "ltr" },
  { id: "es", short: "ES", native: "Español", english: "Spanish", dir: "ltr" },
  { id: "zh", short: "ZH", native: "简体中文", english: "Simplified Chinese", dir: "ltr" },
  { id: "hi", short: "HI", native: "हिन्दी", english: "Hindi", dir: "ltr" },
  { id: "ko", short: "KO", native: "한국어", english: "Korean", dir: "ltr" },
  { id: "pt", short: "PT", native: "Português", english: "Portuguese", dir: "ltr" },
  { id: "fr", short: "FR", native: "Français", english: "French", dir: "ltr" },
  { id: "de", short: "DE", native: "Deutsch", english: "German", dir: "ltr" },
  { id: "it", short: "IT", native: "Italiano", english: "Italian", dir: "ltr" },
  { id: "nl", short: "NL", native: "Nederlands", english: "Dutch", dir: "ltr" },
  { id: "ca", short: "CA", native: "Català", english: "Catalan", dir: "ltr" },
  { id: "id", short: "ID", native: "Bahasa Indonesia", english: "Indonesian", dir: "ltr" },
  { id: "ms", short: "MS", native: "Bahasa Malaysia", english: "Malay", dir: "ltr" },
  { id: "fil", short: "FIL", native: "Filipino", english: "Filipino", dir: "ltr" },
  { id: "vi", short: "VI", native: "Tiếng Việt", english: "Vietnamese", dir: "ltr" },
  { id: "th", short: "TH", native: "ไทย", english: "Thai", dir: "ltr" },
  { id: "sw", short: "SW", native: "Kiswahili", english: "Swahili", dir: "ltr" },
  { id: "ja", short: "JA", native: "日本語", english: "Japanese", dir: "ltr" },
  { id: "zh-TW", short: "ZH-TW", native: "繁體中文", english: "Traditional Chinese", dir: "ltr" },
  { id: "bn", short: "BN", native: "বাংলা", english: "Bengali", dir: "ltr" },
  { id: "ne", short: "NE", native: "नेपाली", english: "Nepali", dir: "ltr" },
  { id: "ml", short: "ML", native: "മലയാളം", english: "Malayalam", dir: "ltr" },
  { id: "ur", short: "UR", native: "اردو", english: "Urdu", dir: "rtl" },
  { id: "ar", short: "AR", native: "العربية", english: "Arabic", dir: "rtl" },
  { id: "he", short: "HE", native: "עברית", english: "Hebrew", dir: "rtl" },
  { id: "fa", short: "FA", native: "فارسی", english: "Persian", dir: "rtl" },
  { id: "ku", short: "KU", native: "Kurdî", english: "Kurdish", dir: "ltr" },
  { id: "tr", short: "TR", native: "Türkçe", english: "Turkish", dir: "ltr" },
  { id: "af", short: "AF", native: "Afrikaans", english: "Afrikaans", dir: "ltr" },
  { id: "ru", short: "RU", native: "Русский", english: "Russian", dir: "ltr" },
  { id: "uk", short: "UK", native: "Українська", english: "Ukrainian", dir: "ltr" },
  { id: "bg", short: "BG", native: "Български", english: "Bulgarian", dir: "ltr" },
  { id: "mk", short: "MK", native: "Македонски", english: "Macedonian", dir: "ltr" },
  { id: "sr", short: "SR", native: "Српски", english: "Serbian", dir: "ltr" },
  { id: "hr", short: "HR", native: "Hrvatski", english: "Croatian", dir: "ltr" },
  { id: "sl", short: "SL", native: "Slovenščina", english: "Slovenian", dir: "ltr" },
  { id: "pl", short: "PL", native: "Polski", english: "Polish", dir: "ltr" },
  { id: "cs", short: "CS", native: "Čeština", english: "Czech", dir: "ltr" },
  { id: "sk", short: "SK", native: "Slovenčina", english: "Slovak", dir: "ltr" },
  { id: "hu", short: "HU", native: "Magyar", english: "Hungarian", dir: "ltr" },
  { id: "ro", short: "RO", native: "Română", english: "Romanian", dir: "ltr" },
  { id: "sq", short: "SQ", native: "Shqip", english: "Albanian", dir: "ltr" },
  { id: "el", short: "EL", native: "Ελληνικά", english: "Greek", dir: "ltr" },
  { id: "ka", short: "KA", native: "ქართული", english: "Georgian", dir: "ltr" },
  { id: "da", short: "DA", native: "Dansk", english: "Danish", dir: "ltr" },
  { id: "fi", short: "FI", native: "Suomi", english: "Finnish", dir: "ltr" },
  { id: "sv", short: "SV", native: "Svenska", english: "Swedish", dir: "ltr" },
  { id: "no", short: "NO", native: "Norsk", english: "Norwegian", dir: "ltr" },
  { id: "et", short: "ET", native: "Eesti keel", english: "Estonian", dir: "ltr" },
  { id: "lv", short: "LV", native: "Latviešu valoda", english: "Latvian", dir: "ltr" },
  { id: "lt", short: "LT", native: "Lietuvių", english: "Lithuanian", dir: "ltr" },
] as const;

export type Language = (typeof LANGUAGE_OPTIONS)[number]["id"];
export type TextLanguage = "es" | "en";
export const LANGUAGE_STORAGE_KEY = "omnidrop_language";

export function isLanguage(value: unknown): value is Language {
  return LANGUAGE_OPTIONS.some((option) => option.id === value);
}

/** Browser codes that name one of our languages differently (tl and nb are the usual ones). */
const BROWSER_ALIASES: Readonly<Record<string, Language>> = {
  tl: "fil", nb: "no", nn: "no", iw: "he", in: "id", kmr: "ku",
};

/** First of the browser's languages that OmniDrop speaks ("es-AR" → es, "zh-HK" → zh-TW); null if none. */
export function detectLanguage(browser: readonly string[]): Language | null {
  for (const tag of browser) {
    const parts = tag.toLowerCase().split(/[-_]/);
    if (parts[0] === "zh") {
      const traditional = parts.includes("hant") || (!parts.includes("hans") && parts.some((part) => /^(tw|hk|mo)$/.test(part)));
      return traditional ? "zh-TW" : "zh";
    }
    const id = BROWSER_ALIASES[parts[0]] ?? parts[0];
    if (isLanguage(id)) return id;
  }
  return null;
}

export function attributes(locale: Language) {
  const dir = LANGUAGE_OPTIONS.find((option) => option.id === locale)?.dir ?? "ltr";
  const lang = locale === "zh" ? "zh-Hans" : locale === "zh-TW" ? "zh-Hant-TW" : locale;
  return { lang, dir };
}

/** Dates and numbers in the format of each language (the pilot's one for Spanish). */
export function formatLocale(locale: Language): string {
  return locale === "es" ? "es-AR" : locale === "en" ? "en-US" : locale;
}

/**
 * Two times of the clock, "22:10 – 22:25". Where the language splits the day in
 * two halves they are named once: "10:10 – 10:25 PM". Spanish counts 24 hours here.
 */
export function clockRange(locale: Language, from: number, to: number): string {
  const clock = new Intl.DateTimeFormat(formatLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
    ...(locale === "es" ? { hourCycle: "h23" as const } : {}),
  });
  const sameDay = new Date(from).getDate() === new Date(to).getDate();
  if (from === to) return clock.format(from);
  return clock.resolvedOptions().hour12 && sameDay
    ? clock.formatRange(from, to)
    : `${clock.format(from)} – ${clock.format(to)}`;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Name of a day of the week (0 = Sunday), from the texts of the app. */
export function weekdayName(day: number, t: (key: string) => string): string {
  return t(`rider.weekdays.${WEEKDAYS[day]}`);
}

/** The seven days (0 = Sunday) for a narrow row: short names if they all fit, if not one letter. */
export function weekdayInitials(locale: Language): string[] {
  // 7 January 2024 was a Sunday.
  const names = (weekday: "short" | "narrow") => WEEKDAYS.map((_, day) =>
    new Date(Date.UTC(2024, 0, 7 + day)).toLocaleDateString(formatLocale(locale), { weekday, timeZone: "UTC" }));
  const short = names("short");
  return short.every((name) => name.length <= 3) ? short : names("narrow");
}
