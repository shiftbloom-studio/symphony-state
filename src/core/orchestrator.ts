// SPDX-License-Identifier: MIT
import { isSameValue } from "./equality";
import type {
  InstrumentDefinition,
  OrchestratedAdapter,
  OrchestratorConfig,
  OrchestratorSnapshot,
  ReconcileContext,
  ReconcileFn,
  ResolutionState,
  SourceAdapter,
  Subscriber
} from "./types";

type InstrumentState<T> = {
  id: string;
  source?: SourceAdapter<T>;
  value: T;
  updatedAt: number;
  priority: number;
  staleAfterMs?: number;
  kind: string;
  role?: InstrumentDefinition<T>["role"];
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const defaultReconcile = <T,>(context: ReconcileContext<T>): ResolutionState<T> => {
  const entries = Object.entries(context.meta)
    .filter(([, meta]) => !meta.stale)
    .map(([id, meta]) => ({
      id,
      meta,
      value: context.values[id]
    }));

  if (entries.length === 0 && context.lastResolved) {
    return context.lastResolved;
  }

  const sorted = entries.sort((a, b) => {
    if (a.meta.priority !== b.meta.priority) {
      return b.meta.priority - a.meta.priority;
    }
    return b.meta.updatedAt - a.meta.updatedAt;
  });

  const winner = sorted[0];
  if (!winner) {
    const fallbackId = Object.keys(context.values)[0];
    if (!fallbackId) {
      throw new Error("Cannot reconcile: no instrument values available.");
    }
    return {
      value: context.values[fallbackId],
      sourceId: fallbackId,
      updatedAt: Date.now()
    };
  }

  return {
    value: winner.value,
    sourceId: winner.id,
    updatedAt: winner.meta.updatedAt
  };
};

const buildSnapshot = <T,>(
  state: Map<string, InstrumentState<T>>,
  resolved: ResolutionState<T> | undefined
): OrchestratorSnapshot<T> => {
  const sources: OrchestratorSnapshot<T>["sources"] = {};
  state.forEach((instrument) => {
    sources[instrument.id] = {
      value: instrument.value,
      priority: instrument.priority,
      updatedAt: instrument.updatedAt,
      stale: false,
      kind: instrument.kind,
      role: instrument.role
    };
  });

  if (!resolved) {
    const sourceIds = Object.keys(sources);
    if (sourceIds.length === 0) {
      throw new Error("Cannot build snapshot: no sources available");
    }
    const fallbackId = sourceIds[0];
    const fallback = sources[fallbackId]!;
    return {
      value: fallback.value,
      driver: fallbackId,
      sources
    };
  }

  return {
    value: resolved.value,
    driver: resolved.sourceId,
    sources
  };
};

const resolveInstrumentPriority = <T,>(
  instruments: InstrumentDefinition<T>[],
  optimisticPriority?: number
) => {
  const priorities = instruments.map((instrument) => instrument.priority ?? 0);
  const max = priorities.length > 0 ? Math.max(...priorities) : 0;
  return optimisticPriority ?? max + 1;
};

export const createOrchestratedAdapter = <T,>(
  config: OrchestratorConfig<T>
): OrchestratedAdapter<T> => {
  if (config.instruments.length === 0) {
    throw new Error("createOrchestratedAdapter requires at least one instrument.");
  }

  const now = config.now ?? (() => Date.now());
  const instruments = new Map<string, InstrumentState<T>>();
  const subscribers = new Set<Subscriber>();
  const subscriptions: Array<() => void> = [];
  const reconcile: ReconcileFn<T> = config.reconcile ?? defaultReconcile;
  const optimisticId = config.optimisticSourceId ?? "optimistic";

  for (const instrument of config.instruments) {
    if (instruments.has(instrument.id)) {
      throw new Error(`Duplicate instrument id "${instrument.id}".`);
    }
    const value = instrument.source.get();
    const state: InstrumentState<T> = {
      id: instrument.id,
      source: instrument.source,
      value,
      updatedAt: now(),
      priority: instrument.priority ?? 0,
      staleAfterMs: instrument.staleAfterMs,
      kind: instrument.source.kind,
      role: instrument.role
    };
    instruments.set(instrument.id, state);
  }

  if (config.optimistic) {
    const optimisticPriority = resolveInstrumentPriority(
      config.instruments,
      config.optimisticPriority
    );
    const firstInstrument = instruments.values().next().value;
    if (!firstInstrument) {
      throw new Error("Optimistic orchestration requires at least one instrument with a value.");
    }
    instruments.set(optimisticId, {
      id: optimisticId,
      value: firstInstrument.value,
      updatedAt: 0,
      priority: optimisticPriority,
      kind: "optimistic",
      role: "optimistic"
    });
  }

  let resolved: ResolutionState<T> | undefined;

  // The optimistic value starts as a copy of the first instrument and follows it.
  // A write makes it independent, and the next change in a source retires it, so
  // that the regular precedence decides again.
  let optimisticPhase: "following" | "written" | "retired" = "following";
  let writing = false;

  const isStale = (instrument: InstrumentState<T>) =>
    (instrument.id === optimisticId &&
      instrument.source === undefined &&
      optimisticPhase === "retired") ||
    (typeof instrument.staleAfterMs === "number" &&
      now() - instrument.updatedAt > instrument.staleAfterMs);

  const computeResolved = (reason: ReconcileContext<T>["reason"]) => {
    const values: Record<string, T> = {};
    const meta: Record<string, ReconcileContext<T>["meta"][string]> = {};
    instruments.forEach((instrument) => {
      const stale = isStale(instrument);
      values[instrument.id] = instrument.value;
      meta[instrument.id] = {
        priority: instrument.priority,
        updatedAt: instrument.updatedAt,
        stale,
        kind: instrument.kind,
        role: instrument.role
      };
    });

    resolved = reconcile({
      values,
      meta,
      lastResolved: resolved,
      reason
    });
  };

  computeResolved("init");

  const notifyIfChanged = (previous: T | undefined) => {
    if (!resolved) {
      return;
    }
    if (previous !== undefined && Object.is(previous, resolved.value)) {
      return;
    }
    subscribers.forEach((subscriber) => subscriber());
  };

  const updateFromSource = (id: string, value: T) => {
    const state = instruments.get(id);
    if (!state) {
      return;
    }
    const previous = resolved?.value;
    // Stores also notify when nothing changed here (a refetch that starts, another
    // Redux slice). Those must not end an optimistic update.
    if (!writing && !isSameValue(state.value, value)) {
      const optimistic = instruments.get(optimisticId);
      if (optimisticPhase === "following" && id === config.instruments[0].id && optimistic) {
        optimistic.value = value;
      } else {
        optimisticPhase = "retired";
      }
    }
    state.value = value;
    state.updatedAt = now();
    computeResolved("source-update");
    notifyIfChanged(previous);
  };

  instruments.forEach((instrument) => {
    if (!instrument.source) {
      return;
    }
    const unsubscribe = instrument.source.subscribe(() => {
      updateFromSource(instrument.id, instrument.source!.get());
    });
    subscriptions.push(unsubscribe);
  });

  const writeToSource = (
    target: InstrumentState<T>,
    source: SourceAdapter<T>,
    next: T
  ) => {
    let notified = false;
    const unsubscribe = source.subscribe(() => {
      notified = true;
    });
    writing = true;
    try {
      source.set(next);
    } finally {
      writing = false;
      unsubscribe();
    }
    // Some sources (URL params, for one) do not report their own writes.
    if (!notified) {
      target.value = next;
      target.updatedAt = now();
    }
  };

  const set = (next: T) => {
    const previous = resolved?.value;
    if (config.optimistic) {
      const optimistic = instruments.get(optimisticId);
      if (optimistic) {
        optimistic.value = next;
        optimistic.updatedAt = now();
        optimisticPhase = "written";
      }
    }

    if (config.writeTo) {
      const target = instruments.get(config.writeTo);
      if (!target) {
        throw new Error(`Unknown write target "${config.writeTo}".`);
      }
      const source = target.source;
      if (!source) {
        throw new Error(
          `Write target "${config.writeTo}" has no source configured.`
        );
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (typeof (source as any).set !== "function") {
        throw new Error(
          `Write target "${config.writeTo}" does not support write operations.`
        );
      }
      writeToSource(target, source, next);
    }

    computeResolved("set");
    notifyIfChanged(previous);
  };

  const patch = (partial: Partial<T>) => {
    if (!isObject(partial)) {
      throw new Error("Orchestrated adapter patch requires object values.");
    }
    const base = resolved?.value;
    if (!isObject(base)) {
      throw new Error("Orchestrated adapter patch requires object values.");
    }
    
    const next = { ...base, ...partial } as T;
    const previous = resolved?.value;
    
    if (config.optimistic) {
      const optimistic = instruments.get(optimisticId);
      if (optimistic) {
        optimistic.value = next;
        optimistic.updatedAt = now();
        optimisticPhase = "written";
      }
    }

    if (config.writeTo) {
      const target = instruments.get(config.writeTo);
      if (!target) {
        throw new Error(`Unknown write target "${config.writeTo}".`);
      }
      const source = target.source;
      if (!source) {
        throw new Error(
          `Write target "${config.writeTo}" has no source configured.`
        );
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (typeof (source as any).set !== "function") {
        throw new Error(
          `Write target "${config.writeTo}" does not support write operations.`
        );
      }
      writeToSource(target, source, next);
    }

    computeResolved("patch");
    notifyIfChanged(previous);
  };

  const get = () => {
    if (!resolved) {
      computeResolved("init");
    }
    return resolved?.value as T;
  };

  const subscribe = (cb: Subscriber) => {
    subscribers.add(cb);
    return () => {
      subscribers.delete(cb);
    };
  };

  const getSnapshot = (): OrchestratorSnapshot<T> => {
    const snapshot = buildSnapshot(instruments, resolved);
    Object.keys(snapshot.sources).forEach((key) => {
      const instrument = instruments.get(key);
      if (!instrument) {
        return;
      }
      snapshot.sources[key].stale = isStale(instrument);
    });
    return snapshot;
  };

  const destroy = () => {
    subscriptions.forEach((unsubscribe) => unsubscribe());
    instruments.forEach((instrument) => instrument.source?.destroy?.());
    subscribers.clear();
  };

  return {
    get,
    set,
    patch,
    subscribe,
    kind: "orchestrated",
    getSnapshot,
    destroy
  };
};
