import assert from "node:assert/strict";
import test from "node:test";
import {readNodeTestSummary,nodeTestRunAccepted,nodeNamedTestPassed} from "./waveyard-node-test-summary";
function output(prefix:string,pass=3,fail=0,skipped=0){
 return ["tests 3","suites 0",`pass ${pass}`,`fail ${fail}`,"cancelled 0",`skipped ${skipped}`,"todo 0","duration_ms 30"].map(x=>`${prefix} ${x}`).join("\n");
}
test("both TAP from hosted CI and local spec require complete pass counts",()=>{
 for (const prefix of ["#","ℹ"]){
  const summary=readNodeTestSummary(output(prefix));assert(summary);assert(nodeTestRunAccepted(summary,0,3));
  assert(!nodeTestRunAccepted(summary,1,3));assert(!nodeTestRunAccepted(summary,0,4));
  assert(!nodeTestRunAccepted(readNodeTestSummary(output(prefix,2,1)),0,3));
  assert(!nodeTestRunAccepted(readNodeTestSummary(output(prefix,2,0,1)),0,3));
 }
});
test("truncated, duplicate and absent test summaries cannot claim acceptance",()=>{
 assert.equal(readNodeTestSummary("# tests 3\n# pass 3\n# fail 0"),null);
 assert.equal(readNodeTestSummary(output("#")+"\n"+output("ℹ")),null);
 assert(!nodeTestRunAccepted(readNodeTestSummary("test finished"),0,3));
});

test("a name-filtered production worker must actually pass its selected case",()=>{
 const name="the pinned four-model recipe completes through the production worker on retry";
 assert(nodeNamedTestPassed(`ok 2 - ${name}\n# pass 1`,name));
 assert(nodeNamedTestPassed(`✔ ${name} (219.1ms)`,name));
 assert(!nodeNamedTestPassed(`ok 2 - ${name} # SKIP unavailable`,name));
 assert(!nodeNamedTestPassed(`not ok 2 - ${name}`,name));
 assert(!nodeNamedTestPassed(`﹣ ${name} # test name does not match`,name));
});
