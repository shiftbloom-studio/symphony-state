# Changelog

## 0.3.0

### Minor Changes

- 7bcdb70: `createOrchestratedAdapter` with `optimistic: true` reconciles when a source changes, as documented.

  - **Before:** the optimistic value won forever. After a server answer the UI kept showing the last written value, or the first source's initial value if nothing had been written.
  - **Now:** a written value shows at once and holds until a source changes. After a server answer the usual precedence decides: the highest priority source that is not stale wins. That is the server if it has the top priority, or your draft if the draft ranks higher. Until the first write, the optimistic value follows the first source.

  A notification that leaves a source's value unchanged does not end an optimistic update. To roll back a rejected write, set the old value.

  If you relied on the written value staying on top, write it to a source with a higher priority than the server through `writeTo`. Custom `reconcile` functions still receive the optimistic value, marked `stale` once a source has changed.

### Patch Changes

- 3e41183: `SymphonyDevTools` no longer crashes with "Maximum update depth exceeded" when it mounts.
- 9de3b6e: `SymphonyDevTools` finds the `SymphonyProvider` from `/react`. The published files each had their own copy of the React context, so the panel always stopped with "SymphonyProvider is missing in the React tree".
- 1e2cd1b: Fix updates that never reached the UI.

  - A change made directly in a connected store (atom, Zustand, Redux, TanStack Query, external store) now updates its section, derived sections, effects and persistence. Before, only writes through the conductor did.
  - Several patches to one section in a single transaction are combined. Before, only the last one was applied.
  - A change made by a subscriber while others are being notified is no longer dropped.
  - `createUrlParamsAdapter` notices `pushState` and `replaceState` by routers in browsers with the Navigation API. In other browsers, pass `subscribe`.
  - `createOrchestratedAdapter` keeps a write when the `writeTo` source does not report its own changes.

  The conductor now subscribes to its sources. Call `conductor.destroy()` when you drop a conductor whose stores live on.

- Fix starting from saved values and data freshness.

  - A `persist` section over a Zustand store keeps the store's actions after a reload. Before, the saved JSON replaced the whole state and the actions were gone. The same holds for `bootstrap` values and `set`.
  - Persisting `undefined` removes the stored entry. Before, it was stored as the text "undefined" and the next start failed; entries like that are now ignored.
  - `createQueryAdapter` only reports new data for its own query. Before, any event in the query cache made its value count as fresh, so `staleAfterMs` never took effect while other queries were active.

## 0.2.1

### Patch Changes

- e4d0e93: Relicensed under the MIT License (was AGPL-3.0-or-later).

## 0.2.0

### Minor Changes

- f144f22: Relicense under AGPL-3.0-or-later. Versions up to 0.1.2 stay available under Apache-2.0.

## 0.1.2

### Patch Changes

- Change the package license from MIT to Apache-2.0.

## 0.1.1

### Patch Changes

- Refresh the package and demo toolchain, switch release automation to trusted publishing with provenance, and harden the demo's local package linking for cross-platform builds.

This project uses [Changesets](https://github.com/changesets/changesets).
