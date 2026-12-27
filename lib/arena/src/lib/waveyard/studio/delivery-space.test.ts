import test from "node:test";
import assert from "node:assert/strict";
import { deliveryMelodicBank, planDeliverySpace, retainDeliverySpaceAfterPause, deliverySpaceGainAt, applyDeliverySpace, deliverySpaceVolumePoints, applyDeliverySpacePoints } from "./delivery-space";
const windows = Array.from({length: 8}, (_, i) => ({ startMs: i * 9400, endMs: (i + 1) * 9400,
  voiceAttacks: i === 4 ? 40 : i === 6 ? 0 : 30, bedAttacks: i === 4 || i === 6 ? 44 : 10, originalBedAttacks: 10 }));
test("dense voice plus excess target attacks creates bounded Instruments space", () => {
  const e = planDeliverySpace(windows); assert.ok(e);
  assert.equal(e.role, "other"); assert.equal(e.knots[4]!.gainDb, -3);
  assert.equal(e.knots[6]!.gainDb, 0); assert.equal(deliverySpaceGainAt(e, -1), 1);
  assert.equal(deliverySpaceGainAt(e, e.endMs), 1); assert.ok(Math.abs(deliverySpaceGainAt(e, e.knots[4]!.atMs) - 10 ** (-3 / 20)) < 1e-9);
});
test("busy native accompaniment and sparse delivery do not imply competition", () => {
  assert.equal(planDeliverySpace(windows.map(w => ({...w, originalBedAttacks: w.bedAttacks}))), null);
  assert.equal(planDeliverySpace(windows.map(w => ({...w, voiceAttacks: 2}))), null);
  assert.equal(planDeliverySpace(windows.map((w,i)=>i===4 ? {...w,startMs:0}:w)), null);
});
test("only Instruments gain changes; source, rhythm tracks, duration and stereo alignment survive", () => {
  const e = planDeliverySpace(windows)!; const audio = new Float32Array(8 * 9400 * 8 * 2).fill(.5);
  const other = applyDeliverySpace(audio, 8000, "other", e);
  assert.notEqual(other, audio); assert.equal(other.length, audio.length); assert.equal(other[0], .5);
  for (const role of ["bass", "drums", "vocals"]) assert.equal(applyDeliverySpace(audio,8000,role,e),audio);
  const i = e.knots[4]!.atMs * 8 * 2; assert.ok(Math.abs(other[i]! - .5 * 10 ** (-3 / 20)) < 1e-6);
  assert.equal(other[i],other[i+1]); assert.equal(audio[i],.5);
});


test("editable volume lane approximates dB space to under 0.002dB and preserves gain bounds",()=>{
 const e=planDeliverySpace(windows)!;const points=deliverySpaceVolumePoints(e)!;const studio=deliverySpaceVolumePoints(e,.8)!;
 assert.ok(points.length<1024);assert.equal(points[0]!.value,1);assert.equal(points.at(-1)!.value,1);
 assert.ok(points.every((p,i)=>Math.abs(p.value*.8-studio[i]!.value)<1e-9));
 const x=new Float32Array(8*9400*8*2).fill(.5),out=applyDeliverySpacePoints(x,8000,points);
 for(let ms=0;ms<e.endMs;ms+=137)assert.ok(Math.abs(20*Math.log10(out[ms*16]!/(.5*deliverySpaceGainAt(e,ms))))<.002);
});


test("a dense continuation retains space after a measured pause, without changing earlier gain",()=>{
 const data=Array.from({length:10},(_,i)=>({startMs:i*9400,endMs:(i+1)*9400,
   voiceAttacks:i===4?38:i===5?35:33,bedAttacks:i===4?36:i===5?43:10,originalBedAttacks:i===4?4:i===5?8:10}));
 const e=planDeliverySpace(data)!;
 assert.ok(e.knots[4]!.gainDb<e.knots[5]!.gainDb);
 const resume=4*9400+7000, fitted=retainDeliverySpaceAfterPause(e,data,resume);
 assert.notEqual(fitted,e);
 for (let t=0;t<=resume;t+=25) assert.ok(Math.abs(deliverySpaceGainAt(e,t)-deliverySpaceGainAt(fitted,t))<1e-9);
 assert.equal(fitted.knots.find(k=>k.atMs===e.knots[5]!.atMs)!.gainDb,e.knots[4]!.gainDb);
 assert.equal(fitted.knots.at(-1)!.gainDb,e.knots.at(-1)!.gainDb);
 assert.ok(fitted.knots.every(k=>k.gainDb>=-3&&k.gainDb<=0));
 assert.equal(retainDeliverySpaceAfterPause(e,data.map((w,i)=>i===5?{...w,voiceAttacks:2}:w),resume),e);
 assert.equal(retainDeliverySpaceAfterPause(e,data.map((w,i)=>i===5?{...w,originalBedAttacks:w.bedAttacks}:w),resume),e);
 assert.equal(retainDeliverySpaceAfterPause(e,data,0),e);
});


test("delivery analysis uses the actual complete melodic bank without merging editable roles",()=>{
 const stem=(stemType:string,value:number)=>({stemType,pcm:new Float32Array(8).fill(value)});
 const bass=stem("bass",.5),drums=stem("drums",.25),other=stem("other",.125),guitar=stem("guitar",.0625),piano=stem("piano",.03125);
 const standard=deliveryMelodicBank([other,drums,bass]);assert.ok(standard);
 assert.deepEqual(standard.roles,["other"]);assert.equal(standard.pcm,other.pcm);
 const deep=deliveryMelodicBank([piano,bass,drums,guitar,other]);assert.ok(deep);
 assert.deepEqual(deep.roles,["other","guitar","piano"]);assert.ok([...deep.pcm].every(v=>v===.21875));
 assert.ok([...other.pcm].every(v=>v===.125));assert.ok([...bass.pcm].every(v=>v===.5));
 assert.equal(deliveryMelodicBank([other,bass,drums,guitar]),null);
 assert.equal(deliveryMelodicBank([other,bass,drums,guitar,{...piano,pcm:new Float32Array(6)}]),null);
 assert.equal(deliveryMelodicBank([other,bass,drums,guitar,piano,stem("vocals",1)]),null);
});
