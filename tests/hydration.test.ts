import { createConductor } from "../src/core/conductor";
import { createOrchestratedAdapter } from "../src/core/orchestrator";
import { defineDerivedSection, defineSection } from "../src/core/section";
import { createAtomAdapter } from "../src/adapters/atom";
import { createQueryAdapter } from "../src/adapters/query";
import { createZustandAdapter, type ZustandStore } from "../src/adapters/zustand";

type Counter = { count: number; increment: () => void };

const createCounterStore = (): ZustandStore<Counter> => {
  const listeners = new Set<(state: Counter, previous: Counter) => void>();
  const setState: ZustandStore<Counter>["setState"] = (next, replace) => {
    const previous = state;
    state = replace ? (next as Counter) : { ...state, ...next };
    listeners.forEach((cb) => cb(state, previous));
  };
  let state: Counter = {
    count: 0,
    increment: () => setState({ count: state.count + 1 })
  };
  return {
    getState: () => state,
    setState,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    }
  };
};

beforeEach(() => localStorage.clear());

describe("starting with a saved value", () => {
  const start = (bootstrap?: Record<string, unknown>) => {
    const source = createAtomAdapter({ items: 0 });
    const conductor = createConductor({
      sections: [
        defineSection({ key: "cart", source, persist: { key: "cart", storage: localStorage } })
      ],
      derived: [
        defineDerivedSection({
          key: "total",
          inputs: ["cart"],
          compute: (cart: { items: number }) => cart.items * 2
        })
      ],
      bootstrap,
      scheduler: "sync"
    });
    return { source, conductor };
  };

  it("restores it after a reload and keeps following the source", () => {
    const first = start();
    first.conductor.getSection("cart").set({ items: 3 });
    first.conductor.destroy();

    const { source, conductor } = start();
    expect(source.get()).toEqual({ items: 3 });
    expect(conductor.getSectionValue("total")).toBe(6);

    source.set({ items: 4 });
    expect(conductor.getSectionValue("total")).toBe(8);
  });

  it("takes bootstrap values", () => {
    const { source, conductor } = start({ cart: { items: 5 } });
    expect(source.get()).toEqual({ items: 5 });
    expect(conductor.getSectionValue("total")).toBe(10);
  });
});

it("keeps the actions of a Zustand store after a reload", () => {
  const start = () => {
    const store = createCounterStore();
    const conductor = createConductor({
      sections: [
        defineSection({
          key: "counter",
          source: createZustandAdapter(store),
          persist: { key: "counter", storage: localStorage }
        })
      ],
      scheduler: "sync"
    });
    return { store, conductor };
  };
  const first = start();
  first.store.getState().increment();
  first.conductor.destroy();

  const { store, conductor } = start();
  conductor.getSectionValue<Counter>("counter").increment();
  expect(store.getState().count).toBe(2);
  expect(conductor.getSectionValue<Counter>("counter").count).toBe(2);
});

it("starts again after undefined was persisted", () => {
  const start = () =>
    createConductor({
      sections: [
        defineSection<string | undefined>({
          key: "note",
          source: createAtomAdapter<string | undefined>("default"),
          persist: { key: "note", storage: localStorage }
        })
      ],
      scheduler: "sync"
    });
  start().getSection<string | undefined>("note").set(undefined);
  expect(localStorage.getItem("note")).toBeNull();

  // Written by 0.2.1 and earlier.
  localStorage.setItem("note", "undefined");
  expect(start().getSectionValue("note")).toBe("default");
});

it("query data goes stale although other queries are active", () => {
  let time = 0;
  const entries: Record<string, { data: unknown; dataUpdatedAt: number }> = {
    stock: { data: 1, dataUpdatedAt: 0 }
  };
  const listeners = new Set<() => void>();
  const queryClient = {
    getQueryData: (key: unknown) => entries[String(key)]?.data,
    getQueryState: (key: unknown) => entries[String(key)],
    setQueryData: (key: unknown, data: unknown) => {
      entries[String(key)] = { data, dataUpdatedAt: time };
      listeners.forEach((cb) => cb());
    },
    getQueryCache: () => ({
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => {
          listeners.delete(cb);
        };
      }
    })
  };
  const adapter = createOrchestratedAdapter<number>({
    instruments: [
      {
        id: "server",
        source: createQueryAdapter<number>({ queryClient, queryKey: "stock" }),
        priority: 2,
        staleAfterMs: 100
      },
      { id: "local", source: createAtomAdapter(9), priority: 1 }
    ],
    now: () => time
  });

  time = 80;
  queryClient.setQueryData("other", 1);
  expect(adapter.getSnapshot().sources.server.updatedAt).toBe(0);

  // A refetch that brings the same data makes it fresh again.
  queryClient.setQueryData("stock", 1);
  expect(adapter.getSnapshot().sources.server.updatedAt).toBe(80);

  time = 200;
  queryClient.setQueryData("other", 2);
  expect(adapter.getSnapshot().sources.server.stale).toBe(true);
});
