import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { hasNativeAlerts, hearsByItself, mayStaySilent, nativeRole, needsUpdate, openApp, ringsFromPage, updatesItself } from "@/lib/omnidrop/native-app";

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
  /** The phone hears the orders by itself, also locked. v1.5.3: what really happens; nothing to listen for, nothing here. */
  listening?: boolean;
  /** v1.5.3: seconds, the longest time without an answer of the server while it listened. */
  silence?: number;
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
  /** The notice of a newer version (AppUpdate): once each time the app is opened, and "first" before working with an old one. */
  notice: "offer" | "later" | "first";
  /** v1.5.4: the new version waits on the phone, Android is installing it, or the app could not do it. Null: not known yet. */
  update: "ready" | "installing" | "failed" | null;
  /** Someone is working here: that notice waits. */
  busy: boolean;
}

const START: AlertState = { phone: null, later: false, guide: false, notice: "offer", update: null, busy: false };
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

export const postponeUpdate = () => publish({ notice: "later" });
/** Before a shift starts or the store opens. True: this app may not ring, and the notice to update it is on the screen instead. */
export function updateFirst(): boolean {
  if (!mayStaySilent()) return false;
  publish({ notice: "first" });
  return true;
}

/** v1.5.4: the app brings the file before anyone is told, so there is nothing to wait for after the button. */
export function bringUpdate(): void {
  const role = nativeRole();
  if (!role || !needsUpdate() || !updatesItself() || state.update) return;
  const { url, sha256 } = ANDROID_APPS[role];
  openApp(`omnidrop-update://prepare?url=${encodeURIComponent(url)}&sha256=${sha256}`);
}
/** From the app: the new version waits for the button (again, if the person said no), or it could not be. Null: Android is already installing it. */
export const receiveUpdate = (ready: boolean | null) =>
  ready === null ? waitForUpdate() : publish({ update: ready ? "ready" : "failed" });
/** Android closes the app while it installs. If nothing happens, the button comes back. */
export function waitForUpdate(): void {
  publish({ update: "installing" });
  window.setTimeout(() => state.update === "installing" && receiveUpdate(true), 60_000);
}

/** Opens one setting of the phone. */
export const openAlertSetting = (item: AlertSetting) => openApp(`omnidrop-alerts://fix?item=${item}`);
export const confirmXiaomiSettings = () => openApp("omnidrop-alerts://confirm");
/** The real alarm, for a moment. */
export const testPhoneAlarm = () => openApp("omnidrop-alerts://test");

/** What the phone still does not allow: nothing, in a browser and until the phone answers. */
export function useAlertSetup() {
  const { phone, later, guide, notice, update, busy } = useSyncExternalStore(subscribe, () => state, () => START);
  const missing = SETTINGS.filter((item) => phone?.[item] === false);
  const unconfirmed = phone?.maker === "xiaomi" && !phone.confirmed;
  // One thing at a time: the newer version, or what the phone does not allow.
  const updating = needsUpdate() && (notice === "first" ||
    (notice === "offer" && !busy && !guide && (update !== null || !updatesItself())));
  return { phone, later, guide, missing, unconfirmed, incomplete: missing.length > 0 || unconfirmed, updating, update };
}

/** What a phone may take to start listening. */
const STARTS_IN_MS = 20_000;

/** v1.5.3: on shift, or with the store online, and the phone does not listen by itself: locked, it would stay silent. */
export function useNotListening(): boolean {
  const { phone } = useAlertSetup();
  const off = hearsByItself() && phone?.listening === false;
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!off) return;
    const timer = window.setTimeout(() => setLate(true), STARTS_IN_MS);
    return () => {
      window.clearTimeout(timer);
      setLate(false);
    };
  }, [off]);
  return off && late;
}

/** While something waits the page says it again this often: the phone may have been in a call. */
const REPEAT_MS = 10_000;

/**
 * Tells the phone what this person wants to hear, again whenever it changes; the server ends it when there is nothing
 * left to listen for. True: the phone rings, so the page does not.
 *
 * v1.5.2: `waiting`, the orders nobody answered, also go to the phone. While it is not asking the server by itself it rings
 * with them, the same alarm until the answer. That does not last with the phone locked: the page falls asleep.
 */
export function usePhoneAlarm({ session, sound, listen = 0, store = "", waiting, busy = false }: {
  /** A real one: the demo only sounds in its page. */
  session: boolean;
  sound: boolean;
  /** What there is to listen for: each change makes the phone ask the server at once. */
  listen?: number | string;
  store?: string;
  /** Only OmniRider and OmniStore: the page of a customer sounds by itself while they look at it. */
  waiting?: readonly string[];
  /** On shift, or with an order nobody answered: the notice of a newer version waits. */
  busy?: boolean;
}): boolean {
  useLayoutEffect(() => {
    if (!busy) return;
    publish({ busy });
    return () => publish({ busy: false });
  }, [busy]);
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
