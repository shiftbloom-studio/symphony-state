---
"@shiftbloom-studio/symphony-state": patch
---

`SymphonyDevTools` finds the `SymphonyProvider` from `/react`. The published files each had their own copy of the React context, so the panel always stopped with "SymphonyProvider is missing in the React tree".
