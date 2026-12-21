// SPDX-License-Identifier: MIT
import type { SourceAdapter, Subscriber, Unsubscribe } from "../core/types";

export type UrlAdapterOptions<T> = {
  parse: (params: URLSearchParams) => T;
  serialize: (value: T) => URLSearchParams;
  getSearchParams?: () => URLSearchParams;
  setSearchParams?: (params: URLSearchParams) => void;
  subscribe?: (cb: Subscriber) => Unsubscribe;
  kind?: string;
};

const defaultGetParams = () => {
  if (typeof window === "undefined") {
    return new URLSearchParams();
  }
  return new URLSearchParams(window.location.search);
};

const defaultSetParams = (params: URLSearchParams) => {
  if (typeof window === "undefined") {
    return;
  }
  const url = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
  window.history.replaceState({}, "", url);
};

const defaultSubscribe = (cb: Subscriber): Unsubscribe => {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const handler = () => cb();
  window.addEventListener("popstate", handler);

  // `popstate` stays silent for pushState and replaceState, which is how routers
  // navigate. The Navigation API reports those too, where the browser has it.
  const navigation = (window as { navigation?: EventTarget }).navigation;
  let active = true;
  // Routers may navigate while React is committing, so report right after that.
  const deferred = () => {
    queueMicrotask(() => {
      if (active) {
        cb();
      }
    });
  };
  navigation?.addEventListener("currententrychange", deferred);

  return () => {
    active = false;
    window.removeEventListener("popstate", handler);
    navigation?.removeEventListener("currententrychange", deferred);
  };
};

export const createUrlParamsAdapter = <T>(
  options: UrlAdapterOptions<T>
): SourceAdapter<T> => {
  const getParams = options.getSearchParams ?? defaultGetParams;
  const setParams = options.setSearchParams ?? defaultSetParams;
  const subscribe = options.subscribe ?? defaultSubscribe;

  // Reuse the parsed value until the params change, so that navigations which leave
  // them alone are not mistaken for an update.
  let cached: { search: string; value: T } | undefined;

  return {
    kind: options.kind ?? "url",
    get: () => {
      const params = getParams();
      const search = params.toString();
      if (cached?.search !== search) {
        cached = { search, value: options.parse(params) };
      }
      return cached.value;
    },
    set: (next) => {
      const params = options.serialize(next);
      const search = params.toString();
      setParams(params);
      // A router may apply the write later; until then the old params still count.
      if (getParams().toString() === search) {
        cached = { search, value: next };
      }
    },
    subscribe
  };
};
