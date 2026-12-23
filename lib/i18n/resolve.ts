import { detectLanguage, isLanguage, LANGUAGE_STORAGE_KEY, type Language } from "./languages";

export interface TranslationMap {
  readonly [key: string]: string | TranslationMap;
}

function lookup(map: TranslationMap, key: string) {
  let value: TranslationMap | string = map;
  for (const part of key.split(".")) {
    if (typeof value === "string" || !Object.prototype.hasOwnProperty.call(value, part)) return;
    value = value[part];
  }
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function translate(map: TranslationMap, base: TranslationMap, key: string): string {
  return lookup(map, key) ?? lookup(base, key) ?? key;
}

/** The saved language; until one is chosen, the phone's (`browser`), or English if it is not one of ours. */
export function readPreference(storage?: Pick<Storage, "getItem">, browser: readonly string[] = []): Language {
  try {
    const saved = (storage ?? window.localStorage).getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(saved)) return saved;
  } catch { /* Storage may be blocked in embedded browsers. */ }
  return detectLanguage(browser) ?? "en";
}

/** No language chosen yet in this browser. Blocked storage: false, or it would ask on every visit. */
export function isFirstVisit(storage?: Pick<Storage, "getItem">): boolean {
  try {
    return !isLanguage((storage ?? window.localStorage).getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function persistPreference(storage: Pick<Storage, "setItem"> | undefined, id: Language) {
  try {
    (storage ?? window.localStorage).setItem(LANGUAGE_STORAGE_KEY, id);
  } catch { /* The provider still holds the choice for this session. */ }
}

export function createLoader(load: (id: Language) => Promise<TranslationMap>) {
  const cache = new Map<Language, Promise<TranslationMap>>();
  function request(id: Language) {
    const cached = cache.get(id);
    if (cached) return cached;
    const pending = load(id).catch((error) => {
      cache.delete(id);
      throw error;
    });
    cache.set(id, pending);
    return pending;
  }

  return {
    session() {
      let version = 0;
      return async (id: Language, apply: (dictionary: TranslationMap) => void) => {
        const current = ++version;
        try {
          const result = await request(id);
          if (version === current) apply(result);
        } catch (error) {
          if (version === current) throw error;
        }
      };
    },
  };
}
