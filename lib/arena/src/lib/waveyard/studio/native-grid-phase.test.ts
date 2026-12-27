import {test} from "node:test";
import assert from "node:assert/strict";
import {measureSelectedRoleGridPhase} from "./native-grid-phase";
const grid=Array.from({length:240},(_,i)=>i*500);
const attacks=Array.from({length:237},(_,i)=>({timestampMs:500+i*500+(i%2)*250+10+4*Math.sin(i),strength:.8,confidence:.8}));
test("selected accents follow source grid on held-out second half",()=>{
 const r=measureSelectedRoleGridPhase({grid,attacks,durationMs:120000});assert(r?.supported);assert.equal(r.offsetMs,0); // 10ms pickup within tolerance; no unneeded shift
});
test("reject a second-half phase reversal and uniformly scattered accents",()=>{
 const changed=attacks.map(a=>a.timestampMs>60000?{...a,timestampMs:a.timestampMs+125}:a);
 assert.equal(measureSelectedRoleGridPhase({grid,attacks:changed,durationMs:120000})?.supported,false);
 const scattered=attacks.map((a,i)=>({...a,timestampMs:a.timestampMs+(i%7)*37}));
 assert.equal(measureSelectedRoleGridPhase({grid,attacks:scattered,durationMs:120000})?.supported,false);
});
