import assert from "node:assert/strict";
import test from "node:test";
import {manualClockFaultControl,manualClockRecoveryAuthorization} from "./waveyard-manual-clock-fault-control.mjs";

test("only original five manual fault controls omit local advertisement",()=>{
  for(const flag of ["--poisoned-six-role","--inject-persistent-stale-bank-clock","--inject-ambiguous-bank-clock","--inject-no-authority-staircase","--inject-intermittent-spread"])
    assert.equal(manualClockFaultControl(["--session-controls-only",flag]),true);
  for(const flag of ["--native-fault-recovery","--native-fault-six","--native-fault-refusal","--native-fault-cancel","--native-fault-unverified","--native-fault-donor","--native-local-lifecycle","--native-local-lifecycle-six","--paused-next-cue-only","--inject-stale-bank-clock","--inject-preflight-drift","--exact-initial-bank"])
    assert.equal(manualClockFaultControl(["--session-controls-only",flag]),false);
});
test("manual authorization refuses automatic range and permits deliberate retry only",()=>{
  const trace=[], gate=manualClockRecoveryAuthorization(true,trace);
  assert.throws(()=>gate.requireExplicitRange(),/before explicit Play/);
  gate.beginExplicitRetry();
  assert.doesNotThrow(()=>gate.requireExplicitRange());
  assert.throws(()=>gate.beginExplicitRetry(),/one initial/);
  assert.throws(()=>manualClockRecoveryAuthorization(true,[{nativeExactRange:true}]).beginExplicitRetry(),/zero automatic/);
});
test("manual verified route receipts require complete selected role identities and actual partial responses",()=>{
  const trace=[],gate=manualClockRecoveryAuthorization(true,trace);
  gate.beginExplicitRetry();
  const roles=["a-vocals","a-drums","a-bass","a-other"];
  const row=id=>({id,nativeExactRange:true,responseStatus:206,verifiedFixtureBinding:{id},verifiedFixtureReceipt:JSON.stringify({id})});
  trace.push(...roles.map(row),row(roles[0]));
  assert.doesNotThrow(()=>gate.assertVerifiedRanges(roles));
  trace[0].verifiedFixtureReceipt="mismatch";
  assert.throws(()=>gate.assertVerifiedRanges(roles),/independently verified/);
  trace[0]=row(roles[0]);trace.splice(1,1);
  assert.throws(()=>gate.assertVerifiedRanges(roles));
});
test("automatic controls do not inherit the manual authorization guard",()=>{
 const gate=manualClockRecoveryAuthorization(false,[]);
 assert.doesNotThrow(()=>{gate.requireExplicitRange();gate.beginExplicitRetry();gate.assertVerifiedRanges([]);});
});
