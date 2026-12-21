<p align="center">
  <img src="./docs/assets/symphony-state-banner.svg" alt="Symphony State - Every state source, in concert." width="1200" />
</p>

<h1 align="center">Symphony State</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/@shiftbloom-studio/symphony-state"><img alt="npm" src="https://img.shields.io/npm/v/@shiftbloom-studio/symphony-state?color=ff2e52&labelColor=1a1216" /></a>
  <a href="https://github.com/shiftbloom-studio/symphony-state/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/shiftbloom-studio/symphony-state/ci.yml?color=ff2e52&labelColor=1a1216" /></a>
  <a href="./LICENSE"><img alt="MIT license" src="https://img.shields.io/npm/l/@shiftbloom-studio/symphony-state?color=ff2e52&labelColor=1a1216" /></a>
</p>

<p align="center"><strong>Every state source, in concert.</strong></p>

<p align="center"><a href="https://state.shiftbloom.studio">Live demo and docs</a></p>

Symphony State is a lightweight orchestration layer for server caches, UI state, URL params, and browser persistence. It keeps your existing stores independent, then composes their updates into predictable flows with atomic transactions, derived sections, and observable reconciliation.

---

## Why Symphony State?

Modern apps blend server state (SWR/TanStack Query), local UI state, URL params, and client caches. Those sources drift, and race conditions appear.

Symphony State focuses on **coordination**:

- **Orchestration, not ownership**: keep each state source independent.
- **Deterministic updates**: staged commits resolve dependencies in a single wave.
- **Smart reconciliation**: establish precedence between server, cache, and optimistic UI.
- **Observability**: inspect which source is driving your UI at any time.
- **Performance**: local updates notify only subscribers for touched sections.

---

## Install

```bash
npm install @shiftbloom-studio/symphony-state
```

Requires Node.js 24 or newer (CI runs 24 and 26) and React 18 or newer for the `/react` and
`/devtools` entry points. `zustand`, `redux` and `@tanstack/query-core` are optional peer
dependencies, needed only for the matching adapters.

---

## Quickstart (AtomAdapter + React)

```tsx
import {
  createConductor,
  defineSection,
  createAtomAdapter
} from "@shiftbloom-studio/symphony-state";
import { SymphonyProvider, useSection } from "@shiftbloom-studio/symphony-state/react";

const auth = defineSection({
  key: "auth",
  source: createAtomAdapter({ userId: null as string | null })
});

const conductor = createConductor({ sections: [auth] });

function AuthPanel() {
  const authSection = useSection<{ userId: string | null }>("auth");
  return (
    <button onClick={() => authSection.set({ userId: "42" })}>
      {authSection.value.userId ?? "Login"}
    </button>
  );
}

export function App() {
  return (
    <SymphonyProvider conductor={conductor}>
      <AuthPanel />
    </SymphonyProvider>
  );
}
```

---

## The Conductor Pattern (multi-source orchestration)

The **Conductor** stitches independent sources together. Use the orchestrated adapter to define a "symphony" of sources that resolves into a single view.

```ts
import {
  createOrchestratedAdapter,
  defineSection,
  createAtomAdapter,
  createExternalStoreAdapter
} from "@shiftbloom-studio/symphony-state";

const serverCache = createExternalStoreAdapter(serverCacheStore);
const localDraft = createAtomAdapter({ title: "", body: "" });

const postSection = defineSection({
  key: "post",
  source: createOrchestratedAdapter({
    instruments: [
      { id: "server", source: serverCache, priority: 1, role: "server", staleAfterMs: 30_000 },
      { id: "draft", source: localDraft, priority: 2, role: "optimistic" }
    ],
    writeTo: "draft",
    optimistic: true
  })
});
```

**Precedence** is decided by `priority` and `updatedAt`, with staleness protection. By default, the highest priority, freshest instrument wins. You can override reconciliation with a custom `reconcile` function.

**With `optimistic: true`**, a write is shown right away, whatever the priorities say. It holds until a source changes, for example when the server answers; from then on precedence decides again. An answer that leaves the source's value unchanged does not end it, so roll back a rejected write by setting the old value. In the example above, a written `draft` outranks the server. Give the server the higher priority, or the draft a `staleAfterMs`, if the server's answer should win.

---

## Smart Reconciliation

When the server says **X** but the client says **Y**, Symphony State provides reconciliation hooks:

- **Optimistic updates**: immediately update UI, then reconcile once server responds.
- **Eventual consistency**: keep local drafts until authoritative data catches up.
- **Custom policies**: write your own resolver to merge, prefer, or weight sources.

```ts
import type { ReconcileContext } from "@shiftbloom-studio/symphony-state";

const reconcile = <T extends { version: number }>(ctx: ReconcileContext<T>) => {
  const entries = Object.entries(ctx.values).map(([id, value]) => ({ id, value }));
  const winner = entries.sort((a, b) => b.value.version - a.value.version)[0];
  return {
    value: winner.value,
    sourceId: winner.id,
    updatedAt: ctx.meta[winner.id].updatedAt
  };
};
```

> **Note**: This example assumes all values have a `version` property. In production code, add runtime checks or type guards to ensure type safety.

---

## Derived Sections

```ts
import { defineDerivedSection } from "@shiftbloom-studio/symphony-state";

const pricing = defineDerivedSection({
  key: "pricing",
  inputs: ["cart", "auth"],
  compute: (cart, auth) => ({
    total: cart.items.length * (auth.isPremium ? 0.8 : 1)
  })
});
```

Derived sections are read-only and recompute only when their inputs change.

---

## Transactions

```ts
conductor.transaction(() => {
  conductor.getSection("auth").set({ userId: "42" });
  conductor.getSection("cart").patch({ ownerId: "42" });
}, "login");
```

All updates are staged, resolved in dependency order, and committed atomically.

---

## Persistence

```ts
import { createStorageSink } from "@shiftbloom-studio/symphony-state";

const auth = defineSection({
  key: "auth",
  source: createAtomAdapter({ userId: null }),
  persist: createStorageSink({
    key: "symphony-auth",
    throttleMs: 200
  })
});
```

---

## DevTools & Observability

Use the built-in devtools panel or access orchestration snapshots programmatically. For a short setup guide covering transaction names and conditional rendering, see the [DevTools recipe](docs/recipe-devtools.md).

```tsx
import { SymphonyDevTools } from "@shiftbloom-studio/symphony-state/devtools";

<SymphonyDevTools maxTransactions={10} />;
```

```ts
// Keep a reference to your orchestrated adapter when wiring the section:
const postAdapter = createOrchestratedAdapter({
  instruments: [
    { id: "server", source: serverCache, priority: 1, role: "server" },
    { id: "draft", source: localDraft, priority: 2, role: "optimistic" }
  ]
});

const posts = defineSection({
  key: "posts",
  source: postAdapter
});

// Later, inspect the current orchestration snapshot:
const snapshot = postAdapter.getSnapshot();
```

`getSnapshot()` reports the active **driver** plus all instrument values, priorities, and staleness flags so you can see which source is in control.

---

## Next.js integration

### App Router

```tsx
// app/layout.tsx
"use client";
import { SymphonyProvider } from "@shiftbloom-studio/symphony-state/react";
import { conductor } from "./symphony";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SymphonyProvider conductor={conductor}>{children}</SymphonyProvider>
      </body>
    </html>
  );
}
```

### Pages Router

```tsx
// pages/_app.tsx
import { SymphonyProvider } from "@shiftbloom-studio/symphony-state/react";
import { conductor } from "../symphony";

export default function App({ Component, pageProps }) {
  return (
    <SymphonyProvider conductor={conductor}>
      <Component {...pageProps} />
    </SymphonyProvider>
  );
}
```

### Hydration helper

```tsx
import { SymphonyScript } from "@shiftbloom-studio/symphony-state/react";

<SymphonyScript state={{ auth: { userId: "42" } }} />;
```

---

## API Reference

| API                                 | Description                                    |
| ----------------------------------- | ---------------------------------------------- |
| `createConductor(config)`           | Create a conductor instance.                   |
| `defineSection(def)`                | Define a section backed by a source adapter.   |
| `defineDerivedSection(def)`         | Define a derived, read-only section.           |
| `createOrchestratedAdapter(config)` | Orchestrate multiple sources with precedence.  |
| `createAtomAdapter(initial)`        | Built-in minimal store.                        |
| `createExternalStoreAdapter(store)` | Wrap an external get/set/subscribe store.      |
| `createUrlParamsAdapter(options)`   | Sync with URL search params.                   |
| `createStorageSink(options)`        | Persist section values to storage.             |
| `createZustandAdapter(store)`       | Wrap a Zustand store (`/adapters/zustand`).    |
| `createReduxAdapter(store, options)` | Wrap a slice of a Redux store (`/adapters/redux`). |
| `createQueryAdapter(options)`       | Wrap a TanStack Query cache entry (`/adapters/query`). |
| `SymphonyProvider`                  | React context provider.                        |
| `useSection(key)`                   | React hook for section read/write.             |
| `useSelector(key, selector)`        | Selector hook with equality.                   |
| `createSymphony(config)`            | Typed helper that wires a conductor and hooks (`/react`). |
| `SymphonyDevTools`                  | Optional devtools panel.                       |

---

## Design Principles

- **Orchestration, not monolith**: state sources remain independent.
- **Deterministic propagation**: dependency-ordered commit waves.
- **Composable adapters**: plug in external stores without boilerplate.
- **SSR-safe**: no unguarded `window` usage in core.

---

## License

[MIT](./LICENSE). Versions up to 0.1.2 were released under Apache-2.0 and stay available under that license.
