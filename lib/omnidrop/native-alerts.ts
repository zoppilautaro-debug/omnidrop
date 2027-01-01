import { useEffect, useSyncExternalStore } from "react";
import { hasNativeAlerts, openApp } from "@/lib/omnidrop/native-app";

/**
 * The alarm of the three apps (v1.5.1 and later). The phone rings by itself, also locked: the page tells it what to
 * listen for and shows which settings are missing. What comes back are plain values read from the phone
 * (AlertSettings.java); they never give access to anything.
 */
export interface PhoneAlerts {
  notifications: boolean;
  battery: boolean;
  exactAlarm: boolean;
  fullScreen: boolean;
  /** "xiaomi" is also Redmi and POCO. They hide their own settings, so the person says they are on. */
  maker: "xiaomi" | "samsung" | "";
  confirmed: boolean;
  /** The phone takes care of ringing. */
  listening: boolean;
}

const SETTINGS = ["notifications", "battery", "exactAlarm", "fullScreen"] as const;
export const XIAOMI_SETTINGS = ["autostart", "noLimits", "lockScreen"] as const;
export type AlertSetting = (typeof SETTINGS)[number] | (typeof XIAOMI_SETTINGS)[number];

interface AlertState {
  phone: PhoneAlerts | null;
  /** "Not now", until the app is opened again. */
  later: boolean;
}

const START: AlertState = { phone: null, later: false };
let state = START;
const listeners = new Set<() => void>();

function publish(change: Partial<AlertState>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** From the app (OmniDropWebActivity): after each of the links below, and every time it is in front again. */
export const receivePhoneAlerts = (phone: PhoneAlerts) => publish({ phone });
export const setUpAlertsLater = () => publish({ later: true });

/** Opens one setting of the phone. */
export const openAlertSetting = (item: AlertSetting) => openApp(`omnidrop-alerts://fix?item=${item}`);
export const confirmXiaomiSettings = () => openApp("omnidrop-alerts://confirm");
/** The real alarm, for a moment. */
export const testPhoneAlarm = () => openApp("omnidrop-alerts://test");

/** What the phone still does not allow: nothing, in a browser and until the phone answers. */
export function useAlertSetup() {
  const { phone, later } = useSyncExternalStore(subscribe, () => state, () => START);
  const missing = SETTINGS.filter((item) => phone?.[item] === false);
  const unconfirmed = phone?.maker === "xiaomi" && !phone.confirmed;
  return { phone, later, missing, unconfirmed, incomplete: missing.length > 0 || unconfirmed };
}

/**
 * Tells the phone what this person wants to hear, again whenever it changes; the server ends it when there is nothing
 * left to listen for. True: the phone rings, so the page does not.
 */
export function usePhoneAlarm({ session, sound, listen = 0, store = "" }: {
  /** A real one: the demo only sounds in its page. */
  session: boolean;
  sound: boolean;
  /** What there is to listen for: each change makes the phone ask the server at once. OmniRider does it by its shift. */
  listen?: number | string;
  store?: string;
}): boolean {
  const on = session && hasNativeAlerts();
  const { phone } = useAlertSetup();
  useEffect(() => {
    if (on) openApp(`omnidrop-alerts://set?sound=${sound ? 1 : 0}&listen=${listen ? 1 : 0}&store=${encodeURIComponent(store)}`);
  }, [on, sound, listen, store]);
  return on && (phone?.listening ?? true);
}
