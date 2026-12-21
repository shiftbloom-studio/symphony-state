import React from "react";
import { act, render } from "@testing-library/react";
import { createConductor } from "../src/core/conductor";
import { createOrchestratedAdapter } from "../src/core/orchestrator";
import { defineDerivedSection, defineSection } from "../src/core/section";
import { createAtomAdapter } from "../src/adapters/atom";
import { createQueryAdapter } from "../src/adapters/query";
import { createReduxAdapter } from "../src/adapters/redux";
import { createUrlParamsAdapter } from "../src/adapters/url";
import { SymphonyProvider } from "../src/react/SymphonyProvider";
import { useSection } from "../src/react/hooks";

const createReduxStore = <S,>(initial: S, reduce: (state: S, action: Partial<S>) => S) => {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    dispatch: (action: unknown) => {
      state = reduce(state, action as Partial<S>);
      listeners.forEach((cb) => cb());
      return action;
    },
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    }
  };
};

describe("changes made directly in a source", () => {
  it("reach the UI, derived sections, effects and storage", () => {
    const source = createAtomAdapter({ items: 1 });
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
      scheduler: "sync"
    });
    const seen: number[] = [];
    conductor.effect({
      when: ["cart"],
      run: (api) => seen.push(api.get<{ items: number }>("cart").items)
    });
    const View = () => (
      <p>
        {useSection<{ items: number }>("cart").value.items}/{useSection<number>("total").value}
      </p>
    );
    const { container } = render(
      <SymphonyProvider conductor={conductor}>
        <View />
      </SymphonyProvider>
    );

    act(() => source.set({ items: 5 }));

    expect(container).toHaveTextContent("5/10");
    expect(seen).toEqual([5]);
    expect(localStorage.getItem("cart")).toBe('{"items":5}');

    conductor.destroy();
    source.set({ items: 6 });
    expect(seen).toEqual([5]);
  });

  it("notify once per section when several sections share a store", () => {
    // `select` builds a new object on every call, as many selectors do.
    const store = createReduxStore({ a: 1, b: 1 }, (state, action) => ({
      ...state,
      ...action,
      b: Math.min(action.b ?? state.b, 10)
    }));
    const conductor = createConductor({
      sections: [
        defineSection({
          key: "a",
          source: createReduxAdapter(store, {
            select: (state) => ({ value: state.a }),
            update: (next) => ({ a: next.value })
          })
        }),
        defineSection({
          key: "b",
          source: createReduxAdapter(store, {
            select: (state) => ({ value: state.b }),
            update: (next) => ({ b: next.value })
          })
        })
      ],
      scheduler: "sync"
    });
    const notified: string[] = [];
    conductor.subscribe("a", () => notified.push("a"));
    conductor.subscribe("b", () => notified.push("b"));

    // The reducer caps b at 10; the section has to show what the store holds.
    conductor.getSection("b").set({ value: 50 });
    expect(conductor.getSectionValue("b")).toEqual({ value: 10 });
    expect(notified).toEqual(["b"]);

    store.dispatch({ a: 2, b: 3 });
    expect(conductor.getSectionValue("a")).toEqual({ value: 2 });
    expect(conductor.getSectionValue("b")).toEqual({ value: 3 });
    expect(notified.sort()).toEqual(["a", "b", "b"]);
  });

  it("are kept when they happen inside a transaction", () => {
    const source = createAtomAdapter({ a: 1, b: 1 });
    const conductor = createConductor({
      sections: [defineSection({ key: "s", source })],
      scheduler: "sync"
    });
    conductor.transaction(() => {
      conductor.getSection<{ a: number; b: number }>("s").patch({ b: 2 });
      source.set({ a: 9, b: 1 });
    });
    expect(conductor.getSectionValue("s")).toEqual({ a: 9, b: 2 });
    expect(source.get()).toEqual({ a: 9, b: 2 });
  });
});

describe("several updates to one section in a transaction", () => {
  it("are combined in call order", () => {
    type State = { a: number; b: number; c: number };
    const source = createAtomAdapter<State>({ a: 0, b: 0, c: 0 });
    const conductor = createConductor({
      sections: [defineSection({ key: "s", source })],
      scheduler: "sync"
    });
    const section = conductor.getSection<State>("s");
    let notified = 0;
    section.subscribe(() => (notified += 1));

    conductor.transaction(() => {
      section.patch({ a: 1 });
      section.patch({ b: 2 });
    });
    expect(section.get()).toEqual({ a: 1, b: 2, c: 0 });
    expect(notified).toBe(1);

    conductor.transaction(() => {
      section.set({ a: 5, b: 5, c: 5 });
      section.patch({ b: 6 });
    });
    expect(section.get()).toEqual({ a: 5, b: 6, c: 5 });
    expect(source.get()).toEqual({ a: 5, b: 6, c: 5 });
  });
});

it("delivers a change made by a subscriber while others are being notified", async () => {
  const conductor = createConductor({
    sections: [
      defineSection({ key: "a", source: createAtomAdapter(0) }),
      defineSection({ key: "b", source: createAtomAdapter(0) })
    ]
  });
  const seen: number[] = [];
  conductor.subscribe("a", () => seen.push(conductor.getSectionValue("a")));
  conductor.subscribe("b", () => conductor.getSection("a").set(2));
  conductor.transaction(() => {
    conductor.getSection("a").set(1);
    conductor.getSection("b").set(1);
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(seen).toEqual([1, 2]);
});

it("orchestrated adapter keeps a write to a source that does not notify", () => {
  let stored = "old";
  const adapter = createOrchestratedAdapter<string>({
    instruments: [
      {
        id: "url",
        source: {
          kind: "url",
          get: () => stored,
          set: (next) => {
            stored = next;
          },
          subscribe: () => () => undefined
        }
      }
    ],
    writeTo: "url"
  });
  let notified = 0;
  adapter.subscribe(() => (notified += 1));
  adapter.set("new");
  expect(adapter.get()).toBe("new");
  expect(notified).toBe(1);
});

it("URL adapter reports pushState and replaceState by other code", async () => {
  // jsdom has no Navigation API; this stands in for its one event we use.
  const navigation = new EventTarget();
  Object.defineProperty(window, "navigation", { value: navigation, configurable: true });
  const push = (url: string) => {
    window.history.pushState({}, "", url);
    navigation.dispatchEvent(new Event("currententrychange"));
  };
  try {
    const conductor = createConductor({
      sections: [
        defineSection({
          key: "filters",
          source: createUrlParamsAdapter({
            parse: (params) => ({ tags: params.getAll("tag") }),
            serialize: (value) => new URLSearchParams(value.tags.map((tag) => ["tag", tag]))
          })
        })
      ],
      scheduler: "sync"
    });
    let notified = 0;
    conductor.subscribe("filters", () => (notified += 1));

    push("/?tag=red");
    await Promise.resolve();
    expect(conductor.getSectionValue("filters")).toEqual({ tags: ["red"] });
    push("/other?tag=red");
    await Promise.resolve();
    expect(notified).toBe(1);

    conductor.destroy();
  } finally {
    Reflect.deleteProperty(window, "navigation");
    window.history.replaceState({}, "", "/");
  }
});

it("query adapter follows the cache and keeps the last data when the entry is collected", () => {
  let entry: { data: unknown } | undefined = { data: { stock: 1 } };
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((cb) => cb());
  const queryClient = {
    getQueryData: () => entry?.data,
    getQueryState: () => entry,
    setQueryData: (_key: unknown, data: unknown) => {
      entry = { data };
      emit();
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
  const conductor = createConductor({
    sections: [
      defineSection({ key: "stock", source: createQueryAdapter({ queryClient, queryKey: ["stock"] }) })
    ],
    scheduler: "sync"
  });

  queryClient.setQueryData(["stock"], { stock: 2 });
  expect(conductor.getSectionValue("stock")).toEqual({ stock: 2 });

  entry = undefined;
  emit();
  expect(conductor.getSectionValue("stock")).toEqual({ stock: 2 });

  entry = { data: undefined };
  emit();
  expect(conductor.getSectionValue("stock")).toBeUndefined();
});
