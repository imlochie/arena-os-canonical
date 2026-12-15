---
name: Waveyard restore route acceptance
description: Prove library restore remains usable when boot-time upload cleanup fails.
---

Restore availability should be tested through the mounted API over HTTP, not only by calling the route handler or checking health. Use a disposable database and object-storage directory, inject the cleanup failure against a test-owned path, submit a valid backup, and verify the persisted library entry through the API.

**Why:** Health proves the listener is reachable, but does not prove the route can finish a real restore after startup housekeeping fails.

**How to apply:** For route-level restore acceptance, keep the injected cleanup path inside the test fixture root and verify unrelated fixture data remains unchanged.
