"use client";

import { useSyncExternalStore } from "react";

/** The reader's choice to have AI notes written as pages open, kept in this browser. Off unless they turn it on: it spends their requests. */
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

export function useAutoAi(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => read(() => localStorage, AUTO) === "1", () => false);
  return [
    on,
    (next) => {
      write(() => localStorage, AUTO, next ? "1" : null);
      dispatchEvent(new Event(CHANGED));
    },
  ];
}

export const here = () => location.pathname + location.search;
export const rememberWaiting = () => write(() => sessionStorage, WAITING, here());

/** Whether AI notes should be written now without a click: the reader asked before signing in, or turned "automatic" on. */
export function shouldRunNow(): boolean {
  if (read(() => sessionStorage, WAITING) === here()) {
    write(() => sessionStorage, WAITING, null);
    return true;
  }
  return read(() => localStorage, AUTO) === "1";
}
