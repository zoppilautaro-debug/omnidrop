import { useEffect, useRef, useSyncExternalStore } from "react";
import { hasNativeAlerts, openApp, ringsFromPage } from "@/lib/omnidrop/native-app";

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
  /** v1.5.2, only OmniRider: its location allowed all the time, the switch of the phone, and the GPS credential saved there. */
  background?: boolean;
  gps?: boolean;
  linked?: boolean;
  /** "xiaomi" is also Redmi and POCO. They hide their own settings, so the person says they are on. */
  maker: "xiaomi" | "samsung" | "";
  confirmed: boolean;
  /** The phone hears the orders by itself, also locked. */
  listening: boolean;
  /** v1.5.2, for the report of a problem. */
  model?: string;
  android?: string;
  app?: string;
}

/** In the order of the guide. What a phone does not tell is never missing. */
export const SETTINGS = ["notifications", "background", "gps", "battery", "exactAlarm", "fullScreen"] as const;
export const XIAOMI_SETTINGS = ["autostart", "noLimits", "lockScreen"] as const;
export type AlertSetting = (typeof SETTINGS)[number] | (typeof XIAOMI_SETTINGS)[number];

interface AlertState {
  phone: PhoneAlerts | null;
  /** "Not now", until the app is opened again. */
  later: boolean;
  /** The guide is on the screen: also on its last page, when nothing is missing any more. */
  guide: boolean;
}

const START: AlertState = { phone: null, later: false, guide: false };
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
export const openAlertGuide = () => publish({ guide: true });
export const closeAlertGuide = () => publish({ guide: false, later: true });

/** Opens one setting of the phone. */
export const openAlertSetting = (item: AlertSetting) => openApp(`omnidrop-alerts://fix?item=${item}`);
export const confirmXiaomiSettings = () => openApp("omnidrop-alerts://confirm");
/** The real alarm, for a moment. */
export const testPhoneAlarm = () => openApp("omnidrop-alerts://test");

/** What the phone still does not allow: nothing, in a browser and until the phone answers. */
export function useAlertSetup() {
  const { phone, later, guide } = useSyncExternalStore(subscribe, () => state, () => START);
  const missing = SETTINGS.filter((item) => phone?.[item] === false);
  const unconfirmed = phone?.maker === "xiaomi" && !phone.confirmed;
  return { phone, later, guide, missing, unconfirmed, incomplete: missing.length > 0 || unconfirmed };
}

/** While something waits the page says it again this often: the phone may have been in a call. */
const REPEAT_MS = 10_000;

/**
 * Tells the phone what this person wants to hear, again whenever it changes; the server ends it when there is nothing
 * left to listen for. True: the phone rings, so the page does not.
 *
 * v1.5.2: `waiting`, the orders nobody answered, also go to the phone. When it is not asking the server by itself (the GPS
 * not linked, the location only while the app is open) it rings with them, the same alarm until the answer: before, only
 * the short horn of the page sounded, once.
 */
export function usePhoneAlarm({ session, sound, listen = 0, store = "", waiting }: {
  /** A real one: the demo only sounds in its page. */
  session: boolean;
  sound: boolean;
  /** What there is to listen for: each change makes the phone ask the server at once. OmniRider does it by its shift. */
  listen?: number | string;
  store?: string;
  /** Only OmniRider and OmniStore: the page of a customer sounds by itself while they look at it. */
  waiting?: readonly string[];
}): boolean {
  const on = session && hasNativeAlerts();
  const { phone } = useAlertSetup();
  const hands = waiting !== undefined && ringsFromPage();
  const ids = on && sound && hands ? waiting.join(",") : "";
  const handed = useRef(false);
  useEffect(() => {
    if (!ids && !handed.current) return;
    handed.current = ids !== "";
    const tell = () => openApp(`omnidrop-alerts://ring?ids=${encodeURIComponent(ids)}`);
    tell();
    if (!ids) return;
    const timer = window.setInterval(tell, REPEAT_MS);
    return () => window.clearInterval(timer);
  }, [ids]);
  // Out of the panel nothing waits any more.
  useEffect(() => () => {
    if (handed.current) openApp("omnidrop-alerts://ring?ids=");
    handed.current = false;
  }, []);
  useEffect(() => {
    if (on) openApp(`omnidrop-alerts://set?sound=${sound ? 1 : 0}&listen=${listen ? 1 : 0}&store=${encodeURIComponent(store)}`);
  }, [on, sound, listen, store]);
  return on && (hands || (phone?.listening ?? true));
}
