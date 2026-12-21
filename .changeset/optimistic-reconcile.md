---
"@shiftbloom-studio/symphony-state": minor
---

`createOrchestratedAdapter` with `optimistic: true` reconciles when a source changes, as documented.

- **Before:** the optimistic value won forever. After a server answer the UI kept showing the last written value, or the first source's initial value if nothing had been written.
- **Now:** a written value shows at once and holds until a source changes. After a server answer the usual precedence decides: the highest priority source that is not stale wins. That is the server if it has the top priority, or your draft if the draft ranks higher. Until the first write, the optimistic value follows the first source.

A notification that leaves a source's value unchanged does not end an optimistic update. To roll back a rejected write, set the old value.

If you relied on the written value staying on top, write it to a source with a higher priority than the server through `writeTo`. Custom `reconcile` functions still receive the optimistic value, marked `stale` once a source has changed.
