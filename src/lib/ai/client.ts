"use client";

import { useSyncExternalStore } from "react";
import { PROVIDERS } from "./catalog";

/**
 * The reader's choice to have AI notes written as pages open, kept in this browser ("1" on, "0" off). Without a
 * choice it is on for free AI, which costs nothing, and off for a paid key, which would spend their money.
 */
const AUTO = "ll-ai-auto";
/** The page whose AI notes the reader asked for before leaving to sign in or connect: written as soon as they are back. */
const WAITING = "ll-ai-waiting";
const CHANGED = "ll-ai-auto-changed";

const read = (store: () => Storage, key: string): string | null => {
  try {
    return store().getItem(key);
  } catch {
    return null; // storage can be blocked; the feature then simply stays off
  }
};
const write = (store: () => Storage, key: string, value: string | null) => {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    // see above
  }
};

const subscribe = (cb: () => void) => {
  addEventListener(CHANGED, cb);
  addEventListener("storage", cb);
  return () => {
    removeEventListener(CHANGED, cb);
    removeEventListener("storage", cb);
  };
};

const isAuto = (free: boolean) => {
  const choice = read(() => localStorage, AUTO);
  return choice === "1" || (choice !== "0" && free);
};

export function useAutoAi(free = false): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => isAuto(free), () => false);
  return [
    on,
    (next) => {
      write(() => localStorage, AUTO, next ? "1" : "0");
      dispatchEvent(new Event(CHANGED));
    },
  ];
}

export const here = () => location.pathname + location.search;
export const rememberWaiting = () => write(() => sessionStorage, WAITING, here());

/** Whether AI notes should be written now without a click: the reader asked before signing in, or has them written automatically. */
export function shouldRunNow(provider?: string): boolean {
  if (read(() => sessionStorage, WAITING) === here()) {
    write(() => sessionStorage, WAITING, null);
    return true;
  }
  return isAuto(provider === PROVIDERS.openrouter.label);
}
