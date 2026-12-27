import test from "node:test";
import assert from "node:assert/strict";
import {measureDraftLocalClockSupport} from "./draft-local-clock-support";
const grid=Array.from({length:43},(_,i)=>i*500),startMs=500,endMs=20500;
const attacks=grid.slice(1,41).map((t,i)=>({timestampMs:t+20+(i%3-1)*4,strength:.9,confidence:.95}));
const input={grid,attacks,startMs,endMs};
test("local phase trained on alternating quarters is confirmed by held-out attacks",()=>{
 const r=measureDraftLocalClockSupport(input);assert(r?.verified);assert(Math.abs(r.phaseOffsetMs-20)<=5);assert(r.quarters.every(q=>q.support>.9&&q.covered>=9));
});
test("held-out phase movement or competing offbeats refuse",()=>{
 const drift=attacks.map((a,i)=>({...a,timestampMs:a.timestampMs+((i>=10&&i<20)||(i>=30)?95:0)}));
 assert.equal(measureDraftLocalClockSupport({...input,attacks:drift})?.verified,false);
 const off=attacks.flatMap(a=>[a,{...a,timestampMs:a.timestampMs+250}]);
 assert.equal(measureDraftLocalClockSupport({...input,attacks:off})?.verified,false);
});
test("missing observations and malformed geometry cannot establish support",()=>{
 assert.equal(measureDraftLocalClockSupport({...input,attacks:attacks.slice(0,15)})?.verified,false);
 assert.equal(measureDraftLocalClockSupport({...input,grid:[...grid,100]}),null);
 assert.equal(measureDraftLocalClockSupport({...input,endMs:4000}),null);
});
test("variable measured groove compares real adjacent midpoints, not a fabricated constant grid",()=>{
 const variable=[0];for(let i=0;i<42;i++)variable.push(variable.at(-1)!+[380,500,620][i%3]!);
 const startMs=variable[1]!,endMs=variable[40]!+100;
 const hits=variable.slice(1,41).map(t=>({timestampMs:t+15,strength:.9,confidence:.95}));
 assert(measureDraftLocalClockSupport({grid:variable,attacks:hits,startMs,endMs})?.verified);
 const competing=hits.concat(variable.slice(1,40).map((t,i)=>({timestampMs:(t+variable[i+2]!)/2+15,strength:.9,confidence:.95})));
 assert.equal(measureDraftLocalClockSupport({grid:variable,attacks:competing,startMs,endMs})?.verified,false);
 const missing=variable.filter((_,i)=>i!==15);
 assert.equal(measureDraftLocalClockSupport({grid:missing,attacks:hits,startMs,endMs}),null);
});