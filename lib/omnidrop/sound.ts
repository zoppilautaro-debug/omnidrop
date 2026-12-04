"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Bloque 6D: shared alert sound (horn-like beep) for rider and merchant views.
const STORAGE_KEY = "omnidrop_alert_sound";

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
 * Returns the cleanup.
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

// Bloque 6D: two loud bursts, each a square (880Hz) + sawtooth (660Hz) pair.
// Alerta: `times` repeats the pair (the rider uses 3, about 2 s; the store 1).
export function playHornAlert(times = 1): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume();
    const burst = 0.18;
    const gap = 0.08;
    const pause = 0.25;
    const start = ctx.currentTime + 0.02;
    const repeats = Math.max(1, Math.min(5, Math.floor(times)));
    for (let i = 0; i < 2 * repeats; i += 1) {
      const t0 = start + i * (burst + gap) + Math.floor(i / 2) * pause;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + burst);
      gain.connect(ctx.destination);
      const tones: [OscillatorType, number][] = [
        ["square", 880],
        ["sawtooth", 660],
      ];
      for (const [type, freq] of tones) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        osc.connect(gain);
        osc.start(t0);
        osc.stop(t0 + burst + 0.02);
      }
    }
  } catch {
    // Audio is optional; never throw.
  }
}

/**
 * F6.3: soft "ding-dong" for the customer (rider message or "at the door"):
 * two sine tones, about 0.8 s, plus a short vibration where the phone allows it.
 */
export function playDoorbellAlert(): void {
  try {
    navigator.vibrate?.([200, 100, 200]);
  } catch {
    // Vibration is optional; never throw.
  }
  try {
    const ctx = getContext();
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume();
    const start = ctx.currentTime + 0.02;
    const notes: [number, number][] = [
      [988, 0],
      [784, 0.35],
    ];
    for (const [freq, offset] of notes) {
      const t0 = start + offset;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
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

export function useAlertSound(): { enabled: boolean; setEnabled: (on: boolean) => void } {
  const [enabled, setEnabledState] = useState(true);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved !== null) setEnabledState(saved === "1");
    } catch {
      // localStorage may be unavailable.
    }
  }, []);

  const setEnabled = useCallback((on: boolean) => {
    setEnabledState(on);
    try {
      window.localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
    } catch {
      // localStorage may be unavailable.
    }
    if (on) unlockAlertSound();
  }, []);

  return { enabled, setEnabled };
}

/**
 * R11: the list fills in after the view opens (saved orders, then the
 * server): orders that appear in this first window are known, not new.
 */
export const ALERT_QUIET_MS = 10_000;

// Bloque 6D: plays the horn when an id that was not seen before appears.
// F6.3: `play` swaps the sound (the customer uses the doorbell).
export function useNewItemAlert(
  ids: readonly string[],
  enabled: boolean,
  times = 1,
  play?: () => void,
): void {
  const seen = useRef<Set<string> | null>(null);
  const openedAt = useRef(0);
  const key = ids.join(",");

  useEffect(() => {
    const current = key ? key.split(",") : [];
    if (seen.current === null) {
      seen.current = new Set(current);
      openedAt.current = Date.now();
      return;
    }
    const known = seen.current;
    const hasNew = current.some((id) => !known.has(id));
    current.forEach((id) => known.add(id));
    // R11: silent while the list fills in after opening (the screen shows them at once).
    if (hasNew && enabled && Date.now() - openedAt.current >= ALERT_QUIET_MS) {
      if (play) play();
      else playHornAlert(times);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
