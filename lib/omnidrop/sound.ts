"use client";

import { useCallback, useEffect, useState } from "react";

// Bloque 6D: shared alert sound (horn) for rider and merchant views.
// v1.5.1: a new name, so an "off" saved before no longer counts: every role starts with the sound on.
const STORAGE_KEY = "omnidrop_alert_sound_on";

/** Long enough to be felt in a pocket. */
const VIBRATION = [600, 150, 600, 150, 600];

let audioContext: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (audioContext) return audioContext;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioContext = new Ctor();
  } catch {
    audioContext = null;
  }
  return audioContext;
}

// Bloque 6D: call from a user gesture so browsers allow audio later.
export function unlockAlertSound(): void {
  try {
    // Created here, inside the touch, the context may start (WebView autoplay rule).
    const ctx = getContext();
    if (!ctx || ctx.state === "running") return;
    void Promise.resolve(ctx.resume()).catch(() => undefined);
    // A silent frame started inside the touch opens the audio output (some WebViews).
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, 22050);
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Audio is optional; never throw.
  }
}

/**
 * Alerta: Chromium lets audio start only right after a touch or a key
 * ("user activation": pointerup and touchend count, pointerdown does not on
 * touch screens). Every one of them unlocks the sound again, so audio that
 * Android suspended in the background comes back with the next touch.
 * Armed once for the whole app (app-wrapper). Returns the cleanup.
 */
const UNLOCK_EVENTS = ["pointerup", "touchend", "keydown"] as const;

export function armAlertSoundUnlock(): () => void {
  if (typeof document === "undefined") return () => undefined;
  const unlock = () => unlockAlertSound();
  for (const type of UNLOCK_EVENTS) document.addEventListener(type, unlock, { capture: true, passive: true });
  return () => {
    for (const type of UNLOCK_EVENTS) document.removeEventListener(type, unlock, { capture: true });
  };
}

/** Alerta: the sound can play now (unlocked and not suspended). */
export function alertSoundReady(): boolean {
  return audioContext !== null && audioContext.state === "running";
}

/** The moment of a sound that still waits for the first touch. */
let waitingAt = -1;

/** When a sound starts. While the browser blocks the audio, one waits for the touch; the rest would pile up on it. */
function startTime(ctx: AudioContext): number | null {
  if (ctx.state === "running") return ctx.currentTime;
  void Promise.resolve(ctx.resume()).catch(() => undefined);
  if (waitingAt === ctx.currentTime) return null;
  waitingAt = ctx.currentTime;
  return waitingAt;
}

function vibrate(): void {
  try {
    navigator.vibrate?.(VIBRATION);
  } catch {
    // Vibration is optional; never throw.
  }
}

/** Between 1 and 3 kHz, where the traffic covers it least and a phone speaker is strongest. */
const HORN: readonly [OscillatorType, number][] = [
  ["square", 1400],
  ["sawtooth", 2100],
];

// Bloque 6D: the horn of the rider and the store: three pairs of bursts (about 2 s), at full volume from the start.
export function playHornAlert(): void {
  vibrate();
  try {
    const ctx = getContext();
    const start = ctx && startTime(ctx);
    if (!ctx || start === null) return;
    const burst = 0.18;
    const gap = 0.08;
    const pause = 0.25;
    for (let i = 0; i < 6; i += 1) {
      const t0 = start + i * (burst + gap) + Math.floor(i / 2) * pause;
      for (const [type, freq] of HORN) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        osc.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + burst);
      }
    }
  } catch {
    // Audio is optional; never throw.
  }
}

/** F6.3: "ding-dong" for the customer: two bells, about 0.8 s. Each one starts at full volume and fades. */
export function playDoorbellAlert(): void {
  vibrate();
  try {
    const ctx = getContext();
    const start = ctx && startTime(ctx);
    if (!ctx || start === null) return;
    const notes: [number, number][] = [
      [1319, 0],
      [1047, 0.35],
    ];
    for (const [freq, offset] of notes) {
      const t0 = start + offset;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
      gain.connect(ctx.destination);
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(t0);
      osc.stop(t0 + 0.47);
    }
  } catch {
    // Audio is optional; never throw.
  }
}

/** From a touch. The browser asks the person once; afterwards it answers by itself. */
export async function askSystemNotices(): Promise<void> {
  try {
    await Notification.requestPermission();
  } catch {
    // Pi Browser and the phone apps have none.
  }
}

/** A notice of the system, also with the tab minimized, where the browser has them and the person allowed them. */
export async function showSystemNotice(title: string, body: string): Promise<void> {
  try {
    if (Notification.permission !== "granted") return;
    // Chrome on a phone only shows them through a worker.
    await navigator.serviceWorker.register("/sw.js");
    const worker = await navigator.serviceWorker.ready;
    await worker.showNotification(title, {
      body,
      tag: title,
      icon: "/apple-icon.png",
      requireInteraction: true,
      renotify: true,
      vibrate: VIBRATION,
      data: window.location.pathname,
    } as NotificationOptions);
  } catch {
    // The page still sounds and vibrates.
  }
}

/** `session`: a real one. There, the first touch also asks for the notices of the system. */
export function useAlertSound(session: boolean): { enabled: boolean; setEnabled: (on: boolean) => void } {
  // Read before the first alert: what already waits rings at once, unless this person turned it off.
  const [enabled, setEnabledState] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) !== "0";
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!session || !enabled) return;
    document.addEventListener("click", askSystemNotices, { once: true });
    return () => document.removeEventListener("click", askSystemNotices);
  }, [session, enabled]);

  const setEnabled = useCallback((on: boolean) => {
    setEnabledState(on);
    try {
      window.localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
    } catch {
      // localStorage may be unavailable.
    }
    if (on) void askSystemNotices();
  }, []);

  return { enabled, setEnabled };
}

/** What already sounded in this page: it does not sound again when its screen opens once more. */
const heard = new Set<string>();

/**
 * Bloque 6D: `alert` runs once for every id nobody heard yet, also for what was already waiting when the
 * screen opened (v1.5.1: no quiet start). While it is off nothing counts as heard.
 */
export function useNewItemAlert(ids: readonly string[], enabled: boolean, alert: (fresh: string[]) => void): void {
  const key = ids.join(",");

  useEffect(() => {
    const fresh = enabled ? key.split(",").filter((id) => id && !heard.has(id)) : [];
    if (fresh.length === 0) return;
    fresh.forEach((id) => heard.add(id));
    alert(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
}
