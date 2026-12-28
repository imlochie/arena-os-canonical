import assert from "node:assert/strict";
import test from "node:test";
import { resolveArrangementIntent } from "./arrangement-intent";
import type { CandidateAlignmentId } from "./CandidateAlignmentLab";
const partial={id:"phrase-aware" as const,title:"Ranked passage",available:true,plan:{durationMs:30000}};
const full={id:"full-length" as const,title:"Full Length",available:true,plan:{durationMs:180000}};
test("a failed complete-performance arrangement never silently selects a playable excerpt",()=>{
 const failure={...full,available:false,plan:null,unavailableReason:"unverified source timing"};
 const result=resolveArrangementIntent("full-length",[partial,failure]);
 assert.equal(result.selected,null);
 assert.match(result.reason!,/Full Length.*unverified source timing.*No other arrangement/);
});
test("a deliberate alternative selection works and changing back to unavailable full length clears it",()=>{
 const candidates=[partial,{...full,available:false,plan:null}];
 assert.equal(resolveArrangementIntent("phrase-aware",candidates).selected?.plan.durationMs,30000);
 assert.equal(resolveArrangementIntent("full-length",candidates).selected,null);
 assert.equal(resolveArrangementIntent("full-length",[partial,full]).selected?.plan.durationMs,180000);
});
test("every requested strategy must have its own single usable plan",()=>{
 for(const id of ["full-length","phrase-aware","continuous","paired-grid","downbeat"] as CandidateAlignmentId[]){
  const valid={id,title:id,available:true,plan:{durationMs:150000}};
  assert.equal(resolveArrangementIntent(id,[valid]).selected?.id,id);
  assert.equal(resolveArrangementIntent(id,[{...valid,plan:null}]).selected,null);
  assert.equal(resolveArrangementIntent(id,[valid,valid]).selected,null);
  assert.equal(resolveArrangementIntent(id,[]).selected,null);
 }
});
