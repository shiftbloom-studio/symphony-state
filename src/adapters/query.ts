// SPDX-License-Identifier: MIT
import type { SourceAdapter, Subscriber, Unsubscribe } from "../core/types";

export type QueryClientLike = {
  getQueryData: (key: unknown) => unknown;
  setQueryData: (key: unknown, updater: unknown) => void;
  getQueryCache: () => { subscribe: (listener: () => void) => Unsubscribe };
};

export type QueryAdapterOptions = {
  queryClient: QueryClientLike;
  queryKey: unknown;
};

export const createQueryAdapter = <T>(options: QueryAdapterOptions): SourceAdapter<T> => {
  const client = options.queryClient as QueryClientLike & {
    getQueryState?: (key: unknown) => { data?: unknown; dataUpdatedAt?: number } | undefined;
  };
  let last: T | undefined;

  return {
    kind: "query",
    get: () => {
      const data = client.getQueryData(options.queryKey) as T;
      // Entries without observers are garbage collected. Keep the last data then,
      // the same way a mounted query keeps showing it.
      if (data === undefined && client.getQueryState?.(options.queryKey) === undefined) {
        return last as T;
      }
      last = data;
      return data;
    },
    set: (next) => {
      options.queryClient.setQueryData(options.queryKey, next);
    },
    subscribe: (cb: Subscriber) => {
      let seen = client.getQueryState?.(options.queryKey);
      return client.getQueryCache().subscribe(() => {
        if (client.getQueryState) {
          // The cache reports every event of every query. Only new data for this key
          // counts, also when a refetch brought the same data again.
          const state = client.getQueryState(options.queryKey);
          if (
            !state ||
            (seen &&
              Object.is(state.data, seen.data) &&
              state.dataUpdatedAt === seen.dataUpdatedAt)
          ) {
            return;
          }
          seen = state;
        }
        cb();
      });
    }
  };
};
