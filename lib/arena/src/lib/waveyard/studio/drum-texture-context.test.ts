import test from "node:test";
import assert from "node:assert/strict";
import {analyseDrumTexture,drumTextureLabel,findDrumTextureTransitions,findRapidTextureRuns,type DrumTextureWindow,type DrumTextureEvent} from "./drum-texture-context";
test("texture evidence labels acoustic impacts, not drum instruments",()=>{
 assert.equal(drumTextureLabel(["low"],[.8,.1,.08,.02]),"low-impact");
 assert.equal(drumTextureLabel(["high"],[.02,.08,.2,.7]),"high-attack");
 assert.equal(drumTextureLabel(["mid","high"],[.05,.2,.4,.35]),"broad-impact");
 assert.equal(drumTextureLabel(["high"],[.6,.1,.1,.2]),"mixed");
 assert.equal(drumTextureLabel(["low"],[1,1,1,1]),"mixed");
});
const w=(i:number,rmsDb:number,bandAttacks:DrumTextureWindow["bandAttacks"]={low:3,"low-mid":0,mid:3,high:4}):DrumTextureWindow=>({startMs:i*1000,endMs:(i+1)*1000,rmsDb,eventCount:7,bandAttacks,highSustainShare:null});
test("sustained level rise is distinct from a one-window fluctuation",()=>{
 const t=findDrumTextureTransitions([w(0,-45),w(1,-44),w(2,-20),w(3,-21)]);
 assert.equal(t.length,1);assert.equal(t[0]?.kind,"level-rise");assert.equal(t[0]?.atMs,2000);
 assert.deepEqual(findDrumTextureTransitions([w(0,-30),w(1,-30),w(2,-15),w(3,-30)]),[]);
});
test("stable change in band attack distribution supports texture evidence only",()=>{
 const lo={low:8,"low-mid":1,mid:0,high:1},hi={low:1,"low-mid":0,mid:1,high:8};
 const t=findDrumTextureTransitions([w(0,-24,lo),w(1,-24,lo),w(2,-24,hi),w(3,-24,hi)]);
 assert.equal(t[0]?.kind,"texture-shift");
 assert.deepEqual(findDrumTextureTransitions([w(0,-50,lo),w(1,-50,lo),w(2,-50,hi),w(3,-50,hi)]),[]);
});

const textureEvent=(timestampMs:number):DrumTextureEvent=>({timestampMs,strength:.8,bands:["mid","high"],energyShares:[.05,.2,.35,.4],highDecayDb100ms:-10,texture:"broad-impact"});
test("isolated rapid pairs do not establish a roll; an atypical dense run is only a candidate",()=>{
 assert.deepEqual(findRapidTextureRuns([400,450,1000,1500,2000].map(textureEvent)),[]);
 const r=findRapidTextureRuns([500,1000,1500,2000,2050,2100,2150,2200,2700,3200].map(textureEvent));
 assert.equal(r.length,1);assert.equal(r[0]?.kind,"rapid-percussion-run-candidate");assert.equal(r[0]?.eventCount,5);
 assert.deepEqual(findRapidTextureRuns(Array.from({length:70},(_,i)=>textureEvent(i*60))),[]);
});

test("actual spectral novelty peaks keep their own band timestamps inside a grouped transient",()=>{
 const sr=22050,pcm=new Float32Array(sr*4);
 // Independent short diagnostic tone bursts, not a musical passage.
 for(let k=0;k<7;k++)for(const [frequency,offset,amplitude] of [[110,0,.6],[2000,.02,.6]]){
  const start=Math.round((.2+k*.5+offset!)*sr);
  for(let i=0;i<Math.round(.08*sr);i++)pcm[start+i]!+=amplitude!*Math.exp(-i/sr*40)*Math.sin(i*frequency!*2*Math.PI/sr);
 }
 const events=analyseDrumTexture(pcm).events;
 assert.ok(events.length>0);
 const low=events.map(e=>({event:e,attack:e.bandAttacks?.find(a=>a.band==="low")})).filter(x=>x.attack&&x.attack.energyShare>.1);
 assert.ok(low.length>=7);
 for(let i=0;i<7;i++){
  const target=200+i*500,hit=low.find(x=>Math.abs(x.attack!.timestampMs-target)<15);
  assert.ok(hit, "Each low-band physical burst retains its own measured timing");
  assert.ok(hit.attack!.strength>0&&hit.attack!.strength<=1);
 }
 assert.ok(low.some(x=>x.attack!.timestampMs!==x.event.timestampMs),"Grouping must not overwrite per-band timing");
 for(const event of events)for(const attack of event.bandAttacks??[]){
  assert.ok(event.bands.includes(attack.band));
  assert.ok(Math.abs(attack.timestampMs-event.timestampMs)<=21);
  assert.ok(attack.energyShare>=0&&attack.energyShare<=1);
 }
});
