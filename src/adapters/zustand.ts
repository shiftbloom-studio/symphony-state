// SPDX-License-Identifier: MIT
import type { SourceAdapter, Subscriber, Unsubscribe } from "../core/types";

export type ZustandStore<T> = {
  getState: () => T;
  setState: (next: T | Partial<T>, replace?: boolean) => void;
  subscribe: (listener: (state: T, prevState: T) => void) => Unsubscribe;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Actions live in the state but not in JSON, so a value from storage or the server
// comes without them. Replacing the state must not remove them from the store.
const keepActions = <T>(current: T, next: T): T => {
  if (!isObject(current) || !isObject(next)) {
    return next;
  }
  const missing = Object.entries(current).filter(
    ([key, value]) => typeof value === "function" && !(key in next)
  );
  return missing.length > 0 ? { ...next, ...Object.fromEntries(missing) } : next;
};

export const createZustandAdapter = <T>(store: ZustandStore<T>): SourceAdapter<T> => {
  return {
    kind: "zustand",
    get: store.getState,
    set: (next) => store.setState(keepActions(store.getState(), next), true),
    patch: (partial) => store.setState(partial, false),
    subscribe: (cb: Subscriber) => store.subscribe(() => cb())
  };
};
