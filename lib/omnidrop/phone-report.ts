import { cleanText } from "@/lib/omnidrop/own-stores";

/**
 * v1.5.2: what a rider or a merchant sends of its phone with a problem of the sound or the app, so that the team knows
 * where to look. Plain values: never a credential, a place nor the number of the phone. The server and the app share it.
 */
export const PHONE_CHECKS = [
  "sound", "listening", "linked", "notifications", "background", "gps", "battery", "exactAlarm", "fullScreen", "autostart", "noLimits", "lockScreen",
] as const;
export type PhoneCheck = (typeof PHONE_CHECKS)[number];

export interface PhoneReport {
  /** "OmniRider 1.5.2 (16)", or the browser. */
  app: string;
  model: string;
  android: string;
  /** On, off, or null: this phone does not let us check it. What it does not have is not here. */
  checks: Partial<Record<PhoneCheck, boolean | null>>;
  /** v1.5.3: seconds, the longest time without an answer of the server while it listened. */
  silence?: number;
}

/** What a phone sends, cleaned; null when it is not a report. */
export function readPhoneReport(raw: unknown): PhoneReport | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { app, model, android, checks, silence } = raw as Record<string, unknown>;
  const sent = (typeof checks === "object" && checks !== null ? checks : {}) as Record<string, unknown>;
  const [cleanApp, cleanModel, cleanAndroid] = [app, model, android].map((value) => cleanText(value, 0, 80));
  if (!cleanApp || cleanModel === null || cleanAndroid === null) return null;
  return {
    app: cleanApp,
    model: cleanModel,
    android: cleanAndroid,
    checks: Object.fromEntries(
      PHONE_CHECKS.flatMap((name) => (typeof sent[name] === "boolean" || sent[name] === null ? [[name, sent[name]]] : [])),
    ),
    ...(Number.isSafeInteger(silence) && (silence as number) > 0 && { silence: silence as number }),
  };
}
