import test from "node:test";
import assert from "node:assert/strict";
import { rankDeliveryPauses } from "./delivery-fit";
import type { MashupSegment } from "./mashup";
const segment:MashupSegment={mashupStartMs:0,mashupEndMs:94000,vocalsFromMs:0,vocalsToMs:100000,crossfadeMs:20,rationale:"test"};
const windows=Array.from({length:10},(_,i)=>({startMs:i*9400,endMs:(i+1)*9400,voiceAttacks:i===4||i===5?40:25,bedAttacks:i===4||i===5?44:10,originalBedAttacks:5}));
function levels(){const a=Array.from({length:4000},(_,i)=>i%4===0?-42:-20);for(const start of [20000,50000,70000])for(let i=start/25;i<(start+275)/25;i++)a[i]=-52;return a;}
test("only a compressed measured quiet gap inside dense excess delivery gets an extension",()=>{const result=rankDeliveryPauses({levelsDb:levels(),windows,segment,leadDurationMs:100000,mapSourceMs:ms=>ms*.94});assert.ok(result.length>=1);assert.ok(result[0]!.cutMs>=50000&&result[0]!.cutMs<=50275);assert.ok(result[0]!.extraMs>10&&result[0]!.extraMs<=70);assert.ok(result[0]!.relativeLevelDb<=-24);});
test("native-length rest, absent density contrast, no room, and sustained voicing abstain",()=>{const base={levelsDb:levels(),windows,segment,leadDurationMs:100000,mapSourceMs:(ms:number)=>ms*.94};assert.deepEqual(rankDeliveryPauses({...base,mapSourceMs:ms=>ms}),[]);assert.deepEqual(rankDeliveryPauses({...base,windows:windows.map(w=>({...w,originalBedAttacks:w.bedAttacks}))}),[]);assert.deepEqual(rankDeliveryPauses({...base,leadDurationMs:94000}),[]);assert.deepEqual(rankDeliveryPauses({...base,levelsDb:Array(4000).fill(-20)}),[]);});
