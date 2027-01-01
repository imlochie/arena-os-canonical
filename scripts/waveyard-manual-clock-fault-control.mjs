import assert from "node:assert/strict";

// These controls specifically exercise the explicit recovery action when the
// source detail has canonical identities but no advertised local-range
// capability. The actual range endpoint must independently verify the source
// when the listener asks to retry. Advertised-capability automatic controls
// remain separate and must not inherit this fixture.
const MANUAL_CONTROLS = new Set([
  "--poisoned-six-role",
  "--inject-persistent-stale-bank-clock",
  "--inject-ambiguous-bank-clock",
  "--inject-no-authority-staircase",
  "--inject-intermittent-spread",
]);
export const manualClockFaultControl = args => args.includes("--session-controls-only")
  && args.some(flag => MANUAL_CONTROLS.has(flag));

export function manualClockRecoveryAuthorization(required, trace) {
  let explicit = false;
  return {
    beginExplicitRetry() {
      if (!required) return;
      assert.equal(explicit, false, "one initial explicit recovery action");
      assert.equal(trace.filter(r => r.nativeExactRange).length, 0, "without advertised capability there must be zero automatic range opens");
      explicit = true;
    },
    requireExplicitRange() {
      if (required) assert.equal(explicit, true, "manual-only fixture must not open exact PCM ranges before explicit Play");
    },
    assertVerifiedRanges(ids) {
      if (!required) return;
      const rows = trace.filter(r => r.nativeExactRange);
      assert.equal(explicit, true);
      assert.deepEqual([...new Set(rows.map(r => r.id))].sort(), [...ids].sort());
      assert.ok(rows.length > ids.length && rows.every(r =>
        r.responseStatus === 206 && r.verifiedFixtureBinding?.id === r.id
        && r.verifiedFixtureReceipt === JSON.stringify(r.verifiedFixtureBinding)),
      "explicit retry must use independently verified bound ranges for every selected role");
    },
  };
}
