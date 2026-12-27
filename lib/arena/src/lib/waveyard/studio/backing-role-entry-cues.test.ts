import test from "node:test";
import assert from "node:assert/strict";
import {findBackingRoleEntryCues} from "./backing-role-entry-cues";
const row=(i:number,b:number,o:number,d=-23)=>({startMs:i*1000,endMs:(i+1)*1000,drumsDb:d,bassDb:b,otherDb:o});
test("joint sustained bass and Other entrance is an opening, not a forced lyric destination",()=>{
 const r=findBackingRoleEntryCues([row(0,-55,-55),row(1,-52,-54),row(2,-22,-23),row(3,-20,-21)]);
 assert.equal(r.length,1);assert.equal(r[0]?.atMs,2000);assert.equal(r[0]?.drumsAlreadyActive,true);
});
test("drum-only entrance or a transient spike cannot create a backing-expansion cue",()=>{
 assert.deepEqual(findBackingRoleEntryCues([row(0,-30,-28,-60),row(1,-30,-28,-60),row(2,-30,-28),row(3,-30,-28)]),[]);
 assert.deepEqual(findBackingRoleEntryCues([row(0,-55,-55),row(1,-55,-55),row(2,-20,-20),row(3,-55,-55)]),[]);
});
