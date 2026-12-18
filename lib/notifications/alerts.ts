"use client";

/**
 * How a person is alerted, on this device: a chime, desktop (system)
 * notifications that show even when TechTrack is in a background tab, and a
 * reminder of their pending tickets every N minutes. Browser-only.
 */
import { useSyncExternalStore } from "react";

export interface AlertSettings {
  /** Play a chime with each pop-up. */
  sound: boolean;
  /** Show system notifications too (needs the browser's permission). */
  desktop: boolean;
  /** Remind about pending tickets every N minutes; 0 = never. */
  remindMin: number;
}

export const REMIND_CHOICES = [
  { value: 0, label: "Off" },
  { value: 30, label: "Every 30 min" },
  { value: 60, label: "Every hour" },
  { value: 120, label: "Every 2 hours" },
  { value: 240, label: "Every 4 hours" },
];

const DEFAULTS: AlertSettings = { sound: true, desktop: true, remindMin: 60 };
const KEY = "tt:alerts";
const EVENT = "tt:alerts-changed";

let cached: { raw: string | null; value: AlertSettings } | null = null;
function read(): AlertSettings {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    /* private mode */
  }
  if (cached && cached.raw === raw) return cached.value; // same object while unchanged (useSyncExternalStore)
  let value = DEFAULTS;
  try {
    if (raw) value = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<AlertSettings>) };
  } catch {
    /* bad JSON: defaults */
  }
  cached = { raw, value };
  return value;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function getAlertSettings(): AlertSettings {
  return typeof window === "undefined" ? DEFAULTS : read();
}

export function setAlertSettings(patch: Partial<AlertSettings>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch }));
  } catch {
    /* not remembered */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useAlertSettings(): [AlertSettings, (patch: Partial<AlertSettings>) => void] {
  const s = useSyncExternalStore(subscribe, read, () => DEFAULTS);
  return [s, setAlertSettings];
}

/* ---------- desktop notifications ---------- */

export type DesktopState = "unsupported" | "default" | "granted" | "denied";

export function desktopState(): DesktopState {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission as DesktopState;
}

/** Ask the browser for permission (call from a click). */
export async function enableDesktop(): Promise<DesktopState> {
  if (desktopState() === "unsupported") return "unsupported";
  const p = await Notification.requestPermission().catch(() => "denied" as NotificationPermission);
  setAlertSettings({ desktop: p === "granted" });
  return p as DesktopState;
}

/**
 * A system notification, when allowed and TechTrack isn't the window in front
 * (in front, the in-page pop-up already shows it). `tag` replaces an older one.
 */
export function desktopNotify(n: { title: string; body: string; tag: string; urgent?: boolean; onClick?: () => void }) {
  if (desktopState() !== "granted" || !getAlertSettings().desktop) return;
  if (document.visibilityState === "visible" && document.hasFocus()) return;
  try {
    const note = new Notification(n.title, { body: n.body, tag: n.tag, icon: "/brand/atlas-techtrack-icon.png", requireInteraction: !!n.urgent });
    note.onclick = () => {
      window.focus();
      n.onClick?.();
      note.close();
    };
  } catch {
    /* some browsers only allow it from a service worker: the pop-up still shows */
  }
}

/* ---------- the chime ---------- */

let ctx: AudioContext | null = null;

/** Browsers only play sound after the person has clicked or typed once: get the audio ready then. */
export function unlockAudioOnFirstGesture() {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    try {
      ctx ??= new AudioContext();
      void ctx.resume();
    } catch {
      /* no audio */
    }
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

/** A short two-note chime (three, rising, when urgent). Silent when sound is off. */
export function chime(urgent = false, force = false) {
  if (!force && !getAlertSettings().sound) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const notes = urgent ? [784, 988, 1319] : [880, 1175];
    const t0 = ctx.currentTime + 0.02;
    notes.forEach((f, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      const at = t0 + i * 0.16;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(at);
      osc.stop(at + 0.5);
    });
  } catch {
    /* no audio on this device */
  }
}
