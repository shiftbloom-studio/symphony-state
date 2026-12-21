---
"@shiftbloom-studio/symphony-state": patch
---

Fix updates that never reached the UI.

- A change made directly in a connected store (atom, Zustand, Redux, TanStack Query, external store) now updates its section, derived sections, effects and persistence. Before, only writes through the conductor did.
- Several patches to one section in a single transaction are combined. Before, only the last one was applied.
- A change made by a subscriber while others are being notified is no longer dropped.
- `createUrlParamsAdapter` notices `pushState` and `replaceState` by routers in browsers with the Navigation API. In other browsers, pass `subscribe`.
- `createOrchestratedAdapter` keeps a write when the `writeTo` source does not report its own changes.

The conductor now subscribes to its sources. Call `conductor.destroy()` when you drop a conductor whose stores live on.
