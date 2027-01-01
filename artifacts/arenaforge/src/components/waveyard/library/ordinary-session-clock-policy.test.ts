import assert from "node:assert/strict";
import test from "node:test";
import { ordinarySessionClockPolicy } from "./ordinary-session-clock-policy";

const ordinary = {
  webKitOriginalClock: false, verifiedOriginalClock: false, preview: false, savedBlend: false,
  rate: 1, keyShiftSemitones: 0, active: true, staging: false, performanceDisabled: false, parked: false,
};
test("non-WebKit ordinary session retains default native playback but may recover a verified fault", () => {
  assert.deepEqual(ordinarySessionClockPolicy(ordinary), {
    canUseOriginalClock: false, preferOriginalClock: false, allowAutomaticFaultRecovery: true,
  });
  assert.equal(ordinarySessionClockPolicy({...ordinary, verifiedOriginalClock:true}).preferOriginalClock, false);
});
test("WebKit original clock preference remains explicitly optional", () => {
  assert.deepEqual(ordinarySessionClockPolicy({...ordinary, webKitOriginalClock:true}), {
    canUseOriginalClock:true, preferOriginalClock:false, allowAutomaticFaultRecovery:true,
  });
  assert.equal(ordinarySessionClockPolicy({...ordinary, webKitOriginalClock:true, verifiedOriginalClock:true}).preferOriginalClock, true);
});
test("preview, saved blend and transformed playback cannot enter either original-clock route", () => {
  for (const change of [{preview:true},{savedBlend:true},{rate:0.95},{rate:1.08},{rate:NaN},{keyShiftSemitones:1},{keyShiftSemitones:-3}]) {
    for (const webKitOriginalClock of [false,true]) {
      assert.deepEqual(ordinarySessionClockPolicy({...ordinary,webKitOriginalClock,verifiedOriginalClock:true,...change}), {
        canUseOriginalClock:false,preferOriginalClock:false,allowAutomaticFaultRecovery:false,
      });
    }
  }
});
test("inactive, staged, performance-disabled and parked decks cannot auto-recover", () => {
  for (const change of [{active:false},{staging:true},{performanceDisabled:true},{parked:true}]) {
    for (const webKitOriginalClock of [false,true]) {
      assert.equal(ordinarySessionClockPolicy({...ordinary,webKitOriginalClock,...change}).allowAutomaticFaultRecovery,false);
    }
  }
});
