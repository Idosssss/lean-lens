"use client";

import { useSyncExternalStore } from "react";

/**
 * Which declaration the reader is looking at in the file view, shared between the reader (which
 * knows the scroll position) and the sidebar's outline (which marks it). The two sit in different
 * parts of the page, so a tiny store is simpler than threading props through the layout.
 */
let current: string | null = null;
const subscribers = new Set<() => void>();

export function setReading(fullName: string | null) {
  if (fullName === current) return;
  current = fullName;
  subscribers.forEach((f) => f());
}

function subscribe(f: () => void) {
  subscribers.add(f);
  return () => subscribers.delete(f);
}

export function useReading(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
