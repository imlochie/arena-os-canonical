import test from 'node:test';
import assert from 'node:assert/strict';
import {SESSION_CONTROLS_CASES,LIVE_STEM_TIMING_CASES,runBrowserAcceptanceMatrix} from './waveyard-browser-acceptance-matrix.mjs';
const expectedSession=[
 ["firefox",null],["webkit",null],["webkit","--inject-recovery-peer-clock-jump"],
 ["webkit","--inject-startup-drift"],["webkit","--inject-preflight-drift"],["webkit","--poisoned-six-role"],
 ["webkit","--inject-stale-bank-clock"],["webkit","--inject-persistent-stale-bank-clock"],["webkit","--inject-ambiguous-bank-clock"],
 ["webkit","--inject-no-authority-staircase"],["webkit","--inject-intermittent-spread"],["webkit","--transition-clock-only"],
 ["webkit","--exact-initial-bank"],["webkit","--exact-initial-six"],["chromium","--discovery-bank-only"],
 ["webkit","--protected-vocal-timing-only"],["webkit","--paused-next-cue-only"]
];
const expectedTiming=[["chromium",null],["webkit",null],["firefox",null]];
const ok={status:0,stdout:"pass",stderr:""};
function run(cases,results,{requireBrowserEngines=true,optionalSkipExit=3}={}){
 const calls=[],starts=[],finished=[];
 const summary=runBrowserAcceptanceMatrix({cases,requireBrowserEngines,optionalSkipExit,
  onCaseStart:c=>starts.push([c.engine,c.control]),onCaseResult:(c,r)=>finished.push({c,r}),
  spawnCase:({engine,control})=>{const i=calls.length;calls.push([engine,control]);const x=results[i]??ok;if(x instanceof Error)throw x;return x;}
 });
 assert.deepEqual(calls,cases);assert.deepEqual(starts,cases);assert.equal(finished.length,cases.length);
 assert.deepEqual(finished.map(x=>[x.c.engine,x.c.control]),cases);
 return {summary,finished};
}
test("original exact declared case inventory/order preserved with explicit protection and paused Next cases",()=>{
 assert.deepEqual(SESSION_CONTROLS_CASES,expectedSession);
 assert.deepEqual(LIVE_STEM_TIMING_CASES,expectedTiming);
});
test("ordinary WebKit early failure retains its original status and still runs exact bank/six, discovery, vocal protection and paused Next",()=>{
 const {summary,finished}=run(SESSION_CONTROLS_CASES,[ok,{status:17,stdout:"native guard",stderr:"phase failure"}]);
 assert.equal(summary.outcome,"failed");assert.equal(summary.exitCode,17);assert.equal(summary.failed,1);assert.equal(summary.passed,16);
 assert.deepEqual(summary.cases.slice(-5).map(r=>[r.engine,r.control,r.outcome]),[
  ["webkit","--exact-initial-bank","passed"],["webkit","--exact-initial-six","passed"],["chromium","--discovery-bank-only","passed"],["webkit","--protected-vocal-timing-only","passed"],["webkit","--paused-next-cue-only","passed"]]);
 assert.equal(finished[1].r.stderr,"phase failure");
});
test("WebKit timing failure never hides later Firefox timing",()=>{
 const {summary}=run(LIVE_STEM_TIMING_CASES,[ok,{status:1},ok],{optionalSkipExit:0});
 assert.equal(summary.exitCode,1);assert.equal(summary.outcome,"failed");
 assert.equal(summary.cases[2].engine,"firefox");assert.equal(summary.cases[2].outcome,"passed");
});
test("optional missing engine preserves distinct session exit3 and live partial0 but never all-pass",()=>{
 const session=run(SESSION_CONTROLS_CASES,[{status:3}],{requireBrowserEngines:false}).summary;
 assert.equal(session.exitCode,3);assert.equal(session.outcome,"partial");assert.equal(session.skipped,1);assert.equal(session.passed,16);
 const timing=run(LIVE_STEM_TIMING_CASES,[ok,{status:3}],{requireBrowserEngines:false,optionalSkipExit:0}).summary;
 assert.equal(timing.exitCode,0);assert.equal(timing.outcome,"partial");assert.equal(timing.skipped,1);assert.equal(timing.passed,2);
});
test("required missing engine or a later fail amid optional skips retains nonzero",()=>{
 const requiredMissingOnly=run(SESSION_CONTROLS_CASES,[{status:3}]).summary;
 assert.equal(requiredMissingOnly.exitCode,3);assert.equal(requiredMissingOnly.failed,1);assert.equal(requiredMissingOnly.passed,16);
 const required=run(SESSION_CONTROLS_CASES,[{status:3},ok,{status:6}]).summary;
 assert.equal(required.exitCode,3);assert.equal(required.skipped,0);assert.equal(required.failed,2);
 const mixed=run(LIVE_STEM_TIMING_CASES,[{status:3},{status:8},ok],{requireBrowserEngines:false,optionalSkipExit:0}).summary;
 assert.equal(mixed.outcome,"failed");assert.equal(mixed.exitCode,8);assert.equal(mixed.skipped,1);
});
test("spawn error/signal/throw retain failure status and still run remaining cases",()=>{
 const {summary}=run(SESSION_CONTROLS_CASES,[
  {status:null,error:new Error("spawn ENOENT")},{status:null,signal:"SIGTERM"},new Error("spawn throws"),
  {status:0,error:new Error("")},{status:3,error:new Error("missing with error")},
  {status:0,signal:"SIGTERM"},{status:256},ok],{requireBrowserEngines:false});
 assert.equal(summary.exitCode,1);assert.equal(summary.failed,7);assert.equal(summary.passed,10);assert.equal(summary.skipped,0);
 assert.equal(summary.cases[0].error,"spawn ENOENT");assert.equal(summary.cases[1].signal,"SIGTERM");
 assert.equal(summary.cases[2].error,"spawn throws");assert.equal(summary.cases[4].exitCode,3);
 assert.equal(summary.cases.at(-1).outcome,"passed");
});
test("all case success is only full pass and exit0",()=>{
 for(const cases of [SESSION_CONTROLS_CASES,LIVE_STEM_TIMING_CASES]){
  const {summary}=run(cases,[]);
  assert.equal(summary.outcome,"passed");assert.equal(summary.exitCode,0);
  assert.equal(summary.passed,cases.length);assert.equal(summary.skipped,0);assert.equal(summary.failed,0);
 }
});
